import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tidied } from '../../desk/boards/arrange.js';
import { frameOf, makeFolder } from '../../desk/boards/folder.js';
import { gatherIn, clearOut, shuffled } from '../../desk/boards/insides.js';

const pane = (id, x, y, more = {}) => ({ id, app: 'note', x, y, w: 360, h: 288, ...more });
const board = (panes, cables = []) => ({ panes, cables, deck: panes.map((p) => p.id) });
const at = (l, id) => l.panes.find((p) => p.id === id);
const places = (l) => l.panes.map((p) => [p.id, p.x, p.y].join());
const hit = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
const cord = (from, to) => ({ from, out: 'text', to, in: 'text' });

test('a new stack of cards that lay far apart, or on each other, has them together from where it is', () => {
  for (const [x, y] of [
    [3000, 2400],
    [48, 48],
  ]) {
    const l = board([pane('a', 240, 480), pane('b', 240 + x, 480 + y), pane('other', 4800, 0)], [cord('a', 'b')]);
    makeFolder(l, ['a', 'b'], 'f');
    assert.equal(gatherIn(l, 'f'), true);
    assert.deepEqual([at(l, 'f').x, at(l, 'f').y], [240, 480], 'the stack itself stays');
    assert.ok(!hit(at(l, 'a'), at(l, 'b')));
    const { w, h } = frameOf(l, 'f');
    assert.ok(w * h < 6 * 360 * 288, `${w} × ${h}`);
    assert.equal(at(l, 'other').x, 4800);
    assert.equal(gatherIn(l, 'f'), false, 'and once is enough');
  }
});

test('cards laid close by hand keep their places in a new stack', () => {
  const l = board([pane('a', 0, 0), pane('b', 384, 24), pane('c', 0, 312)], [cord('c', 'a')]);
  makeFolder(l, ['a', 'b', 'c'], 'f');
  const was = places(l);
  assert.equal(gatherIn(l, 'f'), false);
  assert.deepEqual(places(l), was);
});

test('only what’s in the stacks asked for moves, those in them too', () => {
  const l = board(
    [
      pane('a', 0, 0),
      pane('b', 2400, 0),
      pane('c', 0, 2400),
      pane('x', 5000, 0),
      pane('y', 9000, 0),
      pane('z', 10, 10),
    ],
    [cord('a', 'b'), cord('b', 'c'), cord('x', 'z')],
  );
  makeFolder(l, ['a', 'b'], 'in');
  makeFolder(l, ['in', 'c'], 'out');
  makeFolder(l, ['x', 'y'], 'far');
  const to = tidied(l, { within: ['out'] });
  assert.ok(
    [...to.keys()].every((id) => ['a', 'b', 'c', 'in'].includes(id)),
    [...to.keys()].join(),
  );
  assert.deepEqual(shuffled(l, to).sort(), ['in', 'out']);
  const now = { ...l, panes: l.panes.map((p) => ({ ...p, ...to.get(p.id) })) };
  assert.ok(!hit(at(now, 'a'), at(now, 'b')) && !hit(at(now, 'in'), at(now, 'c')));
  assert.equal(tidied(now, { within: ['out'] }).size, 0);
  assert.deepEqual(shuffled(l, tidied(l)).sort(), ['far', 'in', 'out'], 'the whole board does them all');
});

test('taken apart, its cards go clear of the others, and stay where nothing is in the way', () => {
  const l = board([pane('a', 0, 0), pane('b', 0, 360), pane('near', 0, 336, { x: 192 })]);
  makeFolder(l, ['a', 'b'], 'f');
  assert.equal(clearOut(l, 'f'), true);
  assert.ok(!hit(at(l, 'a'), at(l, 'near')) && !hit(at(l, 'b'), at(l, 'near')));
  assert.equal(at(l, 'b').y - at(l, 'a').y, 360, 'together');
  assert.equal(at(l, 'near').x, 192);
  const was = places(l);
  assert.equal(clearOut(l, 'f'), false);
  assert.deepEqual(places(l), was);
});
