import { RANK_VALUE, evaluateHand, getLegalPokerActions } from './rules.js';

/**
 * Estimates pre-flop hole-card strength on a 0..1 scale.
 */
function preflopStrength(hole) {
  if (!hole || hole.length < 2) return 0.35;
  const v1 = Math.max(RANK_VALUE[hole[0].rank], RANK_VALUE[hole[1].rank]);
  const v2 = Math.min(RANK_VALUE[hole[0].rank], RANK_VALUE[hole[1].rank]);
  const suited = hole[0].suit === hole[1].suit;
  const gap = v1 - v2;

  if (v1 === v2) {
    // Pocket pairs: 22 -> 0.58, AA -> 0.98
    return 0.54 + ((v1 - 2) / 12) * 0.44;
  }

  let score = ((v1 + v2) / 28) * 0.56;
  if (v1 === 14) score += 0.14;
  else if (v1 === 13) score += 0.08;
  if (suited) score += 0.08;
  if (gap === 1) score += 0.06;
  else if (gap === 2) score += 0.03;
  else if (gap >= 5) score -= 0.06;

  return Math.max(0.12, Math.min(0.92, score));
}

/**
 * Estimates post-flop strength (made hand + flush/straight draw awareness) on 0..1 scale.
 */
function postflopStrength(hole, board) {
  const all = [...hole, ...board];
  const ev = evaluateHand(all);
  if (!ev) return 0.35;

  const baseByCategory = [0.22, 0.48, 0.68, 0.78, 0.85, 0.89, 0.94, 0.98, 0.99, 1.0];
  let strength = baseByCategory[ev.category] || 0.25;

  // Adjust One Pair strength by pair rank relative to board
  if (ev.category === 1) {
    const pairRank = ev.rankVector[1];
    const boardMax = Math.max(...board.map((c) => RANK_VALUE[c.rank]));
    if (pairRank >= boardMax) strength += 0.12; // Top pair or overpair
    else if (pairRank <= 6) strength -= 0.08;
  }

  // Draw bonuses before the river
  if (board.length < 5) {
    const suitCounts = {};
    for (const c of all) suitCounts[c.suit] = (suitCounts[c.suit] || 0) + 1;
    if (Object.values(suitCounts).some((cnt) => cnt === 4)) {
      strength = Math.max(strength, 0.58); // Flush draw
    }
    const vals = [...new Set(all.map((c) => RANK_VALUE[c.rank]))].sort((a, b) => a - b);
    for (let i = 0; i <= vals.length - 4; i++) {
      if (vals[i + 3] - vals[i] === 3) {
        strength = Math.max(strength, 0.55); // Open-ended straight draw
        break;
      }
    }
  }

  return Math.max(0.1, Math.min(1.0, strength));
}

/**
 * Chooses a poker action (`fold`, `check`, `call`, or `raise` with `amount`) for an AI bot.
 */
export function chooseAiPokerAction({
  hole,
  board,
  chips,
  pot,
  currentBet,
  playerBet,
  minRaiseIncrement,
  bigBlind,
  canRaise = true,
  rng = Math.random,
}) {
  const legal = getLegalPokerActions({
    chips,
    currentBet,
    playerBet,
    minRaiseIncrement,
    bigBlind,
    canRaise,
  });

  const baseStrength = board.length === 0 ? preflopStrength(hole) : postflopStrength(hole, board);
  // Slight personality jitter so bots aren't robotic
  const jitter = (rng() - 0.5) * 0.14;
  const strength = Math.max(0.05, Math.min(1, baseStrength + jitter));

  const potOdds = legal.toCall > 0 ? legal.toCall / Math.max(1, pot + legal.toCall) : 0;

  // Facing no bet: Check or Bet
  if (legal.canCheck) {
    if (legal.canRaise && (strength > 0.66 || (strength > 0.45 && rng() < 0.16))) {
      const target = Math.round(
        Math.max(legal.minRaiseTo, Math.min(legal.maxRaiseTo, playerBet + Math.max(bigBlind * 2, pot * (strength > 0.82 ? 0.72 : 0.48))))
      );
      const snapped = Math.max(legal.minRaiseTo, Math.min(legal.maxRaiseTo, Math.round(target / 5) * 5 || legal.minRaiseTo));
      return { action: 'raise', amount: snapped };
    }
    return { action: 'check' };
  }

  // Facing a bet
  if (strength < potOdds * 0.92 && legal.toCall > bigBlind * 0.5) {
    // Occasional stubborn call with small bets
    if (legal.toCall <= bigBlind && strength > 0.28) {
      return { action: 'call' };
    }
    return { action: 'fold' };
  }

  // Strong hand -> Raise!
  if (legal.canRaise && strength > 0.76 && rng() < 0.68) {
    const raiseSize = Math.max(
      legal.minRaiseTo,
      Math.min(legal.maxRaiseTo, Math.round((currentBet + Math.max(bigBlind * 2, pot * 0.6)) / 5) * 5)
    );
    return { action: 'raise', amount: Math.max(legal.minRaiseTo, Math.min(legal.maxRaiseTo, raiseSize)) };
  }

  // Avoid calling massive all-in shoves with weak pairs
  if (legal.callAmount > chips * 0.55 && strength < 0.54) {
    return { action: 'fold' };
  }

  return { action: 'call' };
}
