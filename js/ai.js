import {
  isTrump,
  getTrumpPower,
  getPlainPower,
  getLegalPlays,
  determineTrickWinner,
} from './rules.js';

/**
 * Evaluates a card's overall hand value for discard/keep heuristics.
 */
function cardValue(card, trumpSuit) {
  if (isTrump(card, trumpSuit)) {
    return 100 + getTrumpPower(card, trumpSuit) * 5;
  }
  return getPlainPower(card);
}

/**
 * Decides whether the AI should rob the turned trump card and which card to discard.
 * Returns `{ action: 'rob', discardId }` or `{ action: 'decline' }`.
 */
export function chooseAiRob(hand, turnedCard, trumpSuit) {
  // Never discard the Ace of trump if we hold it, and find the weakest card in hand
  const candidates = hand
    .filter((c) => !(c.suit === trumpSuit && c.rank === 'A'))
    .sort((a, b) => cardValue(a, trumpSuit) - cardValue(b, trumpSuit));

  if (candidates.length === 0) {
    return { action: 'decline' };
  }

  const weakest = candidates[0];
  const turnedVal = cardValue(turnedCard, trumpSuit);
  const weakestVal = cardValue(weakest, trumpSuit);

  if (turnedVal > weakestVal) {
    return { action: 'rob', discardId: weakest.id };
  }
  return { action: 'decline' };
}

/**
 * Chooses the best legal card for the AI to play.
 */
export function chooseAiCard(hand, leadCard, trumpSuit) {
  const legal = getLegalPlays(hand, leadCard, trumpSuit);
  if (legal.length === 1) return legal[0];

  // Leading a trick
  if (!leadCard) {
    const trumps = legal
      .filter((c) => isTrump(c, trumpSuit))
      .sort((a, b) => getTrumpPower(b, trumpSuit) - getTrumpPower(a, trumpSuit));
    const plains = legal
      .filter((c) => !isTrump(c, trumpSuit))
      .sort((a, b) => getPlainPower(b) - getPlainPower(a));

    // If holding a strong trump lead (5, J, A♥) and at least 2 trumps, assert control
    if (trumps.length >= 2 && getTrumpPower(trumps[0], trumpSuit) >= 12) {
      return trumps[0];
    }
    // Lead a plain King or Queen if we have one
    if (plains.length > 0 && getPlainPower(plains[0]) >= 12) {
      return plains[0];
    }
    // Otherwise lead a mid/high trump if we have plenty of trumps, or weakest plain
    if (trumps.length >= 3) {
      return trumps[trumps.length - 1];
    }
    if (plains.length > 0) {
      return plains[plains.length - 1];
    }
    return trumps[trumps.length - 1];
  }

  // Following a lead
  const winningCards = legal.filter((card) => {
    const winner = determineTrickWinner(
      [
        { playerIndex: 0, card: leadCard },
        { playerIndex: 1, card },
      ],
      trumpSuit
    );
    return winner === 1;
  });

  if (winningCards.length > 0) {
    // Win as cheaply as possible: prefer winning with a plain card over a trump
    winningCards.sort((a, b) => cardValue(a, trumpSuit) - cardValue(b, trumpSuit));
    return winningCards[0];
  }

  // Cannot win — dump the weakest legal card
  const sorted = legal.slice().sort((a, b) => cardValue(a, trumpSuit) - cardValue(b, trumpSuit));
  return sorted[0];
}
