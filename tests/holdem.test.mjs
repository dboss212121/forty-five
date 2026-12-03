import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createHoldemDeck,
  evaluateHand,
  compareEvaluations,
  calculateSidePots,
  resolveShowdown,
  getBlindSeats,
  getLegalPokerActions,
} from '../js/games/holdem/rules.js';

const c = (rank, suit) => ({ id: `${rank}${suit}`, rank, suit });

test('Holdem deck has 52 unique cards', () => {
  const deck = createHoldemDeck();
  assert.equal(deck.length, 52);
  assert.equal(new Set(deck.map((x) => x.id)).size, 52);
});

test('Hand evaluator ranks Royal Flush > Straight Flush > Quads > Full House > Flush > Straight > Wheel > Trips > Two Pair > Pair > High', () => {
  const royal = evaluateHand([c('A', 'S'), c('K', 'S'), c('Q', 'S'), c('J', 'S'), c('10', 'S'), c('2', 'H'), c('3', 'D')]);
  const sf = evaluateHand([c('9', 'H'), c('8', 'H'), c('7', 'H'), c('6', 'H'), c('5', 'H'), c('A', 'C'), c('K', 'D')]);
  const quads = evaluateHand([c('K', 'S'), c('K', 'H'), c('K', 'D'), c('K', 'C'), c('A', 'S'), c('2', 'C'), c('3', 'D')]);
  const fullHouse = evaluateHand([c('Q', 'S'), c('Q', 'H'), c('Q', 'D'), c('J', 'C'), c('J', 'S'), c('A', 'D'), c('2', 'C')]);
  const flush = evaluateHand([c('A', 'D'), c('10', 'D'), c('7', 'D'), c('4', 'D'), c('2', 'D'), c('K', 'S'), c('Q', 'C')]);
  const straight = evaluateHand([c('10', 'S'), c('9', 'H'), c('8', 'D'), c('7', 'C'), c('6', 'S'), c('2', 'H'), c('A', 'C')]);
  const wheel = evaluateHand([c('A', 'S'), c('2', 'H'), c('3', 'D'), c('4', 'C'), c('5', 'S'), c('K', 'H'), c('9', 'C')]);
  const trips = evaluateHand([c('8', 'S'), c('8', 'H'), c('8', 'D'), c('A', 'C'), c('K', 'S'), c('2', 'H'), c('3', 'C')]);
  const twoPair = evaluateHand([c('A', 'S'), c('A', 'H'), c('9', 'D'), c('9', 'C'), c('K', 'S'), c('2', 'H'), c('3', 'C')]);
  const pair = evaluateHand([c('J', 'S'), c('J', 'H'), c('A', 'D'), c('9', 'C'), c('7', 'S'), c('2', 'H'), c('3', 'C')]);
  const high = evaluateHand([c('A', 'S'), c('Q', 'H'), c('9', 'D'), c('6', 'C'), c('4', 'S'), c('2', 'H'), c('3', 'C')]);

  const ladder = [royal, sf, quads, fullHouse, flush, straight, wheel, trips, twoPair, pair, high];
  for (let i = 0; i < ladder.length - 1; i++) {
    assert.ok(
      compareEvaluations(ladder[i], ladder[i + 1]) > 0,
      `${ladder[i].name} should beat ${ladder[i + 1].name}`
    );
  }
  assert.equal(wheel.category, 4);
  assert.equal(wheel.rankVector[1], 5);
});

test('Kicker tie-breaking and exact split pots work accurately', () => {
  const board = [c('A', 'S'), c('K', 'H'), c('7', 'D'), c('4', 'C'), c('2', 'S')];
  const p1 = evaluateHand([c('A', 'H'), c('Q', 'C'), ...board]);
  const p2 = evaluateHand([c('A', 'D'), c('J', 'C'), ...board]);
  const p3 = evaluateHand([c('A', 'C'), c('Q', 'D'), ...board]);

  assert.ok(compareEvaluations(p1, p2) > 0, 'Q kicker beats J kicker');
  assert.equal(compareEvaluations(p1, p3), 0, 'Same pair + kickers split');
});

test('Multi-way All-In Side Pots split chips accurately', () => {
  // Seat 0 all-in for 100 (best hand), Seat 1 all-in for 300 (2nd best), Seat 2 calls 300 (3rd best), Seat 3 folded after 50
  const pots = calculateSidePots([100, 300, 300, 50], [3]);
  // Level 50: 4*50=200 (eligible 0,1,2) merged with Level 100: 3*50=150 (eligible 0,1,2) -> Main pot = 350
  // Level 300: 2*200=400 (eligible 1,2) -> Side pot = 400
  assert.equal(pots.length, 2);
  assert.equal(pots[0].amount, 350);
  assert.deepEqual(pots[0].eligibleSeats, [0, 1, 2]);
  assert.equal(pots[1].amount, 400);
  assert.deepEqual(pots[1].eligibleSeats, [1, 2]);

  const board = [c('2', 'C'), c('7', 'D'), c('9', 'H'), c('J', 'S'), c('3', 'C')];
  const res = resolveShowdown({
    contributions: [100, 300, 300, 50],
    foldedSeats: [3],
    holeCardsBySeat: [
      [c('A', 'S'), c('A', 'H')], // Seat 0: Pocket Aces (wins main pot 350)
      [c('K', 'S'), c('K', 'H')], // Seat 1: Pocket Kings (wins side pot 400)
      [c('Q', 'S'), c('Q', 'H')], // Seat 2: Pocket Queens (wins 0)
      [c('4', 'D'), c('5', 'D')], // Seat 3: folded
    ],
    communityCards: board,
    dealerIndex: 0,
  });

  assert.deepEqual(res.payouts, [350, 400, 0, 0]);
});

test('Heads-up vs multi-way blind assignment follows official Holdem order', () => {
  const hu = getBlindSeats([0, 1], 0);
  assert.equal(hu.sbSeat, 0);
  assert.equal(hu.bbSeat, 1);
  assert.equal(hu.preflopFirstSeat, 0);
  assert.equal(hu.postflopFirstSeat, 1);

  const ring = getBlindSeats([0, 1, 2, 3], 1);
  assert.equal(ring.sbSeat, 2);
  assert.equal(ring.bbSeat, 3);
  assert.equal(ring.preflopFirstSeat, 0);
  assert.equal(ring.postflopFirstSeat, 2);
});

test('Legal poker actions calculate min-raise and all-in call correctly', () => {
  const legal = getLegalPokerActions({
    chips: 200,
    currentBet: 40,
    playerBet: 20,
    minRaiseIncrement: 20,
    bigBlind: 20,
  });
  assert.equal(legal.canFold, true);
  assert.equal(legal.canCheck, false);
  assert.equal(legal.callAmount, 20);
  assert.equal(legal.minRaiseTo, 60);
  assert.equal(legal.maxRaiseTo, 220);
});
