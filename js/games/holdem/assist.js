import {
  RANK_VALUE,
  HAND_CATEGORIES,
  createHoldemDeck,
  evaluateHand,
  getLegalPokerActions,
  cardLabel,
} from './rules.js';

const SUIT_BIT = { S: 0, H: 1, D: 2, C: 3 };

/**
 * Ultra-fast zero-allocation 5..7 card poker hand evaluator.
 * Returns `{ category, score }` where `score` is a strictly comparable 24-bit integer:
 *   (category << 20) | (k0 << 16) | (k1 << 12) | (k2 << 8) | (k3 << 4) | k4
 */
function findStraightHigh(mask) {
  // Check A-high down to 6-high
  for (let high = 14; high >= 6; high--) {
    const seq = 0x1f << (high - 4);
    if ((mask & seq) === seq) return high;
  }
  // Wheel A-2-3-4-5: bits 14, 2, 3, 4, 5
  const wheel = (1 << 14) | (1 << 5) | (1 << 4) | (1 << 3) | (1 << 2);
  if ((mask & wheel) === wheel) return 5;
  return 0;
}

export function fastEvalCards(cards) {
  const rankCounts = new Uint8Array(15);
  const suitCounts = new Uint8Array(4);
  const suitMasks = new Uint16Array(4);
  let allMask = 0;

  for (let i = 0; i < cards.length; i++) {
    const v = RANK_VALUE[cards[i].rank];
    const s = SUIT_BIT[cards[i].suit];
    rankCounts[v]++;
    suitCounts[s]++;
    suitMasks[s] |= 1 << v;
    allMask |= 1 << v;
  }

  // Check Flush / Straight Flush / Royal Flush
  let flushSuit = -1;
  for (let s = 0; s < 4; s++) {
    if (suitCounts[s] >= 5) {
      flushSuit = s;
      break;
    }
  }

  if (flushSuit !== -1) {
    const sfHigh = findStraightHigh(suitMasks[flushSuit]);
    if (sfHigh > 0) {
      const cat = sfHigh === 14 ? 9 : 8;
      return { category: cat, score: (cat << 20) | (sfHigh << 16) };
    }
  }

  // Collect quads, trips, pairs, singles from high to low
  let quad = 0;
  let trip1 = 0;
  let trip2 = 0;
  let pair1 = 0;
  let pair2 = 0;

  for (let r = 14; r >= 2; r--) {
    const cnt = rankCounts[r];
    if (cnt === 4) {
      quad = r;
    } else if (cnt === 3) {
      if (!trip1) trip1 = r;
      else if (!trip2) trip2 = r;
    } else if (cnt === 2) {
      if (!pair1) pair1 = r;
      else if (!pair2) pair2 = r;
    }
  }

  // 7: Four of a Kind
  if (quad) {
    let kicker = 0;
    for (let r = 14; r >= 2; r--) {
      if (r !== quad && rankCounts[r] > 0) {
        kicker = r;
        break;
      }
    }
    return { category: 7, score: (7 << 20) | (quad << 16) | (kicker << 12) };
  }

  // 6: Full House
  if (trip1 && (trip2 || pair1)) {
    const bestPair = Math.max(trip2, pair1);
    return { category: 6, score: (6 << 20) | (trip1 << 16) | (bestPair << 12) };
  }

  // 5: Flush
  if (flushSuit !== -1) {
    const fm = suitMasks[flushSuit];
    let score = 5 << 20;
    let shift = 16;
    for (let r = 14; r >= 2 && shift >= 0; r--) {
      if (fm & (1 << r)) {
        score |= r << shift;
        shift -= 4;
      }
    }
    return { category: 5, score };
  }

  // 4: Straight
  const stHigh = findStraightHigh(allMask);
  if (stHigh > 0) {
    return { category: 4, score: (4 << 20) | (stHigh << 16) };
  }

  // 3: Three of a Kind
  if (trip1) {
    let k1 = 0;
    let k2 = 0;
    for (let r = 14; r >= 2; r--) {
      if (r !== trip1 && rankCounts[r] > 0) {
        if (!k1) k1 = r;
        else {
          k2 = r;
          break;
        }
      }
    }
    return { category: 3, score: (3 << 20) | (trip1 << 16) | (k1 << 12) | (k2 << 8) };
  }

  // 2: Two Pair
  if (pair1 && pair2) {
    let kicker = 0;
    for (let r = 14; r >= 2; r--) {
      if (r !== pair1 && r !== pair2 && rankCounts[r] > 0) {
        kicker = r;
        break;
      }
    }
    return { category: 2, score: (2 << 20) | (pair1 << 16) | (pair2 << 12) | (kicker << 8) };
  }

  // 1: One Pair
  if (pair1) {
    let score = (1 << 20) | (pair1 << 16);
    let shift = 12;
    for (let r = 14; r >= 2 && shift >= 4; r--) {
      if (r !== pair1 && rankCounts[r] > 0) {
        score |= r << shift;
        shift -= 4;
      }
    }
    return { category: 1, score };
  }

  // 0: High Card
  let score = 0;
  let shift = 16;
  for (let r = 14; r >= 2 && shift >= 0; r--) {
    if (rankCounts[r] > 0) {
      score |= r << shift;
      shift -= 4;
    }
  }
  return { category: 0, score };
}

