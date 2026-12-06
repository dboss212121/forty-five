import {
  SUITS,
  isTrump,
  isAceOfHearts,
  getTrumpPower,
  getPlainPower,
  getLegalBids,
  getDiscardLimits,
  getLegalPlays,
  determineTrickWinner,
  getPartnerSeat,
} from './rules.js';

function cardValue(card, trumpSuit) {
  if (isTrump(card, trumpSuit)) {
    return 100 + getTrumpPower(card, trumpSuit) * 5;
  }
  return getPlainPower(card);
}

/**
 * Evaluates all 4 possible trump suits for a hand and returns the strongest suit + estimated max bid.
 */
export function evaluateBestTrumpSuit(hand) {
  let best = null;

  for (const suit of SUITS) {
    const trumps = hand.filter((c) => isTrump(c, suit));
    let score = 0;
    const topTrumps = [];

    for (const c of trumps) {
      const p = getTrumpPower(c, suit);
      if (p === 14) {
        score += 11;
        topTrumps.push('5');
      } else if (p === 13) {
        score += 9.5;
        topTrumps.push('J');
      } else if (p === 12) {
        score += 8;
        topTrumps.push('A♥');
      } else if (p === 11) {
        score += 6;
      } else if (p >= 9) {
        score += 4.5;
      } else {
        score += 3;
      }
    }

    // Bonus for plain Kings / Queens
    const plainKings = hand.filter((c) => !isTrump(c, suit) && c.rank === 'K').length;
    score += plainKings * 2;
    if (trumps.length >= 3) score += 2.5;
    if (trumps.length >= 4) score += 3;

    let maxBid = 0;
    if (score >= 28) maxBid = 30;
    else if (score >= 22) maxBid = 25;
    else if (score >= 16) maxBid = 20;
    else if (score >= 11) maxBid = 15;

    if (!best || score > best.score) {
      best = { suit, score, maxBid, trumpCount: trumps.length, topTrumps };
    }
  }

  return best;
}

/**
 * Chooses an AI bid (0 = Pass, or 15 / 20 / 25 / 30).
 */
export function chooseAiBid(hand, highBid = 0, { isForcedDealer = false } = {}) {
  const { bids, canPass } = getLegalBids(highBid, { isForcedDealer });
  if (bids.length === 0) return 0;

  const evalInfo = evaluateBestTrumpSuit(hand);
  const minLegal = bids[0];

  if (!canPass) {
    return evalInfo.maxBid >= minLegal ? minLegal : minLegal;
  }

  if (evalInfo.maxBid >= minLegal) {
    // Bid the minimum needed to take the lead (don't overbid unnecessarily!)
    return minLegal;
  }
  return 0;
}

/**
 * Chooses the best trump suit for the AI bid winner.
 */
export function chooseAiTrumpSuit(hand) {
  return evaluateBestTrumpSuit(hand).suit;
}

/**
 * Chooses cards to discard after trump is named (respecting minDiscard..maxDiscard).
 * Keeps all trumps (up to 5) and high plain Kings if already strong; discards weak plain cards.
 */
export function chooseAiDiscards(hand, trumpSuit) {
  const { minDiscard, maxDiscard } = getDiscardLimits(hand.length);
  const scored = hand
    .map((card) => ({
      card,
      isTrump: isTrump(card, trumpSuit),
      val: cardValue(card, trumpSuit),
    }))
    .sort((a, b) => a.val - b.val); // weakest first

  const discards = [];

  // Always discard at least minDiscard weakest cards
  for (let i = 0; i < scored.length && discards.length < minDiscard; i++) {
    discards.push(scored[i].card);
  }

  // Also discard any remaining non-trump cards (except maybe keeping a plain King if we have 4 trumps)
  // while keeping at least 1 card in hand (discards.length < maxDiscard)
  for (let i = discards.length; i < scored.length && discards.length < maxDiscard; i++) {
    const item = scored[i];
    if (!item.isTrump) {
      discards.push(item.card);
    }
  }

  return discards;
}

/**
 * Chooses the best legal card for an AI seat to play (supports 2P, 3P, and 4P Teams).
 */
export function chooseAiCard(
  hand,
  trick,
  trumpSuit,
  { seatIndex = 1, playerCount = 2, allowReneging = true } = {}
) {
  const leadCard = trick && trick.length > 0 ? trick[0].card : null;
  const legal = getLegalPlays(hand, leadCard, trumpSuit, { allowReneging });
  if (legal.length === 1) return legal[0];

  // Leading a trick
  if (!leadCard) {
    const trumps = legal
      .filter((c) => isTrump(c, trumpSuit))
      .sort((a, b) => getTrumpPower(b, trumpSuit) - getTrumpPower(a, trumpSuit));
    const plains = legal
      .filter((c) => !isTrump(c, trumpSuit))
      .sort((a, b) => getPlainPower(b) - getPlainPower(a));

    if (trumps.length >= 2 && getTrumpPower(trumps[0], trumpSuit) >= 12) {
      return trumps[0];
    }
    if (plains.length > 0 && getPlainPower(plains[0]) >= 12) {
      return plains[0];
    }
    if (trumps.length >= 3) {
      return trumps[trumps.length - 1];
    }
    if (plains.length > 0) {
      return plains[plains.length - 1];
    }
    return trumps[trumps.length - 1];
  }

  // Following in a trick
  const partnerSeat = getPartnerSeat(seatIndex, playerCount);
  const currentWinner = determineTrickWinner(trick, trumpSuit);
  const lastToAct = trick.length === playerCount - 1;

  // In 4P Teams: if our partner is already winning and we're last (or partner played a top trump), don't overtake!
  if (partnerSeat !== null && currentWinner === partnerSeat) {
    const partnerPlay = trick.find((t) => t.playerIndex === partnerSeat);
    const partnerStrong =
      lastToAct || (partnerPlay && getTrumpPower(partnerPlay.card, trumpSuit) >= 12);
    if (partnerStrong) {
      const sorted = legal.slice().sort((a, b) => cardValue(a, trumpSuit) - cardValue(b, trumpSuit));
      return sorted[0];
    }
  }

  const winningCards = legal.filter((card) => {
    const winner = determineTrickWinner([...trick, { playerIndex: seatIndex, card }], trumpSuit);
    return winner === seatIndex;
  });

  if (winningCards.length > 0) {
    winningCards.sort((a, b) => cardValue(a, trumpSuit) - cardValue(b, trumpSuit));
    return winningCards[0];
  }

  const sorted = legal.slice().sort((a, b) => cardValue(a, trumpSuit) - cardValue(b, trumpSuit));
  return sorted[0];
}
