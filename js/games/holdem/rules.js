/**
 * Texas Hold'em (No-Limit) — Pure Rules Engine
 * Features:
 *   - Exact 5-of-7 poker hand evaluator with full kicker tie-breaking & wheel straight (A-2-3-4-5)
 *   - Multi-way All-In Side Pot calculator
 *   - Proper Heads-Up (2P) and Multi-Way (3–8P) blind & action order
 *   - Legal action & min-raise validation
 */

import {
  STANDARD_RANKS,
  SUIT_META,
  createDeck as createBaseDeck,
  shuffleDeck,
  cardLabel,
} from '../../core/deck.js';

export { SUIT_META, shuffleDeck, cardLabel };

export const RANK_VALUE = {
  '2': 2,
  '3': 3,
  '4': 4,
  '5': 5,
  '6': 6,
  '7': 7,
  '8': 8,
  '9': 9,
  '10': 10,
  J: 11,
  Q: 12,
  K: 13,
  A: 14,
};

const VALUE_NAME = {
  2: '2',
  3: '3',
  4: '4',
  5: '5',
  6: '6',
  7: '7',
  8: '8',
  9: '9',
  10: '10',
  11: 'Jack',
  12: 'Queen',
  13: 'King',
  14: 'Ace',
};

const VALUE_PLURAL = {
  2: '2s',
  3: '3s',
  4: '4s',
  5: '5s',
  6: '6s',
  7: '7s',
  8: '8s',
  9: '9s',
  10: '10s',
  11: 'Jacks',
  12: 'Queens',
  13: 'Kings',
  14: 'Aces',
};

export const HAND_CATEGORIES = [
  'High Card',
  'One Pair',
  'Two Pair',
  'Three of a Kind',
  'Straight',
  'Flush',
  'Full House',
  'Four of a Kind',
  'Straight Flush',
  'Royal Flush',
];

export function createHoldemDeck() {
  return createBaseDeck(STANDARD_RANKS);
}

/**
 * Evaluates a specific 5-card hand.
 * Returns { category, rankVector, name, bestFive }.
 */
export function evaluateFiveCards(cards) {
  const sorted = cards.slice().sort((a, b) => RANK_VALUE[b.rank] - RANK_VALUE[a.rank]);
  const vals = sorted.map((c) => RANK_VALUE[c.rank]);
  const isFlush = sorted.every((c) => c.suit === sorted[0].suit);

  // Straight detection (including A-2-3-4-5 wheel)
  const uniqueVals = [...new Set(vals)];
  let straightHigh = 0;
  if (uniqueVals.length === 5) {
    if (uniqueVals[0] - uniqueVals[4] === 4) {
      straightHigh = uniqueVals[0];
    } else if (
      uniqueVals[0] === 14 &&
      uniqueVals[1] === 5 &&
      uniqueVals[2] === 4 &&
      uniqueVals[3] === 3 &&
      uniqueVals[4] === 2
    ) {
      straightHigh = 5;
    }
  }

  // Frequency counts
  const counts = new Map();
  for (const v of vals) {
    counts.set(v, (counts.get(v) || 0) + 1);
  }
  const groups = [...counts.entries()].sort((a, b) => b[1] - a[1] || b[0] - a[0]);

  if (isFlush && straightHigh > 0) {
    if (straightHigh === 14) {
      return {
        category: 9,
        rankVector: [9, 14],
        name: 'Royal Flush',
        bestFive: sorted,
      };
    }
    return {
      category: 8,
      rankVector: [8, straightHigh],
      name: `Straight Flush (${VALUE_NAME[straightHigh]} High)`,
      bestFive: sorted,
    };
  }

  if (groups[0][1] === 4) {
    const quad = groups[0][0];
    const kicker = groups[1][0];
    return {
      category: 7,
      rankVector: [7, quad, kicker],
      name: `Four of a Kind (${VALUE_PLURAL[quad]})`,
      bestFive: sorted,
    };
  }

  if (groups[0][1] === 3 && groups[1][1] === 2) {
    const trip = groups[0][0];
    const pair = groups[1][0];
    return {
      category: 6,
      rankVector: [6, trip, pair],
      name: `Full House (${VALUE_PLURAL[trip]} full of ${VALUE_PLURAL[pair]})`,
      bestFive: sorted,
    };
  }

  if (isFlush) {
    return {
      category: 5,
      rankVector: [5, ...vals],
      name: `Flush (${VALUE_NAME[vals[0]]} High)`,
      bestFive: sorted,
    };
  }

  if (straightHigh > 0) {
    return {
      category: 4,
      rankVector: [4, straightHigh],
      name: `Straight (${VALUE_NAME[straightHigh]} High)`,
      bestFive: sorted,
    };
  }

  if (groups[0][1] === 3) {
    const trip = groups[0][0];
    const kickers = groups.slice(1).map((g) => g[0]);
    return {
      category: 3,
      rankVector: [3, trip, ...kickers],
      name: `Three of a Kind (${VALUE_PLURAL[trip]})`,
      bestFive: sorted,
    };
  }

  if (groups[0][1] === 2 && groups[1][1] === 2) {
    const hi = groups[0][0];
    const lo = groups[1][0];
    const kicker = groups[2][0];
    return {
      category: 2,
      rankVector: [2, hi, lo, kicker],
      name: `Two Pair (${VALUE_PLURAL[hi]} & ${VALUE_PLURAL[lo]})`,
      bestFive: sorted,
    };
  }

  if (groups[0][1] === 2) {
    const pair = groups[0][0];
    const kickers = groups.slice(1).map((g) => g[0]);
    return {
      category: 1,
      rankVector: [1, pair, ...kickers],
      name: `Pair of ${VALUE_PLURAL[pair]}`,
      bestFive: sorted,
    };
  }

  return {
    category: 0,
    rankVector: [0, ...vals],
    name: `${VALUE_NAME[vals[0]]} High`,
    bestFive: sorted,
  };
}