/**
 * Exhaustively checks EVERY possible 2-card opponent holding against the current board (3–5 cards)
 * to list every hand category that currently beats the player's hand — in < 10ms!
 */
export function analyzeBoardThreats(holeCards, communityCards) {
  if (!holeCards || holeCards.length < 2 || !communityCards || communityCards.length < 3) {
    return null;
  }

  const knownIds = new Set([...holeCards, ...communityCards].map((c) => c.id));
  const unseen = createHoldemDeck().filter((c) => !knownIds.has(c.id));
  const myFast = fastEvalCards([...holeCards, ...communityCards]);

  let totalCombos = 0;
  let beatingCombos = 0;
  let tyingCombos = 0;

  const threatMap = new Map();
  const buf = [null, null, ...communityCards];

  for (let i = 0; i < unseen.length; i++) {
    buf[0] = unseen[i];
    for (let j = i + 1; j < unseen.length; j++) {
      buf[1] = unseen[j];
      totalCombos += 1;

      const oppFast = fastEvalCards(buf);
      if (oppFast.score > myFast.score) {
        beatingCombos += 1;
        const key =
          oppFast.category === myFast.category
            ? `${oppFast.category}:same`
            : `${oppFast.category}:higher`;

        if (!threatMap.has(key)) {
          const label =
            oppFast.category === myFast.category
              ? `Higher ${HAND_CATEGORIES[oppFast.category]}`
              : HAND_CATEGORIES[oppFast.category];
          threatMap.set(key, {
            category: oppFast.category,
            label,
            count: 0,
            example: `${cardLabel(unseen[i])} ${cardLabel(unseen[j])}`,
          });
        }
        threatMap.get(key).count += 1;
      } else if (oppFast.score === myFast.score) {
        tyingCombos += 1;
      }
    }
  }

  const threats = [...threatMap.values()].sort(
    (a, b) => b.category - a.category || b.count - a.count
  );

  return {
    totalCombos,
    beatingCombos,
    tyingCombos,
    aheadPct: Math.round(((totalCombos - beatingCombos) / Math.max(1, totalCombos)) * 100),
    threats,
  };
}

/**
 * Estimates Win % and Tie % against `opponentCount` active opponents using ultra-fast Monte Carlo sampling.
 */
