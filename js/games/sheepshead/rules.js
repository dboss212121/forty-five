/**
 * Sheepshead (American Schafkopf) — Pure Rules Engine
 * Implements the Wisconsin 32-card Piquet rules (3, 4, or 5 players)
 * with configurable house rules:
 *   - Partner mode (5P): 'called-ace' | 'jack-diamonds'
 *   - No-picker mode: 'leaster' | 'forced-pick' | 'doubler'
 *   - Double on the bump: true | false
 *   - Spitz (7♦ as 2nd-highest trump): true | false
 */

import {
  PIQUET_RANKS,
  SUIT_META,
  createDeck as createBaseDeck,
  shuffleDeck,
  cardLabel,
} from '../../core/deck.js';

export { SUIT_META, shuffleDeck, cardLabel };

export const FAIL_SUITS = ['C', 'S', 'H'];
export const TOTAL_CARD_POINTS = 120;

export const CARD_POINTS = {
  A: 11,
  '10': 10,
  K: 4,
  Q: 3,
  J: 2,
  '9': 0,
  '8': 0,
  '7': 0,
};

// Trump order from lowest (index 0) to highest (index 13)
const STANDARD_TRUMP_IDS = [
  '7D', '8D', '9D', 'KD', '10D', 'AD',
  'JD', 'JH', 'JS', 'JC',
  'QD', 'QH', 'QS', 'QC',
];

const SPITZ_TRUMP_IDS = [
  '8D', '9D', 'KD', '10D', 'AD',
  'JD', 'JH', 'JS', 'JC',
  'QD', 'QH', 'QS', '7D', 'QC',
];

const FAIL_RANK_ORDER = ['7', '8', '9', 'K', '10', 'A']; // lowest -> highest

export function createSheepsheadDeck() {
  return createBaseDeck(PIQUET_RANKS);
}

export function getDealLayout(playerCount) {
  if (playerCount === 3) return { handSize: 10, blindSize: 2 };
  if (playerCount === 4) return { handSize: 7, blindSize: 4 };
  return { handSize: 6, blindSize: 2 }; // 5-handed classic
}

export function getCardPoints(card) {
  if (!card) return 0;
  return CARD_POINTS[card.rank] || 0;
}

export function sumCardPoints(cards) {
  return (cards || []).reduce((acc, c) => acc + getCardPoints(c), 0);
}

export function isTrump(card) {
  if (!card) return false;
  return card.rank === 'Q' || card.rank === 'J' || card.suit === 'D';
}

export function getEffectiveSuit(card) {
  return isTrump(card) ? 'TRUMP' : card.suit;
}

export function getTrumpPower(card, { spitz = false } = {}) {
  if (!isTrump(card)) return 0;
  const table = spitz ? SPITZ_TRUMP_IDS : STANDARD_TRUMP_IDS;
  return table.indexOf(card.id) + 1; // 1..14
}

export function getFailPower(card) {
  if (!card || isTrump(card)) return 0;
  return FAIL_RANK_ORDER.indexOf(card.rank) + 1; // 1..6
}

export function getTrumpHierarchyLabels({ spitz = false } = {}) {
  const table = spitz ? SPITZ_TRUMP_IDS : STANDARD_TRUMP_IDS;
  return table
    .slice()
    .reverse()
    .map((id) => {
      const suit = id.slice(-1);
      const rank = id.slice(0, -1);
      return `${rank}${SUIT_META[suit].symbol}`;
    });
}

/**
 * Returns callable partner options for the Picker (5-handed Called Ace).
 * Rules:
 *  - May call any fail Ace (♣, ♠, ♥) they do NOT hold, provided they hold at least one fail card of that suit.
 *  - If holding all 3 fail Aces, may call any fail 10 they do NOT hold (still holding the Ace of that suit).
 *  - May always choose 'ALONE' to go alone (1v4).
 */
export function getCallablePartners(pickerHand) {
  const options = [];
  const hasCard = (rank, suit) => pickerHand.some((c) => c.rank === rank && c.suit === suit);
  const hasFailSuit = (suit) => pickerHand.some((c) => !isTrump(c) && c.suit === suit);

  for (const suit of FAIL_SUITS) {
    if (!hasCard('A', suit) && hasFailSuit(suit)) {
      options.push({
        type: 'card',
        cardId: `A${suit}`,
        suit,
        rank: 'A',
        label: `Ace of ${SUIT_META[suit].name} (A${SUIT_META[suit].symbol})`,
      });
    }
  }

  // Edge case: Picker holds all 3 fail Aces -> allowed to call a missing fail 10
  const holdsAllThreeFailAces = FAIL_SUITS.every((s) => hasCard('A', s));
  if (holdsAllThreeFailAces) {
    for (const suit of FAIL_SUITS) {
      if (!hasCard('10', suit)) {
        options.push({
          type: 'card',
          cardId: `10${suit}`,
          suit,
          rank: '10',
          label: `Ten of ${SUIT_META[suit].name} (10${SUIT_META[suit].symbol})`,
        });
      }
    }
  }

  options.push({
    type: 'alone',
    cardId: null,
    suit: null,
    rank: null,
    label: 'Go Alone (1 vs 4)',
  });

  return options;
}