/**
 * Compares two hand evaluations. Returns > 0 if `a` beats `b`, < 0 if `b` beats `a`, 0 if exact tie.
 */
export function compareEvaluations(a, b) {
  const len = Math.max(a.rankVector.length, b.rankVector.length);
  for (let i = 0; i < len; i++) {
    const av = a.rankVector[i] || 0;
    const bv = b.rankVector[i] || 0;
    if (av !== bv) return av - bv;
  }
  return 0;
}

/**
 * Evaluates the best 5-card poker hand from 5, 6, or 7 cards (also supports 2-card pre-flop label).
 */
export function evaluateHand(cards) {
  if (!cards || cards.length === 0) return null;

  if (cards.length < 5) {
    const sorted = cards.slice().sort((a, b) => RANK_VALUE[b.rank] - RANK_VALUE[a.rank]);
    if (sorted.length >= 2 && sorted[0].rank === sorted[1].rank) {
      const v = RANK_VALUE[sorted[0].rank];
      return {
        category: 1,
        rankVector: [1, v],
        name: `Pocket ${VALUE_PLURAL[v]}`,
        bestFive: sorted,
      };
    }
    const v = RANK_VALUE[sorted[0].rank];
    return {
      category: 0,
      rankVector: [0, v],
      name: `${VALUE_NAME[v]} High`,
      bestFive: sorted,
    };
  }

  if (cards.length === 5) return evaluateFiveCards(cards);

  let best = null;
  const n = cards.length;
  for (let a = 0; a < n - 4; a++) {
    for (let b = a + 1; b < n - 3; b++) {
      for (let c = b + 1; c < n - 2; c++) {
        for (let d = c + 1; d < n - 1; d++) {
          for (let e = d + 1; e < n; e++) {
            const ev = evaluateFiveCards([cards[a], cards[b], cards[c], cards[d], cards[e]]);
            if (!best || compareEvaluations(ev, best) > 0) {
              best = ev;
            }
          }
        }
      }
    }
  }
  return best;
}

/**
 * Computes main pot + side pots from total per-seat contributions across the hand.
 * `contributions`: array of chip amounts committed by each seat index
 * `foldedSeats`: Set or array of seat indices that folded
 * Returns array of `{ amount, eligibleSeats }`.
 */
export function calculateSidePots(contributions, foldedSeats = []) {
  const folded = foldedSeats instanceof Set ? foldedSeats : new Set(foldedSeats);
  const nonZeroLevels = [...new Set(contributions.filter((c) => c > 0))].sort((a, b) => a - b);

  const pots = [];
  let prevLevel = 0;

  for (const level of nonZeroLevels) {
    const slice = level - prevLevel;
    let amount = 0;
    const eligibleSeats = [];

    for (let seat = 0; seat < contributions.length; seat++) {
      if (contributions[seat] >= level) {
        amount += slice;
        if (!folded.has(seat)) {
          eligibleSeats.push(seat);
        }
      }
    }

    if (amount > 0) {
      // Merge with previous pot if exact same eligible seat list
      const prev = pots[pots.length - 1];
      if (
        prev &&
        prev.eligibleSeats.length === eligibleSeats.length &&
        prev.eligibleSeats.every((s, idx) => s === eligibleSeats[idx])
      ) {
        prev.amount += amount;
      } else {
        pots.push({ amount, eligibleSeats });
      }
    }
    prevLevel = level;
  }

  return pots;
}

/**
 * Resolves all pots at showdown and returns chip payouts per seat + winning details.
 * Odd chips from split pots go to the earliest seat clockwise from dealer (`dealerIndex`).
 */
