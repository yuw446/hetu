// What folds in a board's chat (desk/agents/talk-fold.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { older } from '../../desk/agents/talk-fold.js';

const H = 60 * 60_000,
  NOW = 100 * H,
  asks = (wish, ago, state = 'kept') => ({ said: { wish, at: NOW - ago * H, state } }),
  says = (id, ago, more = {}) => ({ said: { id, at: NOW - ago * H, ...more } }),
  folds = (...all) => [...older(all, NOW)];

test('what’s older than two hours folds, up to the exchange that goes on', () => {
  assert.deepEqual(folds(asks('a', 9), says(1, 9), asks('b', 5), says(2, 5), asks('c', 1), says(3, 1)), [
    'wish a',
    'said 1',
    'wish b',
    'said 2',
  ]);
  assert.deepEqual(folds(asks('a', 1.5), says(1, 1)), [], 'nothing old');
});

test('the last exchange stays, however old it is', () => {
  assert.deepEqual(folds(asks('a', 50), says(1, 50), asks('b', 40), says(2, 40), says(3, 39)), ['wish a', 'said 1']);
  assert.deepEqual(folds(says(1, 50), says(2, 40)), ['said 1'], 'with nothing asked, the last that was said');
  assert.deepEqual(folds(), []);
});

test('what isn’t answered or wasn’t seen stays, with what was asked', () => {
  assert.deepEqual(
    folds(asks('a', 9), says(1, 9), asks('b', 8, 'waiting'), asks('c', 7), says(2, 6, { fresh: true }), asks('d', 1)),
    ['wish a', 'said 1'],
  );
  assert.deepEqual(
    folds(asks('a', 9), asks('b', 8), says(1, 1, { to: 'a' }), asks('c', 1)),
    ['wish b'],
    'an answer that came late keeps its own question',
  );
});

test('lines between the messages fold with them, and never alone', () => {
  const did = { did: { at: NOW - 9 * H } };
  assert.deepEqual(folds(asks('a', 9), says(1, 9), did, asks('b', 1)), ['wish a', 'said 1', `did ${NOW - 9 * H}`]);
  assert.deepEqual(folds(did, asks('b', 1)), []);
});
