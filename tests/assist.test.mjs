import test from 'node:test';
import assert from 'node:assert/strict';
import { getFortyFiveAdvice } from '../js/games/forty-five/assist.js';
import { getSheepsheadAdvice } from '../js/games/sheepshead/assist.js';
import { analyzeBoardThreats, estimateEquity, getHoldemAdvice } from '../js/games/holdem/assist.js';

const c = (rank, suit) => ({ id: `${rank}${suit}`, rank, suit });

test('Forty-Five advisor recommends robbing high trump and explains reneging', () => {
  const robAdvice = getFortyFiveAdvice({
    phase: 'robbing',
    hand: [c('A', 'S'), c('10', 'C'), c('7', 'H'), c('8', 'D'), c('9', 'C')],
    trumpSuit: 'S',
    turnedCard: c('5', 'S'),
    robInfo: { playerIndex: 0, reason: 'holds-ace' },
    isMyTurn: true,
  });
  assert.equal(robAdvice.recommendedAction, 'rob');
  assert.equal(robAdvice.recommendedCardIds[0], '10C');

  const renegeAdvice = getFortyFiveAdvice({
    phase: 'playing',
    hand: [c('5', 'S'), c('10', 'C')],
    leadCard: c('2', 'S'),
    trumpSuit: 'S',
    isMyTurn: true,
  });
  assert.ok(renegeAdvice.recommendedCardIds.length === 1);
});

test('Sheepshead advisor recommends picking strong hand, burying high points, and schmearing', () => {
  const pickAdvice = getSheepsheadAdvice({
    phase: 'picking',
    hand: [c('Q', 'C'), c('Q', 'S'), c('J', 'H'), c('A', 'D'), c('A', 'H'), c('9', 'C')],
    trick: [],
    mySeat: 0,
    pickTurnOffset: 0,
    playerCount: 5,
    partnerMode: 'called-ace',
    noPickerMode: 'leaster',
    spitz: false,
    isMyTurn: true,
  });
  assert.equal(pickAdvice.recommendedAction, 'pick');

  const buryAdvice = getSheepsheadAdvice({
    phase: 'burying',
    hand: [c('Q', 'C'), c('Q', 'S'), c('J', 'H'), c('A', 'D'), c('10', 'H'), c('K', 'S'), c('7', 'C'), c('8', 'C')],
    trick: [],
    mySeat: 0,
    playerCount: 5,
    partnerMode: 'called-ace',
    spitz: false,
    isMyTurn: true,
  });
  assert.equal(buryAdvice.recommendedCardIds.length, 2);
});

test('Holdem threat analyzer finds exact hands that beat you and detects the Nuts quickly', () => {
  // Royal Flush -> zero hands beat you (the Nuts!)
  const t0 = Date.now();
  const nuts = analyzeBoardThreats(
    [c('A', 'S'), c('K', 'S')],
    [c('Q', 'S'), c('J', 'S'), c('10', 'S'), c('2', 'H'), c('7', 'D')]
  );
  const elapsed = Date.now() - t0;
  assert.equal(nuts.beatingCombos, 0);
  assert.equal(nuts.threats.length, 0);
  assert.ok(elapsed < 150, `Expected fast threat analysis, got ${elapsed}ms`);

  // Pair of Kings on a 3-heart flush board -> Flush, Set, Two Pair, Better King beat you
  const threats = analyzeBoardThreats(
    [c('K', 'S'), c('Q', 'D')],
    [c('K', 'H'), c('9', 'H'), c('4', 'C'), c('2', 'H')]
  );
  assert.ok(threats.beatingCombos > 0);
  const labels = threats.threats.map((t) => t.label);
  assert.ok(labels.includes('Flush'), 'Should detect Flush threat on 3-heart board');
  assert.ok(labels.includes('Three of a Kind'), 'Should detect Set threat');
  assert.ok(labels.includes('Two Pair'), 'Should detect Two Pair threat');
  assert.ok(!labels.includes('Full House'), 'Full House impossible on unpaired board');
});

test('Holdem Monte Carlo equity ranks Pocket Aces way ahead of 7-2 offsuit', () => {
  const aa = estimateEquity([c('A', 'S'), c('A', 'H')], [], 1, 300);
  const trash = estimateEquity([c('7', 'S'), c('2', 'D')], [], 1, 300);
  assert.ok(aa.winPct > 70, `AA equity should be >70%, got ${aa.winPct}%`);
  assert.ok(trash.winPct < 45, `72o equity should be <45%, got ${trash.winPct}%`);

  const advice = getHoldemAdvice({
    holeCards: [c('A', 'S'), c('A', 'H')],
    communityCards: [c('A', 'D'), c('K', 'C'), c('7', 'H')],
    activeOpponents: 2,
    chips: 900,
    pot: 120,
    currentBet: 40,
    playerBet: 0,
    minRaiseIncrement: 40,
    bigBlind: 20,
    isMyTurn: true,
  });
  assert.equal(advice.recommendedAction, 'raise');
  assert.ok(advice.oddsBar.winPct > 80);
});
