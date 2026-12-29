// How much of a Semantic card its prompt has (desk/boards/column-rules.js): what the board keeps, and that it's only how the card looks.
import test from 'node:test';
import assert from 'node:assert/strict';
import { keepLook, migrate } from '../../desk/boards/layout.js';
import { inWords } from '../../desk/boards/undo.js';
import { LOOKS } from '../../src/boards/locks.js';
import { ASIDE } from '../../src/agents/ai-outs.js';
import { LOOKS as LIGHTS } from '../../src/cards/lights.js';

const board = (column, app = 'ai', v = 90) => ({
  v,
  panes: [{ id: 'p-1', app, x: 0, y: 0, w: 800, h: 480, ...(column === undefined ? {} : { column }) }],
});
const kept = (...a) => migrate(board(...a)).panes[0].column;

test('a board keeps it to a tenth of a percent, on Semantic cards only, and half is none', () => {
  assert.equal(kept(33.337), 33.3);
  assert.equal(kept(2), 10);
  assert.equal(kept(400), 90);
  for (const x of [undefined, 50, 50.01, '30', NaN, null]) assert.equal(kept(x), undefined);
  assert.equal(kept(30, 'paint'), undefined);
});

test('a page from before it keeps what was stored, and one that knows it can take it away', () => {
  const stored = migrate(board(30));
  assert.equal(keepLook(board(undefined, 'ai', 89), stored).panes[0].column, 30);
  assert.equal(keepLook(board(undefined), stored).panes[0].column, undefined);
  assert.equal(keepLook(board(undefined, 'ai', 89), migrate(board())).panes[0].column, undefined);
});

test('it’s only how the card looks: a locked card allows it, and no yes ends by it', () => {
  for (const looks of [LOOKS, ASIDE, LIGHTS]) assert.ok(looks.has('column'));
});

test('undo says what it was', () => {
  const none = { added: [], gone: [], plugged: [], pulled: [], hidden: [] };
  const d = { ...none, set: [{ id: 'p-1', f: [['column', undefined, 30]] }] };
  assert.equal(
    inWords(d, () => 'Poet'),
    'resized “Poet”',
  );
});
