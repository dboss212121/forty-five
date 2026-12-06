/**
 * Auction Forty-Five (120s) — Pure Rules Engine
 * Supports 2, 3, or 4 players (4P = 2v2 across-the-table teams):
 *   - Deal: 5 cards each + 3-card face-down Kitty
 *   - Bidding: 15, 20, 25, or 30 (steps of 5); if all pass, Dealer must bid 15
 *   - Bid winner chooses Trump suit & takes the 3-card Kitty (8 cards)
 *   - Discard & Redraw: every player discards down to at least 1 card
 *     (non-bidders discard 0–4; bidder discards 3–7), then deals back up to 5
 *   - Tricks: 5 pts per trick + 5 pts for High Trump (30 pts max per hand)
 *   - If bidder (or bidder's team) misses bid, they lose -bid; first to 120 wins
 */

import {
  SUITS,
  STANDARD_RANKS as RANKS,
  SUIT_META,
  createDeck,
  shuffleDeck,
  cardLabel,
} from '../../core/deck.js';

export { SUITS, RANKS, SUIT_META, createDeck, shuffleDeck, cardLabel };

export const TARGET_SCORE = 120;
export const GREEN_THRESHOLD = 90;
export const HAND_SIZE = 5;
export const KITTY_SIZE = 3;
export const MIN_BID = 15;
export const MAX_BID = 30;
export const BID_STEP = 5;
export const POINTS_PER_TRICK = 5;
export const HIGH_TRUMP_BONUS = 5;

const BLACK_TRUMP_LOW = ['10', '9', '8', '7', '6', '4', '3', '2', 'Q', 'K', 'A'];
const RED_TRUMP_LOW = ['2', '3', '4', '6', '7', '8', '9', '10', 'Q', 'K', 'A'];

const BLACK_PLAIN_ORDER = ['10', '9', '8', '7', '6', '5', '4', '3', '2', 'A', 'J', 'Q', 'K'];
const RED_PLAIN_ORDER = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];

export function isAceOfHearts(card) {
  return card.suit === 'H' && card.rank === 'A';
}

export function isTrump(card, trumpSuit) {
  if (!card || !trumpSuit) return false;
  return card.suit === trumpSuit || isAceOfHearts(card);
}

export function getTrumpPower(card, trumpSuit) {
  if (!isTrump(card, trumpSuit)) return 0;
  if (card.suit === trumpSuit && card.rank === '5') return 14;
  if (card.suit === trumpSuit && card.rank === 'J') return 13;
  if (isAceOfHearts(card)) return 12;

  const isBlack = trumpSuit === 'S' || trumpSuit === 'C';
  const order = isBlack ? BLACK_TRUMP_LOW : RED_TRUMP_LOW;
  return order.indexOf(card.rank) + 1;
}

export function getPlainPower(card) {
  const isBlack = card.suit === 'S' || card.suit === 'C';
  const order = isBlack ? BLACK_PLAIN_ORDER : RED_PLAIN_ORDER;
  return order.indexOf(card.rank) + 1;
}

export function isTopThreeTrump(card, trumpSuit) {
  return getTrumpPower(card, trumpSuit) >= 12;
}

/**
 * Returns team index for a seat:
 *  - 4-player mode: across-the-table partnerships (Seats 0 & 2 -> Team 0; Seats 1 & 3 -> Team 1)
 *  - 2-player / 3-player mode: every seat is its own team (teamIndex === seatIndex)
 */
export function getTeamIndex(seatIndex, playerCount) {
  return playerCount === 4 ? seatIndex % 2 : seatIndex;
}

export function getPartnerSeat(seatIndex, playerCount) {
  return playerCount === 4 ? (seatIndex + 2) % 4 : null;
}

/**
 * Returns legal bid values (15, 20, 25, 30) and whether Pass is allowed.
 * If everyone else passed and `isForcedDealer` is true, dealer must bid at least 15.
 */
export function getLegalBids(highBid = 0, { isForcedDealer = false } = {}) {
  const minNext = highBid === 0 ? MIN_BID : highBid + BID_STEP;
  const bids = [];
  for (let b = minNext; b <= MAX_BID; b += BID_STEP) {
    bids.push(b);
  }
  return {
    bids,
    canPass: !isForcedDealer,
  };
}

/**
 * Returns valid discard count bounds so every player keeps at least 1 card
 * and ends with at most 5 cards before redrawing back up to 5.
 *  - Non-bidder (5 cards): min 0, max 4
 *  - Bid winner (8 cards): min 3, max 7
 */
export function getDiscardLimits(handLength) {
  const minDiscard = Math.max(0, handLength - HAND_SIZE);
  const maxDiscard = Math.max(0, handLength - 1);
  return { minDiscard, maxDiscard };
}

export function getLegalPlays(hand, leadCard, trumpSuit, { allowReneging = true } = {}) {
  if (!leadCard) return hand.slice();

  if (isTrump(leadCard, trumpSuit)) {
    const leadPower = getTrumpPower(leadCard, trumpSuit);
    const trumpsInHand = hand.filter((c) => isTrump(c, trumpSuit));
    if (trumpsInHand.length === 0) return hand.slice();

    if (!allowReneging) {
      return trumpsInHand;
    }

    const forcedTrumps = trumpsInHand.filter((c) => {
      const power = getTrumpPower(c, trumpSuit);
      const exempt = power >= 12 && power > leadPower;
      return !exempt;
    });

    if (forcedTrumps.length === 0) {
      return hand.slice();
    }

    return trumpsInHand;
  }

  const matchingPlain = hand.filter(
    (c) => !isTrump(c, trumpSuit) && c.suit === leadCard.suit
  );
  if (matchingPlain.length === 0) {
    return hand.slice();
  }

  const trumpsInHand = hand.filter((c) => isTrump(c, trumpSuit));
  return [...matchingPlain, ...trumpsInHand];
}

