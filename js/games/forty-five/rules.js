/**
 * Forty-Five (45s) — Pure Rules Engine
 * Faithful to the Bicycle Cards rules:
 * https://bicyclecards.com/how-to-play/forty-five/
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

export const TARGET_SCORE = 45;

const BLACK_TRUMP_LOW = ['10', '9', '8', '7', '6', '4', '3', '2', 'Q', 'K', 'A'];
const RED_TRUMP_LOW = ['2', '3', '4', '6', '7', '8', '9', '10', 'Q', 'K', 'A'];

const BLACK_PLAIN_ORDER = ['10', '9', '8', '7', '6', '5', '4', '3', '2', 'A', 'J', 'Q', 'K'];
const RED_PLAIN_ORDER = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];

export function isAceOfHearts(card) {
  return card.suit === 'H' && card.rank === 'A';
}

export function isTrump(card, trumpSuit) {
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

export function getLegalPlays(hand, leadCard, trumpSuit) {
  if (!leadCard) return hand.slice();

  if (isTrump(leadCard, trumpSuit)) {
    const leadPower = getTrumpPower(leadCard, trumpSuit);
    const trumpsInHand = hand.filter((c) => isTrump(c, trumpSuit));
    if (trumpsInHand.length === 0) return hand.slice();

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

export function scoreHand(tricksWon, scoringMode = 'standard') {
  const winnerIndex = tricksWon[0] >= tricksWon[1] ? 0 : 1;
  const winTricks = tricksWon[winnerIndex];
  let points = 0;

  if (scoringMode === 'alternative') {
    if (winTricks === 3) points = 5;
    else if (winTricks === 4) points = 15;
    else if (winTricks === 5) points = 25;
  } else {
    if (winTricks === 3 || winTricks === 4) points = 5;
    else if (winTricks === 5) points = 10;
  }

  return { winnerIndex, winTricks, points };
}

export function checkRobEligibility(hands, turnedCard, dealerIndex) {
  if (!turnedCard) return null;

  if (turnedCard.rank === 'A') {
    return { playerIndex: dealerIndex, reason: 'turned-ace' };
  }

  for (let p = 0; p < hands.length; p++) {
    const hasTrumpAce = hands[p].some(
      (c) => c.suit === turnedCard.suit && c.rank === 'A'
    );
    if (hasTrumpAce) {
      return { playerIndex: p, reason: 'holds-ace' };
    }
  }

  return null;
}

export function sortHand(hand, trumpSuit) {
  const suitOrder =
    trumpSuit === 'S' || trumpSuit === 'C'
      ? ['H', 'S', 'D', 'C']
      : ['S', 'H', 'C', 'D'];

  return hand.slice().sort((a, b) => {
    const aTrump = isTrump(a, trumpSuit);
    const bTrump = isTrump(b, trumpSuit);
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
