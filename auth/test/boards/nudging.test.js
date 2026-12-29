import test from 'node:test';
import assert from 'node:assert/strict';
import { nudged, wentTo } from '../../desk/boards/nudging.js';
import { rowFor } from '../../desk/shared/by-keys.js';

test('what the arrows did is said in steps', () => {
  assert.equal(wentTo('Bass', 3, -1), 'Bass moved 3 right, 1 up');
  assert.equal(wentTo('2 cards', 0, 2), '2 cards moved 2 down');
  assert.equal(wentTo('Bass', 0, 0), 'Bass is back where it was');
});
test('the arrows are for the chosen cards, or the one whose bar has the keys', () => {
  const body = { closest: () => null },
    bar = { closest: (s) => (s === '.pane' ? null : { closest: () => ({ dataset: { id: 'a' } }) }) },
    field = { closest: () => null };
  assert.deepEqual(nudged(body, body, ['b']), ['b']);
  assert.deepEqual(nudged(bar, body, ['b']), ['a']);
  assert.deepEqual(nudged(bar, body, ['a', 'b']), ['a', 'b']);
  assert.deepEqual(nudged(field, body, ['b']), []);
});
test('the keys in a menu go round', () => {
  assert.equal(rowFor('ArrowDown', -1, 3), 0);
  assert.equal(rowFor('ArrowDown', 2, 3), 0);
  assert.equal(rowFor('ArrowUp', 0, 3), 2);
  assert.equal(rowFor('ArrowUp', -1, 3), 2);
  assert.equal(rowFor('End', 0, 3), 2);
  assert.equal(rowFor('a', 0, 3), -1);
  assert.equal(rowFor('Home', 0, 0), -1);
});