/**
 * Determines legal plays for a seat, enforcing:
 *  - Follow effective suit (TRUMP or fail suit ♣/♠/♥)
 *  - Called Ace rules (before called suit is led):
 *    - Partner must hold the called card until called suit is led (unless forced)
 *    - Partner MUST play the called card on the first trick where called suit is led
 *    - Picker must keep at least 1 card of the called suit until it is led (unless forced)
 */
export function getLegalPlays(hand, leadCard, context = {}) {
  const {
    calledCardId = null,
    calledSuit = null,
    calledSuitLed = false,
    isPicker = false,
    isPartner = false,
  } = context;

  const partnerMustPlayCalled =
    !calledSuitLed &&
    isPartner &&
    calledCardId &&
    calledSuit &&
    leadCard &&
    getEffectiveSuit(leadCard) === calledSuit &&
    hand.some((c) => c.id === calledCardId);

  if (partnerMustPlayCalled) {
    return hand.filter((c) => c.id === calledCardId);
  }

  let candidates;
  if (!leadCard) {
    candidates = hand.slice();
  } else {
    const leadSuit = getEffectiveSuit(leadCard);
    const matching = hand.filter((c) => getEffectiveSuit(c) === leadSuit);
    candidates = matching.length > 0 ? matching : hand.slice();
  }

  // Enforce hold restrictions before the called suit has been led
  if (calledCardId && calledSuit && !calledSuitLed) {
    const leadingCalledSuitNow = !leadCard ? false : getEffectiveSuit(leadCard) === calledSuit;

    // Partner cannot slough the called Ace/10 on another suit if they have another legal card
    if (isPartner && !leadingCalledSuitNow && leadCard) {
      const filtered = candidates.filter((c) => c.id !== calledCardId);
      if (filtered.length > 0) candidates = filtered;
    }

    // Picker cannot slough their last hold card of the called suit on an unrelated trick
    if (isPicker && leadCard && !leadingCalledSuitNow) {
      const calledSuitCardsInHand = hand.filter((c) => getEffectiveSuit(c) === calledSuit);
      if (calledSuitCardsInHand.length === 1) {
        const holdCardId = calledSuitCardsInHand[0].id;
        const filtered = candidates.filter((c) => c.id !== holdCardId);
        if (filtered.length > 0) candidates = filtered;
      }
    }
  }

  return candidates;
}

/**
 * Determines winner of a trick (array of `{ playerIndex, card }` in play order).
 */
export function determineTrickWinner(trick, { spitz = false } = {}) {
  if (!trick || trick.length === 0) return null;
  const leadSuit = getEffectiveSuit(trick[0].card);
  let best = trick[0];

  for (let i = 1; i < trick.length; i++) {
    const chal = trick[i];
    const bestTrump = isTrump(best.card);
    const chalTrump = isTrump(chal.card);

    if (chalTrump && !bestTrump) {
      best = chal;
    } else if (chalTrump && bestTrump) {
      if (getTrumpPower(chal.card, { spitz }) > getTrumpPower(best.card, { spitz })) {
        best = chal;
      }
    } else if (!bestTrump && getEffectiveSuit(chal.card) === leadSuit) {
      if (getFailPower(chal.card) > getFailPower(best.card)) {
        best = chal;
      }
    }
  }
  return best.playerIndex;
}

/**
 * Sorts a Sheepshead hand: Trump (highest -> lowest), then fail suits (♣, ♥, ♠) highest -> lowest.
 */
export function sortHand(hand, { spitz = false } = {}) {
  const failOrder = ['C', 'H', 'S'];
  return hand.slice().sort((a, b) => {
    const aT = isTrump(a);
    const bT = isTrump(b);
    if (aT && !bT) return -1;
    if (!aT && bT) return 1;
    if (aT && bT) return getTrumpPower(b, { spitz }) - getTrumpPower(a, { spitz });
    const sDiff = failOrder.indexOf(a.suit) - failOrder.indexOf(b.suit);
    if (sDiff !== 0) return sDiff;
    return getFailPower(b) - getFailPower(a);
  });
}

/**
 * Computes zero-sum game points for a completed Sheepshead hand.
 */
