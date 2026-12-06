import test from 'node:test';
import assert from 'node:assert/strict';
import {
  TARGET_SCORE,
  createDeck,
  isTrump,
  getTrumpPower,
  getPlainPower,
  getLegalBids,
  getDiscardLimits,
  getLegalPlays,
  determineTrickWinner,
  findHighTrumpAward,
  scoreAuctionHand,
  getTeamIndex,
  getPartnerSeat,
} from '../js/rules.js';

const c = (rank, suit) => ({ id: `${rank}${suit}`, rank, suit });

test('deck has 52 unique cards and target score is 120', () => {
  const deck = createDeck();
  assert.equal(deck.length, 52);
  assert.equal(new Set(deck.map((x) => x.id)).size, 52);
  assert.equal(TARGET_SCORE, 120);
});

test('trump count is 13 in Hearts, 14 in Spades/Clubs/Diamonds', () => {
  const deck = createDeck();
  assert.equal(deck.filter((x) => isTrump(x, 'H')).length, 13);
  assert.equal(deck.filter((x) => isTrump(x, 'S')).length, 14);
  assert.equal(deck.filter((x) => isTrump(x, 'C')).length, 14);
  assert.equal(deck.filter((x) => isTrump(x, 'D')).length, 14);
});

test('black trump rank order (Spades): 5, J, A♥, A♠, K, Q, 2, 3, 4, 6, 7, 8, 9, 10', () => {
  const expected = [
    c('5', 'S'), c('J', 'S'), c('A', 'H'), c('A', 'S'), c('K', 'S'), c('Q', 'S'),
    c('2', 'S'), c('3', 'S'), c('4', 'S'), c('6', 'S'), c('7', 'S'), c('8', 'S'), c('9', 'S'), c('10', 'S'),
  ];
  for (let i = 0; i < expected.length - 1; i++) {
    assert.ok(
      getTrumpPower(expected[i], 'S') > getTrumpPower(expected[i + 1], 'S'),
      `${expected[i].id} should beat ${expected[i + 1].id}`
    );
  }
});

test('red trump rank order (Diamonds): 5, J, A♥, A♦, K, Q, 10, 9, 8, 7, 6, 4, 3, 2', () => {
  const expected = [
    c('5', 'D'), c('J', 'D'), c('A', 'H'), c('A', 'D'), c('K', 'D'), c('Q', 'D'),
    c('10', 'D'), c('9', 'D'), c('8', 'D'), c('7', 'D'), c('6', 'D'), c('4', 'D'), c('3', 'D'), c('2', 'D'),
  ];
  for (let i = 0; i < expected.length - 1; i++) {
    assert.ok(
      getTrumpPower(expected[i], 'D') > getTrumpPower(expected[i + 1], 'D'),
      `${expected[i].id} should beat ${expected[i + 1].id}`
    );
  }
});

test('plain suit ranking: low in black, high in red', () => {
  assert.ok(getPlainPower(c('K', 'C')) > getPlainPower(c('Q', 'C')));
  assert.ok(getPlainPower(c('A', 'C')) > getPlainPower(c('2', 'C')));
  assert.ok(getPlainPower(c('2', 'C')) > getPlainPower(c('10', 'C')));

  assert.ok(getPlainPower(c('K', 'D')) > getPlainPower(c('10', 'D')));
  assert.ok(getPlainPower(c('10', 'D')) > getPlainPower(c('2', 'D')));
  assert.ok(getPlainPower(c('2', 'D')) > getPlainPower(c('A', 'D')));
});

test('reneging rule: 5, J, A♥ are exempt when lower trump is led (and enforced when toggled off)', () => {
  const hand = [c('5', 'S'), c('A', 'H'), c('K', 'C')];
  const legalWithRenege = getLegalPlays(hand, c('Q', 'S'), 'S', { allowReneging: true });
  assert.equal(legalWithRenege.length, 3);

  const legalNoRenege = getLegalPlays(hand, c('Q', 'S'), 'S', { allowReneging: false });
  assert.deepEqual(legalNoRenege.map((x) => x.id).sort(), ['5S', 'AH']);

  const forcedLegal = getLegalPlays(hand, c('J', 'S'), 'S', { allowReneging: true });
  assert.deepEqual(forcedLegal.map((x) => x.id).sort(), ['5S', 'AH']);
});

test('bidding rules: 15-30 in steps of 5 and forced dealer 15 when everyone passes', () => {
  const open = getLegalBids(0, { isForcedDealer: false });
  assert.deepEqual(open.bids, [15, 20, 25, 30]);
  assert.equal(open.canPass, true);

  const after20 = getLegalBids(20, { isForcedDealer: false });
  assert.deepEqual(after20.bids, [25, 30]);
  assert.equal(after20.canPass, true);

  const forced = getLegalBids(0, { isForcedDealer: true });
  assert.deepEqual(forced.bids, [15, 20, 25, 30]);
  assert.equal(forced.canPass, false);
});

test('discard limits: non-bidders discard 0-4 (5 cards), bidder discards 3-7 (8 cards)', () => {
  assert.deepEqual(getDiscardLimits(5), { minDiscard: 0, maxDiscard: 4 });
  assert.deepEqual(getDiscardLimits(8), { minDiscard: 3, maxDiscard: 7 });
});

test('4-player partnerships pair seats across from each other (0&2 vs 1&3) and combine tricks toward bid', () => {
  assert.equal(getPartnerSeat(0, 4), 2);
  assert.equal(getPartnerSeat(1, 4), 3);
  assert.equal(getTeamIndex(0, 4), getTeamIndex(2, 4));
  assert.equal(getTeamIndex(1, 4), getTeamIndex(3, 4));

  // Seat 0 bids 20. Seat 0 takes 1 trick, Seat 2 (partner) takes 2 tricks, Seat 2 won High Trump (+5) -> Team 0 gets 15 + 5 = 20 (makes bid!)
  const made = scoreAuctionHand({
    playerCount: 4,
    tricksWonBySeat: [1, 1, 2, 1],
    highTrumpSeat: 2,
    bidderSeat: 0,
    bidAmount: 20,
  });
  assert.equal(made.bidderMade, true);
  assert.deepEqual(made.teamDeltas, [20, 10]);

  // Seat 1 bids 25. Team 1 (Seats 1 & 3) only gets 3 tricks (15 pts) + no High Trump -> Set! Loses -25!
  const setRes = scoreAuctionHand({
    playerCount: 4,
    tricksWonBySeat: [1, 2, 1, 1],
    highTrumpSeat: 0,
    bidderSeat: 1,
    bidAmount: 25,
  });
  assert.equal(setRes.bidderMade, false);
  assert.deepEqual(setRes.teamDeltas, [15, -25]);
});

test('High Trump award identifies highest trump card played across the 5 tricks (+5 pts)', () => {
  const high = findHighTrumpAward(
    [
      { trick: [{ playerIndex: 0, card: c('Q', 'S') }, { playerIndex: 1, card: c('A', 'H') }] },
      { trick: [{ playerIndex: 1, card: c('K', 'C') }, { playerIndex: 0, card: c('J', 'S') }] },
    ],
    'S'
  );
  assert.equal(high.seatIndex, 0);
  assert.equal(high.card.id, 'JS');
});

test('trick winner respects A♥ as 3rd-best trump', () => {
  assert.equal(
    determineTrickWinner(
      [
        { playerIndex: 0, card: c('A', 'C') },
        { playerIndex: 1, card: c('A', 'H') },
      ],
      'C'
    ),
    1
  );
});
