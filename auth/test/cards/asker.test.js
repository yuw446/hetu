// Who a question at a computer comes from (src/cards/asker.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeAskers } from '../../src/cards/asker.js';

const boards = {
  'a@x': [
    {
      name: 'Desk',
      layout: {
        panes: [
          { id: 'b-1', app: 'browser', title: 'Research' },
          { id: 'f-1', app: 'pieces', piece: 'n1' },
          { id: 'l-1', app: 'lights' },
        ],
      },
    },
  ],
};
const askers = makeAskers({ list: (e) => boards[e] || [], agentOf: (e, conn) => (conn === 'c1' ? 'Claude' : '') });

test('a card is named by its own title, or by what it is', () => {
  assert.deepEqual(askers.browser('a@x', 'b-1'), { card: 'b-1', name: 'Research' });
  assert.deepEqual(askers.file('a@x', 'n1', 'lamp.blend'), { card: 'f-1', name: 'lamp.blend' });
  assert.deepEqual(askers.cardOf('lights', 'Lights')('a@x', 'l-1'), { name: 'Lights', board: 'Desk' });
});

test('what isn’t on a board of theirs has no name and no card', () => {
  assert.equal(askers.browser('b@x', 'b-1'), null);
  assert.equal(askers.file('a@x', 'n2', 'lamp.blend'), null);
  assert.equal(askers.cardOf('lights', 'Lights')('a@x', 'b-1'), null);
});

test('an AI has a name and no card', () => {
  assert.deepEqual(askers.agent('a@x', 'c1'), { name: 'Claude' });
  assert.equal(askers.agent('a@x', 'c2'), null);
  assert.equal(askers.agent('a@x', ''), null);
});
