import {
  SUIT_META,
  isTrump,
  isAceOfHearts,
  getTrumpPower,
  getPlainPower,
  getLegalPlays,
  determineTrickWinner,
  cardLabel,
} from './rules.js';
import { chooseAiRob, chooseAiCard } from './ai.js';

/**
 * Generates beginner-friendly Assisted Play recommendations for Forty-Five.
 * Returns { headline, reason, recommendedCardIds: string[], recommendedAction: string | null, tip?: string }.
 */
export function getFortyFiveAdvice({ phase, hand, leadCard, trumpSuit, turnedCard, robInfo, isMyTurn }) {
  if (!isMyTurn || !hand || hand.length === 0) {
    return null;
  }

  const trumpMeta = trumpSuit ? SUIT_META[trumpSuit] : null;

  if (phase === 'robbing' && turnedCard && robInfo) {
    const decision = chooseAiRob(hand, turnedCard, trumpSuit);
    const turnedLbl = cardLabel(turnedCard);
    const turnedPower = getTrumpPower(turnedCard, trumpSuit);

    if (decision.action === 'rob') {
      const discardCard = hand.find((c) => c.id === decision.discardId);
      const discardLbl = discardCard ? cardLabel(discardCard) : 'your weakest card';
      let extra = '';
      if (turnedPower >= 13) {
        extra = ` ${turnedLbl} is one of the top two trumps in the entire deck!`;
      } else if (discardCard && !isTrump(discardCard, trumpSuit) && (discardCard.suit === 'S' || discardCard.suit === 'C') && discardCard.rank === '10') {
        extra = ' Remember: in black suits, 10 is the lowest card ("low in black").';
      }
      return {
        badge: 'ROB ADVICE',
        headline: `Rob ${turnedLbl} — Discard ${discardLbl}`,
        reason: `Trade away ${discardLbl} to add trump ${turnedLbl} to your hand.${extra}`,
        recommendedCardIds: discardCard ? [discardCard.id] : [],
        recommendedAction: 'rob',
      };
    }

    return {
      badge: 'ROB ADVICE',
      headline: robInfo.reason === 'turned-ace' ? 'Keep Your Hand' : 'Turn Down the Trump',
      reason: `Every card in your hand is already stronger than ${turnedLbl}. Keep your current hand!`,
      recommendedCardIds: [],
      recommendedAction: 'decline',
    };
  }

  if (phase === 'playing' && trumpSuit) {
    const legal = getLegalPlays(hand, leadCard, trumpSuit);
    const best = chooseAiCard(hand, leadCard, trumpSuit);
    if (!best) return null;

    const bestLbl = cardLabel(best);
    const bestIsTrump = isTrump(best, trumpSuit);
    const bestTrumpPower = getTrumpPower(best, trumpSuit);

    // Leading the trick
    if (!leadCard) {
      if (legal.length === 1) {
        return {
          badge: 'PLAY ADVICE',
          headline: `Play ${bestLbl}`,
          reason: 'Last card in your hand!',
          recommendedCardIds: [best.id],
          recommendedAction: null,
        };
      }

      if (bestIsTrump && bestTrumpPower === 14) {
        return {
          badge: 'PLAY ADVICE',
          headline: `Lead ${bestLbl} (Highest Trump)`,
          reason: `The 5 of ${trumpMeta.name} is the strongest card in the game — lead it to claim a guaranteed trick and pull your opponent's trumps.`,
          recommendedCardIds: [best.id],
          recommendedAction: null,
        };
      }
      if (bestIsTrump && bestTrumpPower === 13) {
        return {
          badge: 'PLAY ADVICE',
          headline: `Lead ${bestLbl} (2nd-Best Trump)`,
          reason: `The Jack of ${trumpMeta.name} beats everything except the 5 of ${trumpMeta.name}. Strong aggressive lead!`,
          recommendedCardIds: [best.id],
          recommendedAction: null,
        };
      }
      if (isAceOfHearts(best)) {
        return {
          badge: 'PLAY ADVICE',
          headline: `Lead A♥ (3rd-Best Trump)`,
          reason: `The Ace of Hearts is ALWAYS the 3rd-best trump (behind only 5 & J of ${trumpMeta.name}) — great card to assert control.`,
          recommendedCardIds: [best.id],
          recommendedAction: null,
        };
      }
      if (!bestIsTrump && getPlainPower(best) >= 12) {
        return {
          badge: 'PLAY ADVICE',
          headline: `Lead ${bestLbl} (High Plain Card)`,
          reason: `${bestLbl} is a top plain-suit card (K/Q are highest in every plain suit). Force your opponent to spend a trump or give you the trick.`,
          recommendedCardIds: [best.id],
          recommendedAction: null,
        };
      }
      if (bestIsTrump) {
        return {
          badge: 'PLAY ADVICE',
          headline: `Lead ${bestLbl} (Draw Trump)`,
          reason: `You have plenty of ${trumpMeta.name} trumps — lead a lower trump to flush out your opponent's trumps while keeping your top trumps safe.`,
          recommendedCardIds: [best.id],
          recommendedAction: null,
        };
      }

      const isBlackLow = (best.suit === 'S' || best.suit === 'C') && ['10', '9', '8'].includes(best.rank);
      return {
        badge: 'PLAY ADVICE',
        headline: `Lead ${bestLbl} (Probe / Save Trumps)`,
        reason: `Lead a weaker plain card to save your better cards for later.${isBlackLow ? ' Remember: in black suits, high numbers like 10/9 are actually the weakest ("low in black")!' : ''}`,
        recommendedCardIds: [best.id],
        recommendedAction: null,
      };
    }

    // Following a lead
    const leadLbl = cardLabel(leadCard);
    const canWin =
      determineTrickWinner(
        [
          { playerIndex: 0, card: leadCard },
          { playerIndex: 1, card: best },
        ],
        trumpSuit
      ) === 1;

    // Detect renege exemption (holding top-3 trump when lower trump led, choosing not to spend it)
    const leadIsTrump = isTrump(leadCard, trumpSuit);
    const hasTop3Trump = hand.some((c) => getTrumpPower(c, trumpSuit) >= 12 && getTrumpPower(c, trumpSuit) > getTrumpPower(leadCard, trumpSuit));
    const reneging = leadIsTrump && hasTop3Trump && !bestIsTrump;

    if (reneging) {
      return {
        badge: 'RENEGE RULE',
        headline: `Play ${bestLbl} (Save Your Top Trump!)`,
        reason: `Even though trump ${leadLbl} was led, 5, J, and A♥ are NEVER forced out by a lower trump! Dump ${bestLbl} and save your powerhouse trump.`,
        recommendedCardIds: [best.id],
        recommendedAction: null,
      };
    }

    if (canWin) {
      if (bestIsTrump && !leadIsTrump) {
        return {
          badge: 'PLAY ADVICE',
          headline: `Trump in with ${bestLbl}`,
          reason: `Play ${bestLbl} to beat ${leadLbl} and take the trick!${isAceOfHearts(best) ? ' (A♥ is always the 3rd-best trump.)' : ''}`,
          recommendedCardIds: [best.id],
          recommendedAction: null,
        };
      }
      const lowInBlackNote =
        (best.suit === 'S' || best.suit === 'C') && ['2', '3', '4', 'A'].includes(best.rank)
          ? ' ("Low in black": lower numbers beat higher ones!)'
          : '';
      return {
        badge: 'PLAY ADVICE',
        headline: `Win cheaply with ${bestLbl}`,
        reason: `${bestLbl} beats ${leadLbl} while saving stronger cards for later tricks.${lowInBlackNote}`,
        recommendedCardIds: [best.id],
        recommendedAction: null,
      };
    }

    return {
      badge: 'PLAY ADVICE',
      headline: `Throw off ${bestLbl}`,
      reason: `You can't beat ${leadLbl} efficiently here — discard your weakest legal card (${bestLbl}) and save your winners for the next trick.`,
      recommendedCardIds: [best.id],
      recommendedAction: null,
    };
  }

  return null;
}
