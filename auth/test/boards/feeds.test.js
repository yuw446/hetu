// The cards that feed one pinned to the bar (desk/boards/readout-rules.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { feedsOf } from '../../desk/boards/readout-rules.js';

test('the cards whose cords go into a card, each name once, and none for a board or a card that’s gone', () => {
  const layout = {
      panes: [
        { id: 'a', name: 'Bank' },
        { id: 'b', name: 'Bank' },
        { id: 'c', name: 'Cash' },
      ],
      cables: [
        { from: 'a', to: 'sum' },
        { from: 'b', to: 'sum' },
        { from: 'c', to: 'sum' },
        { from: 'gone', to: 'sum' },
        { from: 'c', to: 'other' },
      ],
    },
    name = (p) => p.name;
  assert.deepEqual(feedsOf(layout, 'sum', name), ['Bank', 'Cash']);
  assert.deepEqual(feedsOf(layout, 'a', name), []);
  assert.deepEqual(feedsOf(undefined, 'sum', name), []);
});
