import {
  isTrump,
  getTrumpPower,
  getFailPower,
  getCardPoints,
  getEffectiveSuit,
  getCallablePartners,
  getLegalPlays,
  determineTrickWinner,
} from './rules.js';

/**
 * Evaluates whether an AI seat should pick up the blind.
 */
export function chooseAiPick(hand, { seatOffsetFromLeft = 0, playerCount = 5, spitz = false } = {}) {
  const trumps = hand.filter(isTrump);
  const queens = trumps.filter((c) => c.rank === 'Q').length;
  const jacks = trumps.filter((c) => c.rank === 'J').length;
  const hasQC = hand.some((c) => c.id === 'QC');
  const failAces = hand.filter((c) => !isTrump(c) && c.rank === 'A').length;

  let strength = trumps.length * 1.4 + queens * 2.1 + jacks * 1.1 + failAces * 0.9 + (hasQC ? 1.0 : 0);
  if (spitz && hand.some((c) => c.id === '7D')) strength += 1.8;

  // Earlier seats need slightly stronger hands; last seat ("on the end") can pick lighter
  const onEnd = seatOffsetFromLeft === playerCount - 1;
  const threshold = playerCount === 3 ? 11.2 : playerCount === 4 ? 9.0 : onEnd ? 6.9 : 8.2;

  return strength >= threshold;
}

/**
 * Chooses `buryCount` cards (2 or 4) for an AI picker to bury face-down.
 * Strategy:
 *  - Never bury Queens or high Jacks unless forced.
 *  - Prefer burying high-point fail cards (A/10/K) to stash points AND create voids.
 *  - In Called Ace mode, preserve at least 1 fail card of a suit whose Ace we do NOT hold.
 */
export function chooseAiBury(hand, { buryCount = 2, partnerMode = 'called-ace', playerCount = 5, spitz = false } = {}) {
  const remaining = hand.slice();
  const buried = [];

  // Identify a suit to keep a hold card for if 5P Called Ace
  let protectedCardId = null;
  if (playerCount === 5 && partnerMode === 'called-ace') {
    const callable = getCallablePartners(remaining).filter((o) => o.type === 'card');
    if (callable.length > 0) {
      // Pick a fail suit where we have a low hold card (7/8/9)
      let bestHold = null;
      for (const opt of callable) {
        const suitCards = remaining
          .filter((c) => !isTrump(c) && c.suit === opt.suit)
          .sort((a, b) => getCardPoints(a) - getCardPoints(b));
        if (suitCards.length > 0 && (!bestHold || getCardPoints(suitCards[0]) < getCardPoints(bestHold))) {
          bestHold = suitCards[0];
        }
      }
      if (bestHold) protectedCardId = bestHold.id;
    }
  }

  for (let n = 0; n < buryCount; n++) {
    const scored = remaining.map((card) => {
      let score = 0;
      if (card.id === protectedCardId) score -= 500;
      if (isTrump(card)) {
        const power = getTrumpPower(card, { spitz });
        score -= 120 + power * 10;
        // Burying A♦ or 10♦ is slightly less bad than burying a Queen if forced
        if (card.rank === 'A' || card.rank === '10') score += 18;
      } else {
        // High-point fail cards (10, K, A) are great to bury!
        const pts = getCardPoints(card);
        const suitCount = remaining.filter((c) => !isTrump(c) && c.suit === card.suit).length;
        score += pts * 6;
        // Prefer creating a void (short suit)
        if (suitCount === 1) score += 26;
        else if (suitCount === 2) score += 10;
        // Keep fail Aces slightly more often than 10s so they can win tricks
        if (card.rank === 'A') score -= 8;
      }
      return { card, score };
    });

    scored.sort((a, b) => b.score - a.score);
    const chosen = scored[0].card;
    buried.push(chosen);
    const idx = remaining.findIndex((c) => c.id === chosen.id);
    if (idx !== -1) remaining.splice(idx, 1);
  }

  return buried;
}

/**
 * Chooses which partner Ace (or Go Alone) an AI picker calls in 5P Called Ace mode.
 */
export function chooseAiPartnerCall(hand, { spitz = false } = {}) {
  const options = getCallablePartners(hand);
  const cardOptions = options.filter((o) => o.type === 'card');

  const trumps = hand.filter(isTrump);
  const queens = trumps.filter((c) => c.rank === 'Q').length;
  // Go alone only with a monster hand or if no callable fail suits exist
  if (cardOptions.length === 0 || (trumps.length >= 5 && queens >= 3)) {
    return options.find((o) => o.type === 'alone');
  }

  // Prefer calling a suit where we hold a singleton (so we can trump it on the 2nd round!)
  const ranked = cardOptions
    .map((opt) => {
      const count = hand.filter((c) => !isTrump(c) && c.suit === opt.suit).length;
      return { opt, score: count === 1 ? 10 : 5 - count };
    })
    .sort((a, b) => b.score - a.score);

  return ranked[0].opt;
}

