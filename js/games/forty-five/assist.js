import {
  SUIT_META,
  isTrump,
  isAceOfHearts,
  getTrumpPower,
  getPlainPower,
  getLegalBids,
  getLegalPlays,
  determineTrickWinner,
  getPartnerSeat,
  cardLabel,
} from './rules.js';
import {
  evaluateBestTrumpSuit,
  chooseAiBid,
  chooseAiTrumpSuit,
  chooseAiDiscards,
  chooseAiCard,
} from './ai.js';

/**
 * Generates beginner-friendly Assisted Play recommendations for Auction Forty-Five (120s).
 */
export function getFortyFiveAdvice({
  phase,
  hand,
  trick = [],
  trumpSuit,
  highBid = 0,
  isForcedDealer = false,
  mySeat = 0,
  playerCount = 2,
  isBidder = false,
  allowReneging = true,
  isMyTurn = false,
}) {
  if (!isMyTurn || !hand || hand.length === 0) {
    return null;
  }

  // 1. BIDDING PHASE
  if (phase === 'bidding') {
    const bestSuitInfo = evaluateBestTrumpSuit(hand);
    const suitMeta = SUIT_META[bestSuitInfo.suit];
    const aiBid = chooseAiBid(hand, highBid, { isForcedDealer });
    const { bids } = getLegalBids(highBid, { isForcedDealer });

    const topSummary =
      bestSuitInfo.topTrumps.length > 0
        ? `including ${bestSuitInfo.topTrumps.join(', ')}`
        : `${bestSuitInfo.trumpCount} card${bestSuitInfo.trumpCount === 1 ? '' : 's'}`;

    if (isForcedDealer) {
      return {
        badge: 'BID ADVICE',
        headline: 'Bid 15 (Dealer Forced)',
        reason: `Everyone else passed, so the dealer must bid 15. Your best trump suit looks like ${suitMeta.name} ${suitMeta.symbol} (${topSummary}), and you'll also get the 3-card kitty!`,
        recommendedCardIds: [],
        recommendedAction: 'bid-15',
      };
    }

    if (aiBid > 0) {
      return {
        badge: 'BID ADVICE',
        headline: `Recommend: Bid ${aiBid}`,
        reason: `You have a strong ${suitMeta.name} ${suitMeta.symbol} hand (${topSummary}) plus you'll draw the 3-card kitty and fresh replacements! Remember: 5 pts/trick + 5 pts for High Trump (30 max).`,
        recommendedCardIds: [],
        recommendedAction: `bid-${aiBid}`,
      };
    }

    return {
      badge: 'BID ADVICE',
      headline: 'Recommend: Pass',
      reason:
        bids.length === 0
          ? 'Bidding is already at the max (30).'
          : `Your best suit (${suitMeta.name} ${suitMeta.symbol}, ${topSummary}) is a bit light to risk losing -${bids[0]} points if set. Let someone else take the risk!`,
      recommendedCardIds: [],
      recommendedAction: 'pass',
    };
  }

  // 2. CHOOSE TRUMP SUIT PHASE
  if (phase === 'choose-trump') {
    const suit = chooseAiTrumpSuit(hand);
    const info = evaluateBestTrumpSuit(hand);
    const meta = SUIT_META[suit];
    const topStr =
      info.topTrumps.length > 0 ? ` (${info.topTrumps.join(', ')} in hand!)` : '';
    return {
      badge: 'TRUMP ADVICE',
      headline: `Choose ${meta.name} ${meta.symbol}`,
      reason: `${meta.name} gives you your strongest trump base (${info.trumpCount} trump${info.trumpCount === 1 ? '' : 's'}${topStr}). After choosing, you'll receive the 3-card kitty!`,
      recommendedCardIds: [],
      recommendedAction: `suit-${suit}`,
    };
  }

  // 3. DISCARD & REDRAW PHASE
  if (phase === 'discarding' && trumpSuit) {
    const discards = chooseAiDiscards(hand, trumpSuit);
    const trumpMeta = SUIT_META[trumpSuit];
    if (discards.length === 0) {
      return {
        badge: 'DISCARD ADVICE',
        headline: 'Keep All 5 Cards!',
        reason: `You already hold 5 ${trumpMeta.name} trumps — keep them all and confirm!`,
        recommendedCardIds: [],
        recommendedAction: 'confirm-discard',
      };
    }

    const labels = discards.map(cardLabel).join(', ');
    return {
      badge: 'DISCARD ADVICE',
      headline: `Discard ${discards.length} Card${discards.length === 1 ? '' : 's'}`,
      reason: `Toss ${labels} to draw ${isBidder ? Math.max(0, 5 - (hand.length - discards.length)) : discards.length} fresh card${discards.length === 1 ? '' : 's'} — always keep your ${trumpMeta.name} trumps (5, J, A♥ are top 3!) and dig for more trumps.`,
      recommendedCardIds: discards.map((c) => c.id),
      recommendedAction: 'confirm-discard',
    };
  }

  // 4. TRICK PLAY PHASE
  if (phase === 'playing' && trumpSuit) {
    const trumpMeta = SUIT_META[trumpSuit];
    const leadCard = trick.length > 0 ? trick[0].card : null;
    const legal = getLegalPlays(hand, leadCard, trumpSuit, { allowReneging });
    const best = chooseAiCard(hand, trick, trumpSuit, {
      seatIndex: mySeat,
      playerCount,
      allowReneging,
    });
    if (!best) return null;

    const bestLbl = cardLabel(best);
    const bestIsTrump = isTrump(best, trumpSuit);
    const bestTrumpPower = getTrumpPower(best, trumpSuit);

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
          reason: `The 5 of ${trumpMeta.name} is the #1 card in the deck — guarantees 5 pts for this trick PLUS the +5 High Trump bonus!`,
          recommendedCardIds: [best.id],
          recommendedAction: null,
        };
      }
      if (bestIsTrump && bestTrumpPower === 13) {
        return {
          badge: 'PLAY ADVICE',
          headline: `Lead ${bestLbl} (2nd-Best Trump)`,
          reason: `Jack of ${trumpMeta.name} beats everything except the 5 of ${trumpMeta.name}. Strong lead to pull opponents' trumps!`,
          recommendedCardIds: [best.id],
          recommendedAction: null,
        };
      }
      if (isAceOfHearts(best)) {
        return {
          badge: 'PLAY ADVICE',
          headline: 'Lead A♥ (3rd-Best Trump)',
          reason: `Ace of Hearts is ALWAYS the 3rd-best trump (behind only 5 & J of ${trumpMeta.name})!`,
          recommendedCardIds: [best.id],
          recommendedAction: null,
        };
      }
      if (!bestIsTrump && getPlainPower(best) >= 12) {
        return {
          badge: 'PLAY ADVICE',
          headline: `Lead ${bestLbl} (High Plain Card)`,
          reason: `Kings and Queens are the highest cards in plain suits — force opponents to burn a trump or give you 5 pts.`,
          recommendedCardIds: [best.id],
          recommendedAction: null,
        };
      }
      return {
        badge: 'PLAY ADVICE',
        headline: `Lead ${bestLbl}`,
        reason: bestIsTrump
          ? `Lead a lower ${trumpMeta.name} trump to flush out opponents' trumps while protecting your top cards.`
          : `Probe with ${bestLbl} and save your trumps for later tricks.${(best.suit === 'S' || best.suit === 'C') && ['10', '9', '8'].includes(best.rank) ? ' ("Low in black": 10 is the lowest black card!)' : ''}`,
        recommendedCardIds: [best.id],
        recommendedAction: null,
      };
    }

    // Following a lead
    const leadLbl = cardLabel(leadCard);
    const partnerSeat = getPartnerSeat(mySeat, playerCount);
    const currentWinner = determineTrickWinner(trick, trumpSuit);
    const wouldWin =
      determineTrickWinner([...trick, { playerIndex: mySeat, card: best }], trumpSuit) === mySeat;

    if (partnerSeat !== null && currentWinner === partnerSeat && !wouldWin) {
      return {
        badge: 'TEAM PLAY',
        headline: `Support Partner — Play ${bestLbl}`,
        reason: `Your partner across the table is already winning this trick! Throw off ${bestLbl} so you don't waste a winner.`,
        recommendedCardIds: [best.id],
        recommendedAction: null,
      };
    }

    const leadIsTrump = isTrump(leadCard, trumpSuit);
    const hasTop3 = hand.some(
      (c) => getTrumpPower(c, trumpSuit) >= 12 && getTrumpPower(c, trumpSuit) > getTrumpPower(leadCard, trumpSuit)
    );
    if (leadIsTrump && hasTop3 && !bestIsTrump) {
      return {
        badge: 'RENEGE RULE',
        headline: `Play ${bestLbl} (Save Your Top Trump!)`,
        reason: `5, J, and A♥ are NEVER forced out by a lower trump lead — duck with ${bestLbl} and save your monster trump!`,
        recommendedCardIds: [best.id],
        recommendedAction: null,
      };
    }

    if (wouldWin) {
      return {
        badge: 'PLAY ADVICE',
        headline: bestIsTrump && !leadIsTrump ? `Trump in with ${bestLbl}` : `Win with ${bestLbl}`,
        reason: `${bestLbl} takes the lead for 5 points${bestTrumpPower >= 12 ? ' (and puts you in line for the +5 High Trump bonus!)' : '.'}`,
        recommendedCardIds: [best.id],
        recommendedAction: null,
      };
    }

    return {
      badge: 'PLAY ADVICE',
      headline: `Throw off ${bestLbl}`,
      reason: `Can't beat ${leadLbl} efficiently — discard your weakest legal card (${bestLbl}) and save your winners.`,
      recommendedCardIds: [best.id],
      recommendedAction: null,
    };
  }

  return null;
}