export function resolveShowdown({
  contributions,
  foldedSeats,
  holeCardsBySeat,
  communityCards,
  dealerIndex = 0,
}) {
  const seatCount = contributions.length;
  const folded = foldedSeats instanceof Set ? foldedSeats : new Set(foldedSeats);
  const payouts = Array(seatCount).fill(0);
  const evals = Array(seatCount).fill(null);

  const activeSeats = [];
  for (let i = 0; i < seatCount; i++) {
    if (!folded.has(i) && holeCardsBySeat[i] && holeCardsBySeat[i].length > 0) {
      activeSeats.push(i);
      evals[i] = evaluateHand([...holeCardsBySeat[i], ...communityCards]);
    }
  }

  const pots = calculateSidePots(contributions, folded);
  const potResults = [];
  const overallWinners = new Set();

  for (const pot of pots) {
    if (pot.eligibleSeats.length === 0) continue;

    if (pot.eligibleSeats.length === 1) {
      const winner = pot.eligibleSeats[0];
      payouts[winner] += pot.amount;
      overallWinners.add(winner);
      potResults.push({
        amount: pot.amount,
        winners: [winner],
        handName: evals[winner]?.name || 'Uncontested',
      });
      continue;
    }

    let bestEval = null;
    let winners = [];
    for (const seat of pot.eligibleSeats) {
      const ev = evals[seat];
      if (!ev) continue;
      if (!bestEval) {
        bestEval = ev;
        winners = [seat];
      } else {
        const cmp = compareEvaluations(ev, bestEval);
        if (cmp > 0) {
          bestEval = ev;
          winners = [seat];
        } else if (cmp === 0) {
          winners.push(seat);
        }
      }
    }

    // Order winners clockwise starting left of dealer for odd chip distribution
    winners.sort((a, b) => {
      const da = (a - dealerIndex - 1 + seatCount * 2) % seatCount;
      const db = (b - dealerIndex - 1 + seatCount * 2) % seatCount;
      return da - db;
    });

    const baseShare = Math.floor(pot.amount / winners.length);
    let remainder = pot.amount % winners.length;

    for (const w of winners) {
      const bonus = remainder > 0 ? 1 : 0;
      if (remainder > 0) remainder -= 1;
      payouts[w] += baseShare + bonus;
      overallWinners.add(w);
    }

    potResults.push({
      amount: pot.amount,
      winners,
      handName: bestEval?.name || '',
    });
  }

  return {
    payouts,
    evals,
    potResults,
    winners: [...overallWinners],
  };
}

/**
 * Returns blind & first-to-act seat indices for a list of active (non-busted) seat indices.
 * Follows official Texas Hold'em heads-up vs multi-way rules:
 *  - 2 active seats: Dealer is Small Blind & acts first pre-flop; non-dealer is Big Blind & acts first post-flop.
 *  - 3+ active seats: Left of dealer is SB, next is BB; left of BB acts first pre-flop; SB acts first post-flop.
 */
export function getBlindSeats(activeSeats, dealerSeat) {
  const n = activeSeats.length;
  const dIdx = activeSeats.indexOf(dealerSeat);
  const dealerPos = dIdx === -1 ? 0 : dIdx;

  if (n === 2) {
    const sbSeat = activeSeats[dealerPos];
    const bbSeat = activeSeats[(dealerPos + 1) % 2];
    return {
      dealerSeat: sbSeat,
      sbSeat,
      bbSeat,
      preflopFirstSeat: sbSeat,
      postflopFirstSeat: bbSeat,
    };
  }

  const sbSeat = activeSeats[(dealerPos + 1) % n];
  const bbSeat = activeSeats[(dealerPos + 2) % n];
  const preflopFirstSeat = activeSeats[(dealerPos + 3) % n];
  return {
    dealerSeat: activeSeats[dealerPos],
    sbSeat,
    bbSeat,
    preflopFirstSeat,
    postflopFirstSeat: sbSeat,
  };
}

/**
 * Computes legal betting actions and bounds for the acting player.
 */
export function getLegalPokerActions({
  chips,
  currentBet,
  playerBet,
  minRaiseIncrement,
  bigBlind,
  canRaise = true,
}) {
  const toCall = Math.max(0, currentBet - playerBet);
  const maxTotalBet = playerBet + chips;

  const canCheck = toCall === 0;
  const callAmount = Math.min(toCall, chips);

  const minIncrement = Math.max(minRaiseIncrement || bigBlind, bigBlind);
  const minRaiseTo = currentBet === 0 ? Math.min(bigBlind, maxTotalBet) : Math.min(currentBet + minIncrement, maxTotalBet);
  const canBetOrRaise = canRaise && chips > toCall && maxTotalBet > currentBet;

  return {
    canFold: toCall > 0,
    canCheck,
    callAmount,
    toCall,
    canRaise: canBetOrRaise,
    isBet: currentBet === 0,
    minRaiseTo,
    maxRaiseTo: maxTotalBet,
    isAllInCall: toCall >= chips && chips > 0,
  };
}
