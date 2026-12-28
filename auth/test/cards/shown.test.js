// A webcam whose picture the next card shows as well folds to its bar by itself.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { foldsAfter } from '../../desk/cards/shown.js';
import { roomOf, FOLD_H } from '../../desk/boards/space.js';
import { LAYOUT_VERSION, keepLook, migrate } from '../../desk/boards/layout.js';
import { difference, takeBack, inWords } from '../../desk/boards/undo.js';

const card = (id, app, more = {}) => ({ id, app, x: 0, y: 0, w: 384, h: 312, ...more }),
  cord = (from, to, out = 'video', into = 'video') => ({ from, out, to, in: into });
const board = (panes, cables = []) => ({ panes, cables, deck: panes.map((p) => p.id) });
const plugged = (panes, before, after) => foldsAfter(board(panes, before), board(panes, after));

test('a webcam, a screen and a file fold for a card that shows their picture', () => {
  for (const a of ['camera', 'screen', 'media'])
    for (const z of ['filter', 'capture', 'spot'])
      assert.deepEqual(plugged([card('a', a), card('z', z)], [], [cord('a', 'z')]), [['a', 'aside']], `${a} ${z}`);
});
test('what has something to set, and what shows something else, stays open', () => {
  for (const [a, z] of [
    ['filter', 'filter'],
    ['filter', 'capture'],
    ['made', 'filter'],
    ['camera', 'lights'],
    ['camera', 'made'],
  ])
    assert.deepEqual(plugged([card('a', a), card('z', z)], [], [cord('a', 'z')]), [], `${a} ${z}`);
  assert.deepEqual(
    plugged([card('a', 'media'), card('z', 'paint')], [], [cord('a', 'z', 'image', 'image')]),
    [],
    'its still picture, given to a Picture card',
  );
});
test('only when the picture can be seen there', () => {
  for (const more of [{ collapsed: true }, { off: true }, { folder: 'f' }])
    assert.deepEqual(
      plugged([card('a', 'camera'), card('z', 'filter', more), card('f', 'folder')], [], [cord('a', 'z')]),
      [],
      JSON.stringify(more),
    );
  assert.equal(
    plugged([card('a', 'camera'), card('z', 'filter', { collapsed: 'brief' })], [], [cord('a', 'z')]).length,
    1,
  );
});
test('it opens again with the last cord, and what was done by hand stays', () => {
  const of = (collapsed) => [
      card('a', 'camera', collapsed ? { collapsed } : {}),
      card('y', 'filter'),
      card('z', 'filter'),
    ],
    y = cord('a', 'y'),
    z = cord('a', 'z');
  assert.deepEqual(plugged(of('aside'), [y, z], [z]), [], 'one still shows it');
  assert.deepEqual(plugged(of('aside'), [z], []), [['a', false]]);
  assert.deepEqual(
    foldsAfter(board(of('aside'), [z]), board(of('aside').slice(0, 2))),
    [['a', false]],
    'the card that showed it is closed',
  );
  assert.deepEqual(plugged(of(true), [z], []), []);
  assert.deepEqual(plugged(of('brief'), [], [z]), []);
  assert.deepEqual(plugged(of(), [y], [y, z]), [], 'opened by hand: another cord doesn’t fold it');
  const two = [card('a', 'camera', { collapsed: 'aside' }), card('b', 'camera'), card('z', 'filter')];
  assert.deepEqual(
    plugged(two, [z], [cord('b', 'z')]),
    [
      ['a', false],
      ['b', 'aside'],
    ],
    'another webcam takes its place',
  );
});
test('it’s kept with the board, and a page from before doesn’t lose it', () => {
  const l = migrate({
    v: LAYOUT_VERSION,
    ...board([card('a', 'camera', { collapsed: 'aside' }), card('z', 'filter', { collapsed: 'aside' })]),
  });
  assert.deepEqual(
    l.panes.map((p) => p.collapsed),
    ['aside', undefined],
  );
  assert.equal(roomOf(l.panes[0]).h, FOLD_H);
  const sent = (v) =>
    migrate(keepLook({ ...structuredClone(l), v, panes: l.panes.map(({ collapsed, ...p }) => p) }, l)).panes[0]
      .collapsed;
  assert.equal(sent(53), 'aside');
  assert.equal(sent(LAYOUT_VERSION), undefined, 'opened on purpose');
});
test('one undo takes back the cord and the fold', () => {
  const was = { name: 'B', layout: board([card('a', 'camera'), card('z', 'filter')]) },
    now = structuredClone(was);
  now.layout.cables.push(cord('a', 'z'));
  now.layout.panes[0].collapsed = 'aside';
  const d = difference(was, now);
  assert.match(
    inWords(d, (id) => id),
    /^plugged/,
  );
  assert.deepEqual(takeBack(d, now).doc.layout, was.layout);
});
