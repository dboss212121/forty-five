/**
 * Shared deck primitives used across Forty-Five, Sheepshead, and Texas Hold'em.
 */

export const SUITS = ['S', 'H', 'C', 'D'];
export const STANDARD_RANKS = ['2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A'];
export const PIQUET_RANKS = ['7', '8', '9', '10', 'J', 'Q', 'K', 'A'];

export const SUIT_META = {
  S: { name: 'Spades', symbol: '♠', color: 'black' },
  H: { name: 'Hearts', symbol: '♥', color: 'red' },
  C: { name: 'Clubs', symbol: '♣', color: 'black' },
  D: { name: 'Diamonds', symbol: '♦', color: 'red' },
};

export function createDeck(ranks = STANDARD_RANKS, suits = SUITS) {
  const deck = [];
  for (const suit of suits) {
    for (const rank of ranks) {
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

export function cardLabel(card) {
  if (!card) return '';
  return `${card.rank}${SUIT_META[card.suit].symbol}`;
}