/**
 * Chooses a legal card for an AI seat to play during a trick.
 */
export function chooseAiCard(hand, trick, context = {}) {
  const {
    seatIndex,
    pickerIndex,
    partnerIndex,
    partnerRevealed = false,
    isLeaster = false,
    spitz = false,
    playerCount = 5,
  } = context;

  const leadCard = trick.length > 0 ? trick[0].card : null;
  const legal = getLegalPlays(hand, leadCard, context);
  if (legal.length === 1) return legal[0];

  const cardStrength = (c) =>
    isTrump(c) ? 100 + getTrumpPower(c, { spitz }) * 5 : getFailPower(c) * 4;

  // Leaster mode: avoid winning tricks with points!
  if (isLeaster) {
    if (!leadCard) {
      // Lead lowest non-point card
      return legal.slice().sort((a, b) => getCardPoints(a) - getCardPoints(b) || cardStrength(a) - cardStrength(b))[0];
    }
    const losing = legal.filter((c) => {
      const winner = determineTrickWinner([...trick, { playerIndex: seatIndex, card: c }], { spitz });
      return winner !== seatIndex;
    });
    if (losing.length > 0) {
      // Dump highest-point card safely onto someone else!
      return losing.sort((a, b) => getCardPoints(b) - getCardPoints(a) || cardStrength(b) - cardStrength(a))[0];
    }
    return legal.slice().sort((a, b) => getCardPoints(a) - getCardPoints(b) || cardStrength(a) - cardStrength(b))[0];
  }

  const amPicker = seatIndex === pickerIndex;
  const amPartner = seatIndex === partnerIndex;
  const amPickerSide = amPicker || amPartner;

  // Leading a trick
  if (!leadCard) {
    const trumps = legal.filter(isTrump).sort((a, b) => getTrumpPower(b, { spitz }) - getTrumpPower(a, { spitz }));
    const fails = legal.filter((c) => !isTrump(c)).sort((a, b) => getFailPower(b) - getFailPower(a));

    if (amPicker) {
      // Picker likes to pull trump with a high Queen or mid trump
      if (trumps.length >= 2) return trumps[0];
      if (fails.length > 0 && fails[0].rank === 'A') return fails[0];
      return legal[0];
    }
    // Defenders lead fail Aces or called suit to smoke out partner
    if (fails.length > 0 && fails[0].rank === 'A') return fails[0];
    if (fails.length > 0) return fails[fails.length - 1];
    return trumps[trumps.length - 1];
  }

  // Following in a trick
  const currentWinner = determineTrickWinner(trick, { spitz });
  const trickPts = trick.reduce((s, t) => s + getCardPoints(t.card), 0);
  const lastToAct = trick.length === playerCount - 1;

  // Determine if current winner is known to be our teammate
  let teammateWinning = false;
  if (amPartner && currentWinner === pickerIndex) {
    teammateWinning = true;
  } else if (amPicker && partnerRevealed && currentWinner === partnerIndex) {
    teammateWinning = true;
  } else if (!amPickerSide && currentWinner !== pickerIndex && (!partnerRevealed || currentWinner !== partnerIndex)) {
    // Defender: teammate is winning (likely, unless unrevealed partner)
    teammateWinning = lastToAct || partnerRevealed;
  }

  if (teammateWinning) {
    // Schmear! Throw high points (A or 10) if we won't accidentally waste a Queen
    const nonHighTrump = legal.filter((c) => !isTrump(c) || getTrumpPower(c, { spitz }) <= 6);
    const pool = nonHighTrump.length > 0 ? nonHighTrump : legal;
    return pool.sort((a, b) => getCardPoints(b) - getCardPoints(a) || cardStrength(a) - cardStrength(b))[0];
  }

  // Try to win the trick if there are points at stake or we're last to act
  const winners = legal.filter((c) => {
    const w = determineTrickWinner([...trick, { playerIndex: seatIndex, card: c }], { spitz });
    return w === seatIndex;
  });

  if (winners.length > 0 && (trickPts >= 10 || lastToAct || amPicker)) {
    // Win cheaply (use weakest winning card, unless high points where a Queen locks it up)
    winners.sort((a, b) => cardStrength(a) - cardStrength(b));
    return winners[0];
  }

  // Can't win (or don't want to spend a Queen on 0 points): throw lowest-point weakest card
  return legal
    .slice()
    .sort((a, b) => getCardPoints(a) - getCardPoints(b) || cardStrength(a) - cardStrength(b))[0];
}
