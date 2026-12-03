/**
 * Forty-Five (45s) — Pure Rules Engine
 * Faithful to the Bicycle Cards rules:
 * https://bicyclecards.com/how-to-play/forty-five/
 */

export const SUITS = ['S', 'H', 'C', 'D'];
export const RANKS = ['2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A'];
export const TARGET_SCORE = 45;

export const SUIT_META = {
  S: { name: 'Spades', symbol: '♠', color: 'black' },
  H: { name: 'Hearts', symbol: '♥', color: 'red' },
  C: { name: 'Clubs', symbol: '♣', color: 'black' },
  D: { name: 'Diamonds', symbol: '♦', color: 'red' },
};

const BLACK_TRUMP_LOW = ['10', '9', '8', '7', '6', '4', '3', '2', 'Q', 'K', 'A'];
const RED_TRUMP_LOW = ['2', '3', '4', '6', '7', '8', '9', '10', 'Q', 'K', 'A'];

const BLACK_PLAIN_ORDER = ['10', '9', '8', '7', '6', '5', '4', '3', '2', 'A', 'J', 'Q', 'K'];
const RED_PLAIN_ORDER = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];

export function createDeck() {
  const deck = [];
  for (const suit of SUITS) {
    for (const rank of RANKS) {
      deck.push({ id: `${rank}${suit}`, suit, rank });
    }
  }
  return deck;
}

export function shuffleDeck(deck, rng = Math.random) {
  const copy = deck.slice();
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

export function isAceOfHearts(card) {
  return card.suit === 'H' && card.rank === 'A';
}

/**
 * Ace of Hearts is ALWAYS third-best trump regardless of trump suit.
 */
export function isTrump(card, trumpSuit) {
  return card.suit === trumpSuit || isAceOfHearts(card);
}

/**
 * Returns numeric trump strength (higher wins), or 0 if not trump.
 * Top 3 trumps are always:
 *   14: 5 of trump
 *   13: J of trump
 *   12: Ace of Hearts
 *   11: Ace of trump (when trump is not Hearts)
 *   10..1: remaining trumps ("Low in black, high in red")
 */
export function getTrumpPower(card, trumpSuit) {
  if (!isTrump(card, trumpSuit)) return 0;
  if (card.suit === trumpSuit && card.rank === '5') return 14;
  if (card.suit === trumpSuit && card.rank === 'J') return 13;
  if (isAceOfHearts(card)) return 12;

  const isBlack = trumpSuit === 'S' || trumpSuit === 'C';
  const order = isBlack ? BLACK_TRUMP_LOW : RED_TRUMP_LOW;
  return order.indexOf(card.rank) + 1; // 1..11
}

/**
 * Returns numeric strength within a plain (non-trump) suit (higher wins).
 * "Low in black, high in red":
 *   Black (S, C): K, Q, J, A, 2, 3, 4, 5, 6, 7, 8, 9, 10
 *   Red (D, H):   K, Q, J, 10, 9, 8, 7, 6, 5, 4, 3, 2, (A in Diamonds)
 */
export function getPlainPower(card) {
  const isBlack = card.suit === 'S' || card.suit === 'C';
  const order = isBlack ? BLACK_PLAIN_ORDER : RED_PLAIN_ORDER;
  return order.indexOf(card.rank) + 1; // 1..13
}

export function isTopThreeTrump(card, trumpSuit) {
  return getTrumpPower(card, trumpSuit) >= 12;
}

/**
 * Returns the subset of cards in `hand` that are legal to play given `leadCard`
 * (or null if leading the trick) and `trumpSuit`.
 */
export function getLegalPlays(hand, leadCard, trumpSuit) {
  if (!leadCard) return hand.slice();

  if (isTrump(leadCard, trumpSuit)) {
    const leadPower = getTrumpPower(leadCard, trumpSuit);
    const trumpsInHand = hand.filter((c) => isTrump(c, trumpSuit));
    if (trumpsInHand.length === 0) return hand.slice();

    // Reneging rule: 5 of trump, J of trump, and A♥ are NOT forced to follow
    // when a strictly lower trump is led.
    const forcedTrumps = trumpsInHand.filter((c) => {
      const power = getTrumpPower(c, trumpSuit);
      const exempt = power >= 12 && power > leadPower;
      return !exempt;
    });

    if (forcedTrumps.length === 0) {
      // Only exempt top-3 trumps are held; player may renege and play any card.
      return hand.slice();
    }

    // Player must follow with a trump (may play any trump they hold, including top-3).
    return trumpsInHand;
  }

  // Plain suit led: must follow that plain suit if possible, OR play any trump.
  const matchingPlain = hand.filter(
    (c) => !isTrump(c, trumpSuit) && c.suit === leadCard.suit
  );
  if (matchingPlain.length === 0) {
    return hand.slice();
  }

  const trumpsInHand = hand.filter((c) => isTrump(c, trumpSuit));
  return [...matchingPlain, ...trumpsInHand];
}

/**
 * Determines the winner of a completed trick.
 * `trick` is an array of `{ playerIndex, card }` in play order.
 */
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
 * Calculates points awarded after 5 tricks.
 * `scoringMode`: 'standard' (3-4 tricks = 5, 5 tricks = 10)
 *             or 'alternative' (3 tricks = 5, 4 tricks = 15, 5 tricks = 25)
 */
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

/**
 * Checks whether a player is eligible to Rob the Trump after the deal.
 * Returns `{ playerIndex, reason: 'turned-ace' | 'holds-ace' }` or `null`.
 */
export function checkRobEligibility(hands, turnedCard, dealerIndex) {
  if (!turnedCard) return null;

  // If the turned-up card is an Ace, the dealer may rob it.
  if (turnedCard.rank === 'A') {
    return { playerIndex: dealerIndex, reason: 'turned-ace' };
  }

  // Otherwise, whoever holds the Ace of the turned trump suit may rob.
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

/**
 * Sorts a hand cleanly: trumps first (strongest to weakest), then plain suits
 * alternating color where possible, strongest to weakest within each suit.
 */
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

/**
 * Returns the ordered list of trump labels for the visual cheat-sheet / reference bar.
 */
export function getTrumpHierarchyLabels(trumpSuit) {
  const sym = SUIT_META[trumpSuit].symbol;
  if (trumpSuit === 'H') {
    return ['5♥', 'J♥', 'A♥', 'K♥', 'Q♥', '10♥', '9♥', '8♥', '7♥', '6♥', '4♥', '3♥', '2♥'];
  }
  if (trumpSuit === 'D') {
    return ['5♦', 'J♦', 'A♥', 'A♦', 'K♦', 'Q♦', '10♦', '9♦', '8♦', '7♦', '6♦', '4♦', '3♦', '2♦'];
  }
  // Spades or Clubs ("Low in black")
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

export function cardLabel(card) {
  return `${card.rank}${SUIT_META[card.suit].symbol}`;
}
