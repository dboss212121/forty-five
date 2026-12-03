import {
  isTrump,
  getTrumpPower,
  getPlainPower,
  getLegalPlays,
  determineTrickWinner,
} from './rules.js';

function cardValue(card, trumpSuit) {
  if (isTrump(card, trumpSuit)) {
    return 100 + getTrumpPower(card, trumpSuit) * 5;
  }
  return getPlainPower(card);
}

export function chooseAiRob(hand, turnedCard, trumpSuit) {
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

export function chooseAiCard(hand, leadCard, trumpSuit) {
  const legal = getLegalPlays(hand, leadCard, trumpSuit);
  if (legal.length === 1) return legal[0];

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
    winningCards.sort((a, b) => cardValue(a, trumpSuit) - cardValue(b, trumpSuit));
    return winningCards[0];
  }

  const sorted = legal.slice().sort((a, b) => cardValue(a, trumpSuit) - cardValue(b, trumpSuit));
  return sorted[0];
}