export function scoreSheepsheadHand({
  playerCount = 5,
  pickerIndex = null,
  partnerIndex = null,
  cardPointsBySeat, // array of card points won in tricks per seat
  buryPoints = 0,
  tricksWonBySeat, // array of trick counts per seat
  isLeaster = false,
  doubleOnBump = true,
  multiplier = 1,
}) {
  const deltas = Array(playerCount).fill(0);

  if (isLeaster) {
    // Player with the FEWEST card points who won at least 1 trick wins +1 from each other player.
    // Exception: if one player took EVERY trick, that player wins!
    const totalTricks = tricksWonBySeat.reduce((a, b) => a + b, 0);
    const sweepSeat = tricksWonBySeat.findIndex((t) => t === totalTricks);
    let winnerSeat = null;
    let reason = '';

    if (sweepSeat !== -1) {
      winnerSeat = sweepSeat;
      reason = 'Took every trick in Leaster!';
    } else {
      const eligible = [];
      for (let i = 0; i < playerCount; i++) {
        if (tricksWonBySeat[i] > 0) {
          eligible.push({ seat: i, pts: cardPointsBySeat[i] });
        }
      }
      eligible.sort((a, b) => a.pts - b.pts);
      if (eligible.length > 0) {
        const lowestPts = eligible[0].pts;
        const tied = eligible.filter((e) => e.pts === lowestPts);
        if (tied.length === 1) {
          winnerSeat = tied[0].seat;
          reason = `Lowest count (${lowestPts} pts) with a trick`;
        } else {
          reason = `Tied at ${lowestPts} pts — Wash (0 pts)`;
        }
      } else {
        reason = 'Wash (0 pts)';
      }
    }

    if (winnerSeat !== null) {
      const unit = 1 * multiplier;
      for (let i = 0; i < playerCount; i++) {
        if (i === winnerSeat) {
          deltas[i] = unit * (playerCount - 1);
        } else {
          deltas[i] = -unit;
        }
      }
    }

    return {
      isLeaster: true,
      winnerSeat,
      pickerWon: false,
      pickerPoints: 0,
      defenderPoints: 0,
      grade: winnerSeat !== null ? 'Leaster Win' : 'Wash',
      reason,
      deltas,
    };
  }

  const hasPartner = partnerIndex !== null && partnerIndex !== pickerIndex;
  const pickerTeamSeats = hasPartner ? [pickerIndex, partnerIndex] : [pickerIndex];
  const defenderSeats = [];
  for (let i = 0; i < playerCount; i++) {
    if (!pickerTeamSeats.includes(i)) defenderSeats.push(i);
  }

  const pickerTricks = pickerTeamSeats.reduce((acc, s) => acc + tricksWonBySeat[s], 0);
  const defenderTricks = defenderSeats.reduce((acc, s) => acc + tricksWonBySeat[s], 0);

  // Buried points count for picker's team if picker's side took at least 1 trick
  const rawPickerTrickPts = pickerTeamSeats.reduce((acc, s) => acc + cardPointsBySeat[s], 0);
  const pickerPoints = rawPickerTrickPts + (pickerTricks > 0 ? buryPoints : 0);
  const defenderPoints = TOTAL_CARD_POINTS - pickerPoints;

  const pickerWon = pickerPoints >= 61;

  // Base stakes: Normal = 1, Schneider (<31) = 2, No Trick / Schwarz = 3
  let baseUnit = 1;
  let grade = 'Normal';

  if (pickerWon) {
    if (defenderTricks === 0) {
      baseUnit = 3;
      grade = 'No Trick (Schwarz)';
    } else if (defenderPoints < 31) {
      baseUnit = 2;
      grade = 'Schneider';
    }
  } else {
    if (pickerTricks === 0) {
      baseUnit = 3;
      grade = 'No Trick (Schwarz)';
    } else if (pickerPoints < 31) {
      baseUnit = 2;
      grade = 'Schneider';
    }
    if (doubleOnBump) {
      baseUnit *= 2;
      grade = `${grade} • Bumped ×2`;
    }
  }

  const unit = baseUnit * multiplier;
  const sign = pickerWon ? 1 : -1;

  if (hasPartner) {
    // 5P (or 4P with partner): Picker ±2u, Partner ±1u, each Defender ∓1u (zero-sum for 5P: 2+1 = 3 defenders)
    const defCount = defenderSeats.length;
    const partnerShare = 1;
    const pickerShare = Math.max(1, defCount - partnerShare);
    deltas[pickerIndex] = sign * pickerShare * unit;
    deltas[partnerIndex] = sign * partnerShare * unit;
    for (const d of defenderSeats) {
      deltas[d] = -sign * unit;
    }
  } else {
    // Alone / cut-throat (3P, 4P, or 5P alone): Picker ±(N-1)u, each defender ∓1u
    const defCount = defenderSeats.length;
    deltas[pickerIndex] = sign * defCount * unit;
    for (const d of defenderSeats) {
      deltas[d] = -sign * unit;
    }
  }

  return {
    isLeaster: false,
    winnerSeat: null,
    pickerWon,
    pickerPoints,
    defenderPoints,
    grade,
    reason: pickerWon
      ? `Picker's side won ${pickerPoints}–${defenderPoints}`
      : `Defenders won ${defenderPoints}–${pickerPoints}`,
    deltas,
  };
}
