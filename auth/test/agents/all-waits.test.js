// The window of all that waits (desk/agents/all-waits-window.js): where its rows stand.
import test from 'node:test';
import assert from 'node:assert/strict';
import { inPlace } from '../../desk/agents/all-waits-window.js';

const row = (key, group = 'Changes') => ({ key, group });
const keys = (rows) => rows.map((r) => r.key).join(' ');

test('rows stay where they were, and new ones come last under their heading', () => {
  const was = [row('a'), row('b'), row('cards'), row('ask', 'Questions')];
  assert.equal(keys(inPlace(was, [row('b'), row('a'), row('cards'), row('ask', 'Questions')])), 'a b cards ask');
  assert.equal(
    keys(inPlace(was, [row('new'), row('b'), row('cards'), row('more', 'Questions'), row('ask', 'Questions')])),
    'b cards new ask more',
  );
  assert.equal(keys(inPlace([], was)), 'a b cards ask');
});

test('a row that stays has what is new of it', () => {
  const [one] = inPlace([{ ...row('a'), line: '3 changes' }], [{ ...row('a'), line: '4 changes' }]);
  assert.equal(one.line, '4 changes');
});