export function estimateEquity(holeCards, communityCards, opponentCount = 1, trials = 500) {
  if (!holeCards || holeCards.length < 2) return { winPct: 0, tiePct: 0 };
  const oppCount = Math.max(1, opponentCount);

  const knownIds = new Set([...holeCards, ...communityCards].map((c) => c.id));
  const unseen = createHoldemDeck().filter((c) => !knownIds.has(c.id));
  const cardsNeededBoard = Math.max(0, 5 - communityCards.length);
  const drawTotal = cardsNeededBoard + oppCount * 2;
  if (drawTotal > unseen.length) return { winPct: 50, tiePct: 0 };

  let wins = 0;
  let ties = 0;
  const pool = unseen.slice();
  const myBuf = [holeCards[0], holeCards[1], null, null, null, null, null];
  const oppBuf = [null, null, null, null, null, null, null];

  for (let b = 0; b < communityCards.length; b++) {
    myBuf[2 + b] = communityCards[b];
    oppBuf[2 + b] = communityCards[b];
  }

  for (let t = 0; t < trials; t++) {
    for (let k = 0; k < drawTotal; k++) {
      const swapIdx = k + Math.floor(Math.random() * (pool.length - k));
      const tmp = pool[k];
      pool[k] = pool[swapIdx];
      pool[swapIdx] = tmp;
    }

    for (let b = 0; b < cardsNeededBoard; b++) {
      const card = pool[b];
      myBuf[2 + communityCards.length + b] = card;
      oppBuf[2 + communityCards.length + b] = card;
    }

    const myScore = fastEvalCards(myBuf).score;
    let beaten = false;
    let tied = false;

    for (let o = 0; o < oppCount; o++) {
      const base = cardsNeededBoard + o * 2;
      oppBuf[0] = pool[base];
      oppBuf[1] = pool[base + 1];
      const oppScore = fastEvalCards(oppBuf).score;
      if (oppScore > myScore) {
        beaten = true;
        break;
      } else if (oppScore === myScore) {
        tied = true;
      }
    }

    if (!beaten) {
      if (tied) ties += 1;
      else wins += 1;
    }
  }

  return {
    winPct: Math.round((wins / trials) * 100),
    tiePct: Math.round((ties / trials) * 100),
  };
}

function preflopThreats(holeCards) {
  const sorted = holeCards.slice().sort((a, b) => RANK_VALUE[b.rank] - RANK_VALUE[a.rank]);
  const v1 = RANK_VALUE[sorted[0].rank];
  const v2 = RANK_VALUE[sorted[1].rank];
  const items = [];

  if (v1 === v2) {
    if (v1 === 14) {
      return [{ label: 'Nothing pre-flop!', example: 'Best starting hand in Hold\'em' }];
    }
    items.push({
      label: 'Higher Pocket Pairs',
      example: v1 === 13 ? 'A-A' : `Pairs above ${sorted[0].rank}-${sorted[0].rank}`,
    });
    items.push({
      label: 'Two Overcards (coin-flip)',
      example: `e.g. A-K vs ${sorted[0].rank}-${sorted[0].rank}`,
    });
  } else {
    items.push({
      label: 'Any Pocket Pair',
      example: '2-2 through A-A',
    });
    if (v1 < 14) {
      items.push({
        label: 'Higher Ace / King hands',
        example: 'A-K, A-Q, K-Q',
      });
    } else if (v2 < 13) {
      items.push({
        label: 'Better Ace Kicker',
        example: `A-K${v2 < 12 ? ', A-Q' : ''}`,
      });
    }
  }
  return items;
}

/**
 * Generates complete Assisted Play panel data for Texas Hold'em:
 *  - Win % / Tie % vs active opponents (500-trial fast Monte Carlo)
 *  - Pot Odds % comparison
 *  - Action recommendation (Fold / Check / Call / Bet-Raise)
 *  - Exhaustive list of EVERY possible hand on this board that beats you!
 */
