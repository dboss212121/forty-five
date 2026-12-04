import {
  SUIT_META,
  isTrump,
  getTrumpPower,
  getCardPoints,
  sumCardPoints,
  getDealLayout,
  getLegalPlays,
  determineTrickWinner,
  cardLabel,
} from './rules.js';
import {
  chooseAiPick,
  chooseAiBury,
  chooseAiPartnerCall,
  chooseAiCard,
} from './ai.js';

/**
 * Generates beginner-friendly Assisted Play recommendations for Sheepshead.
 */
export function getSheepsheadAdvice({
  phase,
  hand,
  trick,
  mySeat,
  pickerIndex,
  partnerIndex,
  partnerRevealed,
  partnerCardId,
  calledSuit,
  calledSuitLed,
  isLeaster,
  pickTurnOffset,
  playerCount,
  partnerMode,
  noPickerMode,
  spitz,
  isMyTurn,
}) {
  if (!isMyTurn || !hand || hand.length === 0) return null;

  // 1. PICK / PASS PHASE
  if (phase === 'picking') {
    const isLast = pickTurnOffset === playerCount - 1;
    const forced = isLast && noPickerMode === 'forced-pick';
    const trumps = hand.filter(isTrump);
    const queens = trumps.filter((c) => c.rank === 'Q');
    const jacks = trumps.filter((c) => c.rank === 'J');
    const failAces = hand.filter((c) => !isTrump(c) && c.rank === 'A');

    if (forced) {
      return {
        badge: 'PICK ADVICE',
        headline: 'Pick Blind (Forced as Dealer)',
        reason: `Everyone passed, so under Forced Pick rules the dealer must take the blind. You currently hold ${trumps.length} trump${trumps.length === 1 ? '' : 's'}.`,
        recommendedCardIds: [],
        recommendedAction: 'pick',
      };
    }

    const shouldPick = chooseAiPick(hand, {
      seatOffsetFromLeft: pickTurnOffset,
      playerCount,
      spitz,
    });

    const summary = `${trumps.length} trump${trumps.length === 1 ? '' : 's'} (${queens.length}Q, ${jacks.length}J)${failAces.length ? ` + ${failAces.length} fail Ace` : ''}`;

    if (shouldPick) {
      return {
        badge: 'PICK ADVICE',
        headline: 'Recommend: Pick Up the Blind',
        reason: `Strong picking hand with ${summary}! Taking the blind lets you bury high points and chase 61+ of 120 points.`,
        recommendedCardIds: [],
        recommendedAction: 'pick',
      };
    }

    return {
      badge: 'PICK ADVICE',
      headline: 'Recommend: Pass',
      reason: `Only ${summary} — a bit light to pick (you need 61+ points to win). Wait for a stronger trump hand.`,
      recommendedCardIds: [],
      recommendedAction: 'pass',
    };
  }

  // 2. BURY PHASE
  if (phase === 'burying') {
    const { blindSize } = getDealLayout(playerCount);
    const buried = chooseAiBury(hand, {
      buryCount: blindSize,
      partnerMode,
      playerCount,
      spitz,
    });
    const buryPts = sumCardPoints(buried);
    const labels = buried.map(cardLabel).join(' & ');

    return {
      badge: 'BURY ADVICE',
      headline: `Bury ${labels} (+${buryPts} pts)`,
      reason: `Buried cards count toward your team's 61-point goal! Stash high-point fail cards (10s/Ks/Aces) and create a short suit so you can trump in — while keeping Queens, Jacks, and a hold card for your Called Ace.`,
      recommendedCardIds: buried.map((c) => c.id),
      recommendedAction: 'bury',
    };
  }

  // 3. CALL PARTNER PHASE
  if (phase === 'calling') {
    const opt = chooseAiPartnerCall(hand, { spitz });
    if (!opt) return null;
    if (opt.type === 'alone') {
      return {
        badge: 'PARTNER ADVICE',
        headline: 'Recommend: Go Alone (1 vs 4)',
        reason: `Your trump hand is dominant (or you hold no callable fail suits) — go alone for double stakes!`,
        recommendedCardIds: [],
        recommendedAction: 'alone',
      };
    }
    const sym = SUIT_META[opt.suit].symbol;
    const suitName = SUIT_META[opt.suit].name;
    const countInSuit = hand.filter((c) => !isTrump(c) && c.suit === opt.suit).length;
    return {
      badge: 'PARTNER ADVICE',
      headline: `Call ${opt.rank}${sym} (${suitName})`,
      reason:
        countInSuit === 1
          ? `You hold only 1 ${suitName} — after your partner's ${opt.rank}${sym} wins round 1, you'll be void in ${suitName} and able to trump it!`
          : `Whoever holds ${opt.rank}${sym} becomes your secret partner to help reach 61+ points.`,
      recommendedCardIds: [],
      recommendedAction: opt.cardId,
    };
  }

  // 4. PLAYING TRICK PHASE
  if (phase === 'playing') {
    const context = {
      seatIndex: mySeat,
      pickerIndex,
      partnerIndex,
      partnerRevealed,
      isLeaster,
      calledCardId: partnerCardId,
      calledSuit,
      calledSuitLed,
      isPicker: mySeat === pickerIndex,
      isPartner: mySeat === partnerIndex,
      spitz,
      playerCount,
    };
    const leadCard = trick.length > 0 ? trick[0].card : null;
    const legal = getLegalPlays(hand, leadCard, context);
    const best = chooseAiCard(hand, trick, context);
    if (!best) return null;

    const bestLbl = cardLabel(best);
    const pts = getCardPoints(best);
    const bestIsTrump = isTrump(best);

    if (legal.length === 1) {
      const forcedAce = !calledSuitLed && mySeat === partnerIndex && best.id === partnerCardId;
      return {
        badge: forcedAce ? 'CALLED ACE RULE' : 'PLAY ADVICE',
        headline: `Play ${bestLbl}`,
        reason: forcedAce
          ? `The called suit was led — as the secret partner, rules require you to reveal yourself by playing ${bestLbl} now!`
          : 'Only legal card to follow suit.',
        recommendedCardIds: [best.id],
        recommendedAction: null,
      };
    }

    // Leaster advice
    if (isLeaster) {
      if (!leadCard) {
        return {
          badge: 'LEASTER ADVICE',
          headline: `Lead ${bestLbl} (${pts} pts)`,
          reason: `In a Leaster, lowest points (with ≥1 trick) wins! Lead a low non-point card to avoid getting stuck with Aces and 10s.`,
          recommendedCardIds: [best.id],
          recommendedAction: null,
        };
      }
      const wouldWin =
        determineTrickWinner([...trick, { playerIndex: mySeat, card: best }], { spitz }) === mySeat;
      return {
        badge: 'LEASTER ADVICE',
        headline: wouldWin ? `Take with ${bestLbl}` : `Dump ${bestLbl} (${pts} pts)`,
        reason: wouldWin
          ? `You're forced to take this trick — play ${bestLbl} to minimize the points you absorb.`
          : `You won't win this trick, so safely dump ${bestLbl}${pts > 0 ? ` (${pts} pts)` : ''} onto the trick winner!`,
        recommendedCardIds: [best.id],
        recommendedAction: null,
      };
    }

    // Leading a trick
    if (!leadCard) {
      if (mySeat === pickerIndex && bestIsTrump) {
        return {
          badge: 'PICKER ADVICE',
          headline: `Lead Trump ${bestLbl}`,
          reason: `As Picker, lead strong trump (${bestLbl}) to pull defenders' trumps early so your team controls the hand.`,
          recommendedCardIds: [best.id],
          recommendedAction: null,
        };
      }
      if (!bestIsTrump && best.rank === 'A') {
        return {
          badge: 'PLAY ADVICE',
          headline: `Lead Fail Ace ${bestLbl} (11 pts)`,
          reason: `Fail Aces are highest in their suit (A > 10 > K > 9 > 8 > 7) — lead it early before someone gets void and trumps it!`,
          recommendedCardIds: [best.id],
          recommendedAction: null,
        };
      }
      return {
        badge: 'PLAY ADVICE',
        headline: `Lead ${bestLbl}`,
        reason: bestIsTrump
          ? `Lead ${bestLbl} (remember: all Queens, Jacks, and Diamonds are trump).`
          : `Lead fail ${bestLbl} to test the table while protecting your high trumps.`,
        recommendedCardIds: [best.id],
        recommendedAction: null,
      };
    }

    // Following in a trick
    const currentWinner = determineTrickWinner(trick, { spitz });
    const trickPts = sumCardPoints(trick.map((t) => t.card));
    const amPickerSide = mySeat === pickerIndex || mySeat === partnerIndex;
    const teammateWinning =
      (mySeat === partnerIndex && currentWinner === pickerIndex) ||
      (mySeat === pickerIndex && partnerRevealed && currentWinner === partnerIndex) ||
      (!amPickerSide && currentWinner !== pickerIndex && (!partnerRevealed || currentWinner !== partnerIndex));

    const wouldWin =
      determineTrickWinner([...trick, { playerIndex: mySeat, card: best }], { spitz }) === mySeat;

    if (teammateWinning && !wouldWin && pts >= 10) {
      return {
        badge: 'SCHMEAR!',
        headline: `Schmear ${bestLbl} (+${pts} pts!)`,
        reason: `Your teammate is winning this trick — toss in ${bestLbl} (+${pts} pts) to fatten your team's score!`,
        recommendedCardIds: [best.id],
        recommendedAction: null,
      };
    }

    if (wouldWin) {
      const powerNote =
        bestIsTrump && getTrumpPower(best, { spitz }) >= 11
          ? ' (Queens are the top 4 trumps: Q♣ > Q♠ > Q♥ > Q♦!)'
          : '';
      return {
        badge: 'PLAY ADVICE',
        headline: `Win Trick with ${bestLbl}`,
        reason: `Take this ${trickPts + pts}-point trick using ${bestLbl}${powerNote}.`,
        recommendedCardIds: [best.id],
        recommendedAction: null,
      };
    }

    return {
      badge: 'PLAY ADVICE',
      headline: `Slough ${bestLbl} (${pts} pts)`,
      reason: `Can't win this trick cheaply — throw a low-value card (${bestLbl}) so you don't give away Aces (11) or 10s (10) to the other side!`,
      recommendedCardIds: [best.id],
      recommendedAction: null,
    };
  }

  return null;
}