export function determineTrickWinner(trick, trumpSuit) {
  if (!trick || trick.length === 0) return null;
  const leadSuit = trick[0].card.suit;
  const leadIsTrump = isTrump(trick[0].card, trumpSuit);

  let best = trick[0];
  for (let i = 1; i < trick.length; i++) {
    const challenger = trick[i];
    const bestIsTrump = isTrump(best.card, trumpSuit);
    const chalIsTrump = isTrump(challenger.card, trumpSuit);

    if (chalIsTrump && !bestIsTrump) {
      best = challenger;
    } else if (chalIsTrump && bestIsTrump) {
      if (getTrumpPower(challenger.card, trumpSuit) > getTrumpPower(best.card, trumpSuit)) {
        best = challenger;
      }
    } else if (!bestIsTrump && !leadIsTrump && challenger.card.suit === leadSuit) {
      if (getPlainPower(challenger.card) > getPlainPower(best.card)) {
        best = challenger;
      }
    }
  }
  return best.playerIndex;
}

/**
 * Finds the single highest-ranking trump card played across the hand (worth +5 bonus points).
 * `allTricks` is an array of `{ trick: [{ playerIndex, card }], winnerSeat }`.
 * Returns `{ seatIndex, card }` (credited to whoever played/won the highest trump — in 45s,
 * the highest trump always wins its trick!).
 */
export function findHighTrumpAward(allTricks, trumpSuit) {
  let best = null;
  let bestPower = 0;

  for (const t of allTricks || []) {
    const cards = t.trick || t;
    for (const play of cards) {
      const p = getTrumpPower(play.card, trumpSuit);
      if (p > bestPower) {
        bestPower = p;
        best = { seatIndex: play.playerIndex, card: play.card };
      }
    }
  }

  return best;
}

/**
 * Scores a completed 5-trick Auction Forty-Five hand for 2P, 3P, or 4P Teams.
 *  - Each trick = 5 pts
 *  - High Trump bonus = +5 pts (so 30 pts total exist per hand)
 *  - Bidder (or bidder's team in 4P) keeps their points if >= bidAmount; otherwise loses -bidAmount!
 *  - Non-bidders always keep the points they made.
 */
export function scoreAuctionHand({
  playerCount = 2,
  tricksWonBySeat,
  highTrumpSeat = null,
  bidderSeat,
  bidAmount,
}) {
  const isTeams = playerCount === 4;
  const teamCount = isTeams ? 2 : playerCount;
  const bidderTeam = getTeamIndex(bidderSeat, playerCount);

  const rawPoints = Array(teamCount).fill(0);
  const teamTricks = Array(teamCount).fill(0);

  for (let s = 0; s < playerCount; s++) {
    const tIdx = getTeamIndex(s, playerCount);
    const tricks = tricksWonBySeat[s] || 0;
    teamTricks[tIdx] += tricks;
    rawPoints[tIdx] += tricks * POINTS_PER_TRICK;
  }

  const highTrumpTeam = highTrumpSeat !== null ? getTeamIndex(highTrumpSeat, playerCount) : null;
  if (highTrumpTeam !== null) {
    rawPoints[highTrumpTeam] += HIGH_TRUMP_BONUS;
  }

  const bidderMade = rawPoints[bidderTeam] >= bidAmount;
  const teamDeltas = rawPoints.slice();
  if (!bidderMade) {
    teamDeltas[bidderTeam] = -bidAmount;
  }

  return {
    isTeams,
    bidderTeam,
    bidderSeat,
    bidAmount,
    bidderMade,
    bidderRawPoints: rawPoints[bidderTeam],
    highTrumpSeat,
    highTrumpTeam,
    teamTricks,
    rawPoints,
    teamDeltas,
  };
}

export function sortHand(hand, trumpSuit) {
  const suitOrder =
    trumpSuit === 'S' || trumpSuit === 'C'
      ? ['H', 'S', 'D', 'C']
      : ['S', 'H', 'C', 'D'];

  return hand.slice().sort((a, b) => {
    const aTrump = trumpSuit ? isTrump(a, trumpSuit) : false;
    const bTrump = trumpSuit ? isTrump(b, trumpSuit) : false;
    if (aTrump && !bTrump) return -1;
    if (!aTrump && bTrump) return 1;
    if (aTrump && bTrump) {
      return getTrumpPower(b, trumpSuit) - getTrumpPower(a, trumpSuit);
    }
    const suitDiff = suitOrder.indexOf(a.suit) - suitOrder.indexOf(b.suit);
    if (suitDiff !== 0) return suitDiff;
    return getPlainPower(b) - getPlainPower(a);
  });
}

export function getTrumpHierarchyLabels(trumpSuit) {
  const sym = SUIT_META[trumpSuit].symbol;
  if (trumpSuit === 'H') {
    return ['5♥', 'J♥', 'A♥', 'K♥', 'Q♥', '10♥', '9♥', '8♥', '7♥', '6♥', '4♥', '3♥', '2♥'];
  }
  if (trumpSuit === 'D') {
    return ['5♦', 'J♦', 'A♥', 'A♦', 'K♦', 'Q♦', '10♦', '9♦', '8♦', '7♦', '6♦', '4♦', '3♦', '2♦'];
  }
  return [
    `5${sym}`,
    `J${sym}`,
    'A♥',
    `A${sym}`,
    `K${sym}`,
    `Q${sym}`,
    `2${sym}`,
    `3${sym}`,
    `4${sym}`,
    `6${sym}`,
    `7${sym}`,
    `8${sym}`,
    `9${sym}`,
    `10${sym}`,
  ];
}
