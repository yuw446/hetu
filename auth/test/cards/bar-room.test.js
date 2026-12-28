// Which buttons on a card's bar fold behind "…" (desk/cards/bar-room.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { foldsOf, ORDER } from '../../desk/cards/bar-room.js';

const bar = (...acts) => acts.map((act) => ({ act, w: 28 }));
const ALL = bar('howto', 'talk', 'code', 'dev', 'fold', 'focus', 'close');

test('buttons fold only when they don’t fit, the least used first, and never one alone', () => {
  assert.deepEqual(foldsOf(ALL, 196, 28), []);
  assert.deepEqual(foldsOf(ALL, 195, 28), ['howto', 'dev']);
  assert.deepEqual(foldsOf(ALL, 150, 28), ['howto', 'dev', 'code']);
  assert.deepEqual(foldsOf(ALL, 0, 28), ['howto', 'dev', 'code', 'focus', 'fold', 'talk']);
  assert.deepEqual(foldsOf(bar('fold', 'close'), 40, 28), [], 'one alone would win nothing');
});

test('what folds with less room is always what folded before, and more', () => {
  let was = [];
  for (let room = 220; room >= 0; room--) {
    const now = foldsOf(ALL, room, 28);
    assert.deepEqual(now.slice(0, was.length), was);
    was = now;
  }
});

test('closing it, a lock, and what’s marked to stay don’t fold', () => {
  const some = [...bar('howto', 'lock', 'close', 'focus'), { act: 'talk', w: 28, stays: true }];
  assert.deepEqual(foldsOf(some, 0, 28), ['howto', 'focus']);
  for (const act of ['close', 'lock', 'thaw', 'turn', 'halt', 'keeps', 'open']) assert.ok(!ORDER.includes(act));
});