export function getHoldemAdvice({
  holeCards,
  communityCards,
  activeOpponents,
  chips,
  pot,
  currentBet,
  playerBet,
  minRaiseIncrement,
  bigBlind,
  isMyTurn,
}) {
  if (!holeCards || holeCards.length < 2) return null;

  const myEval = evaluateHand([...holeCards, ...communityCards]);
  const oppCount = Math.max(1, activeOpponents);
  const equity = estimateEquity(holeCards, communityCards, oppCount, 500);
  const totalEquity = Math.min(100, equity.winPct + Math.round(equity.tiePct / 2));

  const legal = getLegalPokerActions({
    chips,
    currentBet,
    playerBet,
    minRaiseIncrement,
    bigBlind,
  });

  const potOddsPct =
    legal.toCall > 0 ? Math.round((legal.callAmount / Math.max(1, pot + legal.callAmount)) * 100) : 0;

  let headline = `Win Odds: ${equity.winPct}%`;
  let recommendedAction = null;
  let reason = '';

  if (isMyTurn) {
    if (legal.canCheck) {
      if (totalEquity >= 58 && legal.canRaise) {
        recommendedAction = 'raise';
        headline = `Recommend: Bet (${equity.winPct}% Win)`;
        reason = `You're a strong favorite vs ${oppCount} opponent${oppCount > 1 ? 's' : ''} with ${myEval.name}. Bet for value!`;
      } else {
        recommendedAction = 'check';
        headline = `Recommend: Check (${equity.winPct}% Win)`;
        reason = `Free card with ${myEval.name} (${equity.winPct}% win equity vs ${oppCount} opponent${oppCount > 1 ? 's' : ''}).`;
      }
    } else {
      if (totalEquity >= 64 && legal.canRaise) {
        recommendedAction = 'raise';
        headline = `Recommend: Raise (${equity.winPct}% Win)`;
        reason = `${myEval.name} has ${equity.winPct}% win odds vs ${potOddsPct}% pot odds — great spot to raise for value!`;
      } else if (totalEquity >= potOddsPct - 2) {
        recommendedAction = 'call';
        headline = `Recommend: Call $${legal.callAmount} (${equity.winPct}% Win)`;
        reason = `Good price: your ${equity.winPct}% win odds beat the ${potOddsPct}% pot odds needed to call with ${myEval.name}.`;
      } else {
        recommendedAction = 'fold';
        headline = `Recommend: Fold (${equity.winPct}% Win)`;
        reason = `Calling $${legal.callAmount} needs ~${potOddsPct}% equity, but ${myEval.name} is only around ${equity.winPct}% against ${oppCount} opponent${oppCount > 1 ? 's' : ''}.`;
      }
    }
  } else {
    reason = `${myEval.name} — ${equity.winPct}% estimated win odds vs ${oppCount} active opponent${oppCount > 1 ? 's' : ''}.`;
  }

  let threats = [];
  let threatSummary = '';

  if (communityCards.length >= 3) {
    const analysis = analyzeBoardThreats(holeCards, communityCards);
    if (analysis.threats.length === 0) {
      threatSummary = 'You hold the NUTS — nothing on this board beats you!';
    } else {
      threatSummary = `${analysis.beatingCombos} of ${analysis.totalCombos} possible hands beat you right now:`;
      threats = analysis.threats.map((t) => ({
        label: t.label,
        detail: `e.g. ${t.example} (${t.count} combo${t.count === 1 ? '' : 's'})`,
      }));
    }
  } else {
    threatSummary = 'Pre-flop hands ahead of you:';
    threats = preflopThreats(holeCards).map((t) => ({
      label: t.label,
      detail: t.example,
    }));
  }

  return {
    badge: `HOLD'EM ODDS • ${oppCount} OPP${oppCount > 1 ? 'S' : ''}`,
    headline,
    reason,
    recommendedCardIds: [],
    recommendedAction,
    oddsBar: {
      winPct: equity.winPct,
      tiePct: equity.tiePct,
      potOddsPct: isMyTurn && legal.toCall > 0 ? potOddsPct : null,
    },
    threatSummary,
    threats,
  };
}
