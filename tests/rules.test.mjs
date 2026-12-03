import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createDeck,
  isTrump,
  getTrumpPower,
  getPlainPower,
  getLegalPlays,
  determineTrickWinner,
  scoreHand,
  checkRobEligibility,
} from '../js/rules.js';

const c = (rank, suit) => ({ id: `${rank}${suit}`, rank, suit });

test('deck has 52 unique cards', () => {
  const deck = createDeck();
  assert.equal(deck.length, 52);
  assert.equal(new Set(deck.map((x) => x.id)).size, 52);
});

test('trump count is 13 in Hearts, 14 in Spades/Clubs/Diamonds', () => {
  const deck = createDeck();
  assert.equal(deck.filter((x) => isTrump(x, 'H')).length, 13);
  assert.equal(deck.filter((x) => isTrump(x, 'S')).length, 14);
  assert.equal(deck.filter((x) => isTrump(x, 'C')).length, 14);
  assert.equal(deck.filter((x) => isTrump(x, 'D')).length, 14);
});

test('black trump rank order (Spades): 5, J, A♥, A♠, K, Q, 2, 3, 4, 6, 7, 8, 9, 10', () => {
  const ordered = [
    c('5', 'S'), c('J', 'S'), c('A', 'H'), c('A', 'S'),
    c('K', 'S'), c('Q', 'S'), c('2', 'S'), c('3', 'S'),
    c('4', 'S'), c('6', 'S'), c('7', 'S'), c('8', 'S'),
    c('9', 'S'), c('10', 'S'),
  ];
  for (let i = 0; i < ordered.length - 1; i++) {
    assert.ok(
      getTrumpPower(ordered[i], 'S') > getTrumpPower(ordered[i + 1], 'S'),
      `${ordered[i].id} should beat ${ordered[i + 1].id} in Spades trump`
    );
  }
});

test('red trump rank order (Diamonds): 5, J, A♥, A♦, K, Q, 10, 9, 8, 7, 6, 4, 3, 2', () => {
  const ordered = [
    c('5', 'D'), c('J', 'D'), c('A', 'H'), c('A', 'D'),
    c('K', 'D'), c('Q', 'D'), c('10', 'D'), c('9', 'D'),
    c('8', 'D'), c('7', 'D'), c('6', 'D'), c('4', 'D'),
    c('3', 'D'), c('2', 'D'),
  ];
  for (let i = 0; i < ordered.length - 1; i++) {
    assert.ok(
      getTrumpPower(ordered[i], 'D') > getTrumpPower(ordered[i + 1], 'D'),
      `${ordered[i].id} should beat ${ordered[i + 1].id} in Diamonds trump`
    );
  }
});

test('plain suit ranking: low in black, high in red', () => {
  assert.ok(getPlainPower(c('2', 'C')) > getPlainPower(c('10', 'C')));
  assert.ok(getPlainPower(c('A', 'C')) > getPlainPower(c('2', 'C')));
  assert.ok(getPlainPower(c('K', 'C')) > getPlainPower(c('A', 'C')));

  assert.ok(getPlainPower(c('10', 'D')) > getPlainPower(c('2', 'D')));
  assert.ok(getPlainPower(c('2', 'D')) > getPlainPower(c('A', 'D')));
  assert.ok(getPlainPower(c('K', 'D')) > getPlainPower(c('10', 'D')));
});

test('reneging rule: 5, J, A♥ are exempt when lower trump is led', () => {
  const hand = [c('5', 'S'), c('A', 'H'), c('9', 'D')];
  // 10♠ is a lower trump; 5♠ and A♥ are both exempt -> all 3 cards legal
  const legal = getLegalPlays(hand, c('10', 'S'), 'S');
  assert.equal(legal.length, 3);

  // J♠ is led: 5♠ is higher (exempt), but A♥ is LOWER than J♠ (forced!) -> must play a trump
  const legalVsJack = getLegalPlays(hand, c('J', 'S'), 'S');
  assert.equal(legalVsJack.length, 2);
  assert.ok(legalVsJack.every((x) => isTrump(x, 'S')));
});

test('following plain suit allows following suit OR playing trump', () => {
  const hand = [c('K', 'D'), c('7', 'D'), c('2', 'S'), c('9', 'C')];
  // Spades is trump, Diamonds is led -> K♦, 7♦, and 2♠ (trump) are legal; 9♣ is not
  const legal = getLegalPlays(hand, c('Q', 'D'), 'S');
  assert.deepEqual(
    legal.map((x) => x.id).sort(),
    ['2S', '7D', 'KD']
  );
});

test('trick winner respects A♥ as 3rd-best trump', () => {
  const winner = determineTrickWinner(
    [
      { playerIndex: 0, card: c('A', 'S') },
      { playerIndex: 1, card: c('A', 'H') },
    ],
    'S'
  );
  assert.equal(winner, 1);
});

test('scoring modes match Bicycle Cards rules', () => {
  assert.deepEqual(scoreHand([3, 2], 'standard'), { winnerIndex: 0, winTricks: 3, points: 5 });
  assert.deepEqual(scoreHand([4, 1], 'standard'), { winnerIndex: 0, winTricks: 4, points: 5 });
  assert.deepEqual(scoreHand([5, 0], 'standard'), { winnerIndex: 0, winTricks: 5, points: 10 });

  assert.deepEqual(scoreHand([3, 2], 'alternative'), { winnerIndex: 0, winTricks: 3, points: 5 });
  assert.deepEqual(scoreHand([4, 1], 'alternative'), { winnerIndex: 0, winTricks: 4, points: 15 });
  assert.deepEqual(scoreHand([0, 5], 'alternative'), { winnerIndex: 1, winTricks: 5, points: 25 });
});

test('rob eligibility detects turned Ace (dealer) and held Ace of trump', () => {
  const hands = [
    [c('K', 'S'), c('2', 'D'), c('3', 'C'), c('4', 'H'), c('6', 'D')],
    [c('A', 'S'), c('7', 'D'), c('8', 'C'), c('9', 'H'), c('10', 'D')],
  ];
  assert.deepEqual(checkRobEligibility(hands, c('Q', 'S'), 0), {
    playerIndex: 1,
    reason: 'holds-ace',
  });
  assert.deepEqual(checkRobEligibility(hands, c('A', 'C'), 0), {
    playerIndex: 0,
    reason: 'turned-ace',
  });
});
