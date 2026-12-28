// Shift and ⌘ held by a finger (desk/boards/holdkeys.js): when a key stays on, and where the pad is.
import test from 'node:test';
import assert from 'node:assert/strict';
import { keysWork, staysOn, topFor } from '../../desk/boards/holdkeys.js';

test('a short tap keeps a key on, and the next one lets go', () => {
  assert.equal(staysOn({ was: false, used: false, ms: 120 }), true);
  assert.equal(staysOn({ was: true, used: false, ms: 120 }), false);
});
test('a key that was held, or used while it was down, lets go with the finger', () => {
  assert.equal(staysOn({ was: false, used: false, ms: 900 }), false);
  assert.equal(staysOn({ was: false, used: true, ms: 200 }), false);
});
test('the pad stays between the bars, in a low window too', () => {
  assert.equal(topFor(0, 100, 400), 100);
  assert.equal(topFor(1, 100, 400), 500);
  assert.equal(topFor(7, 100, 400), 500);
  assert.equal(topFor(0.5, 100, -80), 100);
});
test('while the page starts there is no board yet, and nothing is asked about it', () => {
  const locked = () => {
    throw new Error('asked about a board that isn’t there');
  };
  assert.equal(keysWork({ board: undefined, away: false, locked }), false);
  assert.equal(keysWork({ board: {}, away: true, locked }), false);
  assert.equal(keysWork({ board: {}, away: false, locked: () => false }), true);
  assert.equal(keysWork({ board: {}, away: false, locked: () => true }), false, 'play mode');
});
