import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createSheepsheadDeck,
  isTrump,
  getTrumpPower,
  getCardPoints,
  sumCardPoints,
  getCallablePartners,
  getLegalPlays,
  determineTrickWinner,
  scoreSheepsheadHand,
} from '../js/games/sheepshead/rules.js';

const c = (rank, suit) => ({ id: `${rank}${suit}`, rank, suit });

test('Sheepshead deck has 32 cards worth 120 total points and 14 trumps', () => {
  const deck = createSheepsheadDeck();
  assert.equal(deck.length, 32);
  assert.equal(sumCardPoints(deck), 120);
  assert.equal(deck.filter(isTrump).length, 14);
});

test('Standard trump hierarchy: Q♣ > Q♠ > Q♥ > Q♦ > J♣ > J♠ > J♥ > J♦ > A♦ > 10♦ > K♦ > 9♦ > 8♦ > 7♦', () => {
  const ordered = [
    c('Q', 'C'), c('Q', 'S'), c('Q', 'H'), c('Q', 'D'),
    c('J', 'C'), c('J', 'S'), c('J', 'H'), c('J', 'D'),
    c('A', 'D'), c('10', 'D'), c('K', 'D'), c('9', 'D'), c('8', 'D'), c('7', 'D'),
  ];
  for (let i = 0; i < ordered.length - 1; i++) {
    assert.ok(
      getTrumpPower(ordered[i]) > getTrumpPower(ordered[i + 1]),
      `${ordered[i].id} should beat ${ordered[i + 1].id}`
    );
  }
});

test('Spitz variant promotes 7♦ directly below Q♣', () => {
  assert.ok(getTrumpPower(c('Q', 'C'), { spitz: true }) > getTrumpPower(c('7', 'D'), { spitz: true }));
  assert.ok(getTrumpPower(c('7', 'D'), { spitz: true }) > getTrumpPower(c('Q', 'S'), { spitz: true }));
});

test('Queens and Jacks are trump, not their printed suit', () => {
  const hand = [c('Q', 'C'), c('J', 'C'), c('9', 'S')];
  // Club fail led: player has NO fail clubs (Q♣ and J♣ are trump), so may play any card
  const legal = getLegalPlays(hand, c('A', 'C'));
  assert.equal(legal.length, 3);
});

test('Called Ace rules: partner must play called Ace when called suit is led and hold it otherwise', () => {
  const partnerHand = [c('A', 'H'), c('7', 'H'), c('9', 'S')];

  // When Hearts (called suit) is led first time, partner MUST play A♥
  const mustPlay = getLegalPlays(partnerHand, c('K', 'H'), {
    calledCardId: 'AH',
    calledSuit: 'H',
    calledSuitLed: false,
    isPartner: true,
  });
  assert.deepEqual(mustPlay.map((x) => x.id), ['AH']);

  // When Spades led and partner had no spades, partner cannot slough A♥ if other cards exist
  const voidHand = [c('A', 'H'), c('7', 'H')];
  const cantSlough = getLegalPlays(voidHand, c('A', 'S'), {
    calledCardId: 'AH',
    calledSuit: 'H',
    calledSuitLed: false,
    isPartner: true,
  });
  assert.deepEqual(cantSlough.map((x) => x.id), ['7H']);
});

test('Picker with all 3 fail Aces may call a missing fail 10 or Go Alone', () => {
  const hand = [c('A', 'C'), c('A', 'S'), c('A', 'H'), c('Q', 'C'), c('J', 'C'), c('9', 'D')];
  const opts = getCallablePartners(hand);
  assert.ok(opts.some((o) => o.cardId === '10C'));
  assert.ok(opts.some((o) => o.type === 'alone'));
});

test('Trick winner handles trump beating fail and 10 beating King in fail', () => {
  assert.equal(
    determineTrickWinner([
      { playerIndex: 0, card: c('K', 'S') },
      { playerIndex: 1, card: c('10', 'S') },
      { playerIndex: 2, card: c('9', 'S') },
    ]),
    1
  );
  assert.equal(
    determineTrickWinner([
      { playerIndex: 0, card: c('A', 'S') },
      { playerIndex: 1, card: c('7', 'D') },
      { playerIndex: 2, card: c('J', 'H') },
    ]),
    2
  );
});

test('5P Sheepshead scoring: 60-60 tie goes to defenders, zero-sum payouts, Schneider & Double on Bump', () => {
  // 60-60 tie -> defenders win! With doubleOnBump=true, unit=2 -> picker -4, partner -2, defenders +2 each
  const tieRes = scoreSheepsheadHand({
    playerCount: 5,
    pickerIndex: 0,
    partnerIndex: 2,
    cardPointsBySeat: [40, 20, 10, 20, 20],
    buryPoints: 10,
    tricksWonBySeat: [2, 1, 1, 1, 1],
    doubleOnBump: true,
  });
  assert.equal(tieRes.pickerWon, false);
  assert.equal(tieRes.pickerPoints, 60);
  assert.deepEqual(tieRes.deltas, [-4, 2, -2, 2, 2]);
  assert.equal(tieRes.deltas.reduce((a, b) => a + b, 0), 0);

  // Picker wins with Schneider (defenders < 31 pts)
  const schneider = scoreSheepsheadHand({
    playerCount: 5,
    pickerIndex: 1,
    partnerIndex: 4,
    cardPointsBySeat: [10, 60, 10, 10, 20],
    buryPoints: 10,
    tricksWonBySeat: [1, 3, 0, 1, 1],
    doubleOnBump: true,
  });
  assert.equal(schneider.pickerWon, true);
  assert.equal(schneider.pickerPoints, 90);
  assert.deepEqual(schneider.deltas, [-2, 4, -2, -2, 2]);
  assert.equal(schneider.deltas.reduce((a, b) => a + b, 0), 0);
});

test('Leaster scoring awards +1 per opponent to lowest-point player with at least 1 trick', () => {
  const res = scoreSheepsheadHand({
    playerCount: 5,
    cardPointsBySeat: [0, 14, 30, 42, 34],
    tricksWonBySeat: [0, 1, 2, 2, 1],
    isLeaster: true,
  });
  // Seat 0 has 0 points but 0 tricks (ineligible); seat 1 has 14 pts and 1 trick -> wins +4
  assert.equal(res.winnerSeat, 1);
  assert.deepEqual(res.deltas, [-1, 4, -1, -1, -1]);
});

test('Card point values match official Sheepshead rules', () => {
  assert.equal(getCardPoints(c('A', 'C')), 11);
  assert.equal(getCardPoints(c('10', 'H')), 10);
  assert.equal(getCardPoints(c('K', 'S')), 4);
  assert.equal(getCardPoints(c('Q', 'C')), 3);
  assert.equal(getCardPoints(c('J', 'D')), 2);
  assert.equal(getCardPoints(c('9', 'D')), 0);
});
