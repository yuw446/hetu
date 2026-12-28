// A custom card told to keep running out of view (keeps in desk/boards/layout.js). That it runs is tested in a browser: test-browser/made.test.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import { keepLook, migrate, LAYOUT_VERSION } from '../../desk/boards/layout.js';
import { asksFor, difference, inWords } from '../../desk/boards/undo.js';
import { copyOf } from '../../desk/boards/copy.js';
import { onlyUse } from '../../desk/boards/fixed.js';

const pane = (id, app, more = {}) => ({ id, app, x: 0, y: 0, w: 480, h: 360, ...more });
const made = (more) => pane('a', 'made', { made: 'a1940864112d1', title: 'Koi', ...more });
const board = (...panes) => migrate({ v: LAYOUT_VERSION, panes });

test('only a custom card keeps it, and only when it’s true', () => {
  assert.equal(board(made({ keeps: true })).panes[0].keeps, true);
  assert.equal(board(made({ keeps: 'yes' })).panes[0].keeps, undefined);
  assert.equal(board(pane('a', 'slider', { keeps: true })).panes[0].keeps, undefined);
});
test('a page from before it doesn’t turn it off, and one that knows it can', () => {
  const stored = board(made({ keeps: true })),
    sent = (v) => keepLook({ v, panes: [made()] }, stored).panes[0].keeps;
  assert.equal(sent(61), true);
  assert.equal(sent(30), true);
  assert.equal(sent(LAYOUT_VERSION), undefined);
});
test('a copy keeps running too; undo says what it was, on a locked board as well, and a sensitive card asks nothing for it', () => {
  assert.equal(copyOf(board(made({ keeps: true })), ['a'], () => 'n').panes[0].keeps, true);
  const d = difference({ name: 'B', layout: board(made()) }, { name: 'B', layout: board(made({ keeps: true })) });
  assert.equal(
    inWords(d, () => 'Koi'),
    'kept “Koi” running out of view',
  );
  assert.equal(onlyUse(d), true);
  assert.deepEqual([...asksFor(d)], []);
});
