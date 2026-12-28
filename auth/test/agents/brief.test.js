// A card with only its essentials: between open and only its bar.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BRIEF_H, FOLD_H, FOLD_W, GRID, freeSpot, hasBrief, roomOf } from '../../desk/boards/space.js';
import { LAYOUT_VERSION, keepLook, migrate } from '../../desk/boards/layout.js';
import { TYPE_ICONS } from '../../desk/cards/dress.js';

const card = (id, app, more = {}) => ({ id, app, x: 0, y: 0, w: 480, h: 384, ...more }),
  board = (panes, v = LAYOUT_VERSION) => ({ v, panes, cables: [] });

test('a card takes less room with its essentials, and less again with only its bar', () => {
  for (const app of Object.keys(BRIEF_H)) {
    const open = roomOf(card('a', app)),
      brief = roomOf(card('a', app, { collapsed: 'brief' })),
      bar = roomOf(card('a', app, { collapsed: true }));
    assert.deepEqual([open.w, open.h, bar.w, bar.h, brief.w], [480, 384, FOLD_W, FOLD_H, FOLD_W], app);
    assert.ok(brief.h > bar.h && brief.h < open.h && brief.h % GRID === 0, app);
    assert.ok(Object.hasOwn(TYPE_ICONS, app), app);
  }
  assert.equal(roomOf(card('a', 'camera', { h: 168, collapsed: 'brief' })).h, 168, 'never higher than it is open');
});
test('a card that has nothing less to show goes straight to its bar', () => {
  assert.ok(hasBrief(card('a', 'camera')));
  for (const c of [
    card('a', 'invento'),
    card('a', 'folder'),
    card('a', 'repo'),
    card('a', 'note', { empty: true }),
    card('a', 'camera', { w: 240, h: 192 }),
  ])
    assert.ok(!hasBrief(c), c.app);
});
test('it’s kept with the board, only as what it can be', () => {
  const kept = (p) => migrate(board([p])).panes[0].collapsed;
  assert.equal(kept(card('a', 'osc', { collapsed: 'brief' })), 'brief');
  assert.equal(kept(card('a', 'osc', { collapsed: true })), true);
  assert.equal(kept(card('a', 'osc', { collapsed: 'tiny' })), undefined);
  assert.equal(kept(card('a', 'invento', { collapsed: 'brief' })), undefined);
});
test('a page from before it doesn’t open those cards when it saves', () => {
  const stored = board([card('a', 'osc', { collapsed: 'brief' }), card('b', 'osc')]),
    old = board([card('a', 'osc', { x: 48 }), card('b', 'osc')], 39);
  const [a, b] = migrate(keepLook(old, stored)).panes;
  assert.deepEqual([a.collapsed, a.x, b.collapsed], ['brief', 48, undefined]);
  assert.equal(migrate(keepLook(board([card('a', 'osc', { collapsed: true })], 39), stored)).panes[0].collapsed, true);
  assert.equal(
    migrate(keepLook(board([card('a', 'osc')]), stored)).panes[0].collapsed,
    undefined,
    'a page of today opened it',
  );
});
test('a new card may stand close under one with its essentials', () => {
  const at = freeSpot([card('a', 'osc', { collapsed: 'brief' })], 120, 240, 240, 96);
  assert.ok(at.y >= BRIEF_H.osc + GRID && at.y < 384);
});
