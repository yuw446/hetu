import { closeUp } from '../../desk/boards/map.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { arrange, tidied } from '../../desk/boards/arrange.js';
import { roomsOf, frameOf } from '../../desk/boards/folder.js';

const pane = (id, app, x, y, w = 360, h = 288, extra = {}) => ({ id, app, x, y, w, h, ...extra });
const board = (panes, cables = []) => ({ panes, cables, deck: panes.map((p) => p.id) });
const cord = (from, to) => ({ from, out: 'text', to, in: 'text' });
const after = (l, opts) => {
  const at = tidied(l, opts);
  return { ...l, panes: l.panes.map((p) => ({ ...p, ...at.get(p.id) })) };
};
const at = (l, id) => l.panes.find((p) => p.id === id);
const apart = (rooms, gap = 24) =>
  rooms.forEach((a, i) =>
    rooms
      .slice(i + 1)
      .forEach((b) =>
        assert.ok(
          a.x + a.w + gap <= b.x || b.x + b.w + gap <= a.x || a.y + a.h + gap <= b.y || b.y + b.h + gap <= a.y,
          `apart: ${JSON.stringify([a, b])}`,
        ),
      ),
  );
/** Numbers that look random and are the same every time. */
const dice = (seed) => () => {
  seed = (seed * 1103515245 + 12345) % 2147483648;
  return seed / 2147483648;
};

test('a chain runs straight down, and nothing else about its cards changes', () => {
  const l = board(
      [pane('c', 'note', 10, 5), pane('a', 'note', 300, 200), pane('b', 'ai', 30, 90, 360, 408)],
      [cord('a', 'b'), cord('b', 'c')],
    ),
    done = after(l);
  assert.ok(at(done, 'a').y + 288 < at(done, 'b').y && at(done, 'b').y + 408 < at(done, 'c').y);
  assert.equal(new Set(done.panes.map((p) => p.x)).size, 1, 'one left edge');
  assert.deepEqual(
    done.panes.map(({ x, y, ...p }) => p),
    l.panes.map(({ x, y, ...p }) => p),
  );
});

test('cards side by side keep their order from left to right', () => {
  const l = board(
      [
        pane('top', 'note', 400, 0),
        pane('left', 'note', 13, 390),
        pane('mid', 'note', 200, 350),
        pane('right', 'note', 777, 401),
      ],
      ['right', 'left', 'mid'].map((x) => cord('top', x)),
    ),
    done = after(l);
  assert.ok(at(done, 'left').x < at(done, 'mid').x && at(done, 'mid').x < at(done, 'right').x);
  assert.equal(new Set(['left', 'mid', 'right'].map((x) => at(done, x).y)).size, 1, 'one row');
});

test('a long chain goes on in a next column, with one cord between them', () => {
  const ids = [...'abcdefgh'],
    l = board(
      ids.map((id, i) => pane(id, 'note', i * 30, i * 20)),
      ids.slice(1).map((id, i) => cord(ids[i], id)),
    ),
    done = after(l);
  const cols = [...new Set(ids.map((id) => at(done, id).x))];
  assert.ok(cols.length > 1 && cols.length < 5);
  assert.deepEqual(
    ids.toSorted((a, b) => at(done, a).x - at(done, b).x || at(done, a).y - at(done, b).y),
    ids,
    'read down, then on to the right',
  );
});

test('cords that crossed don’t any more', () => {
  const l = board(
      [pane('a', 'note', 0, 0), pane('b', 'note', 500, 0), pane('x', 'note', 0, 500), pane('y', 'note', 500, 500)],
      [cord('a', 'y'), cord('b', 'x')],
    ),
    done = after(l);
  assert.equal(Math.sign(at(done, 'a').x - at(done, 'b').x), Math.sign(at(done, 'y').x - at(done, 'x').x));
});

test('cards without cords go beside the others, clear of them', () => {
  const l = board(
      [pane('n', 'note', 20, 20), pane('a', 'note', 0, 0), pane('b', 'note', 5, 5), pane('m', 'note', 40, 0)],
      [cord('a', 'b')],
    ),
    done = after(l),
    joined = [at(done, 'a'), at(done, 'b')];
  apart(roomsOf(done));
  const right = Math.max(...joined.map((p) => p.x + p.w)),
    low = Math.max(...joined.map((p) => p.y + p.h));
  for (const id of ['n', 'm']) assert.ok(at(done, id).x > right || at(done, id).y > low);
});

test('any mess: on the grid, nothing on anything else, the same every time, and tidy boards stay', () => {
  const lost = [];
  for (let seed = 1; seed <= 60; seed++) {
    const roll = dice(seed),
      some = (n) => Math.floor(roll() * n),
      n = 2 + some(39);
    const panes = Array.from({ length: n }, (_, i) =>
      pane(
        `p${i}`,
        'note',
        roll() * 1500,
        roll() * 900,
        240 + 24 * some(20),
        168 + 24 * some(20),
        roll() < 0.15 ? { collapsed: true } : {},
      ),
    );
    const cables = Array.from({ length: some(Math.min(120, 2 * n)) }, () => cord(`p${some(n)}`, `p${some(n)}`)).filter(
      (c) => c.from !== c.to,
    ); // circles too
    if (n > 8) {
      panes.push(pane('f', 'folder', 100, 100, 360, 288, { open: true }), pane('g', 'folder', 300, 100));
      for (const i of [0, 1, 2]) panes[i].folder = 'f';
      for (const i of [3, 4]) panes[i].folder = 'g';
    }
    const l = board(panes, cables),
      done = after(l);
    // An open folder's frame holds its cards, so they're checked apart from the rest.
    apart(roomsOf(done).filter((r) => r.folder !== 'f'));
    apart(done.panes.filter((p) => p.folder === 'f').map((p) => (p.collapsed ? { ...p, w: 240, h: 48 } : p)));
    for (const p of done.panes)
      if (p.folder !== 'g' && p.id !== 'f') assert.ok(p.x % 24 === 0 && p.y % 24 === 0, 'on the grid');
    assert.deepEqual(
      [...tidied({ ...l, panes: l.panes.toReversed(), cables: l.cables.toReversed() })].sort(),
      [...tidied(l)].sort(),
      'whatever order they’re kept in',
    );
    if (tidied(done).size) lost.push(seed);
  }
  assert.deepEqual(lost, [], 'tidied again, nothing moves');
});

test('a folder moves as one, with its cards tidied from where it is while folded, and in its frame while open', () => {
  const l = board(
    [
      pane('f', 'folder', 0, 0),
      pane('a', 'note', 24, 72, 360, 288, { folder: 'f' }),
      pane('b', 'note', 100, 300, 360, 288, { folder: 'f' }),
      pane('c', 'note', 10, 10),
      pane('d', 'note', 0, 20),
    ],
    [cord('a', 'b'), cord('b', 'c')],
  );
  const done = after(l),
    of = (l, id) => [at(l, id).x - at(l, 'f').x, at(l, id).y - at(l, 'f').y];
  assert.deepEqual(of(done, 'a'), [0, 0], 'it opens where it is');
  apart([at(done, 'a'), at(done, 'b')]);
  const some = after(l, { only: new Set(['f', 'c', 'd']) });
  for (const id of ['a', 'b']) assert.deepEqual(of(some, id), of(l, id), 'among chosen cards, what’s in it goes along');
  assert.ok(at(done, 'c').y > at(done, 'f').y + 288);
  at(l, 'f').open = true;
  const open = after(l),
    frame = frameOf(open, 'f');
  apart([frame, at(open, 'c'), at(open, 'd')]);
  apart([at(open, 'a'), at(open, 'b')]);
});

test('only the chosen cards move, and they keep clear of the rest', () => {
  const l = board(
      [
        pane('a', 'note', 0, 0),
        pane('b', 'note', 30, 30),
        pane('c', 'note', 60, 60),
        pane('still', 'note', 0, 480),
        pane('off', 'note', 100, 900),
      ],
      [cord('a', 'b'), cord('b', 'c')],
    ),
    done = after(l, { only: new Set(['a', 'b', 'c']) });
  assert.deepEqual([at(done, 'still'), at(done, 'off')], [at(l, 'still'), at(l, 'off')]);
  apart(roomsOf(done).filter((r) => r.id !== 'off'));
  assert.equal(tidied(l, { only: new Set(['a']) }).size, 0, 'one card alone has nothing to line up with');
  const kept = after(l, { avoid: [{ x: -200, y: -200, w: 400, h: 400 }] });
  assert.ok(kept.panes.every((p) => p.x >= 200 || p.y >= 200 || p.x + p.w <= -200 || p.y + p.h <= -200));
});

test('a full board, 40 cards and 120 links with circles, takes less than a second', () => {
  const roll = dice(7),
    some = (n) => Math.floor(roll() * n);
  const boxes = Array.from({ length: 40 }, (_, i) => ({ id: `p${i}`, w: 312, h: 216 })),
    links = Array.from({ length: 120 }, () => ({ from: `p${some(40)}`, to: `p${some(40)}` }));
  const t = performance.now(),
    done = arrange(boxes, links);
  assert.ok(performance.now() - t < 1000, `${Math.round(performance.now() - t)} ms`);
  assert.equal(done.at.size, 40);
  apart(boxes.map((b) => ({ ...b, ...done.at.get(b.id) })));
});

test('a wireless cord’s two tags have room between the cards', () => {
  const boxes = [
      { id: 'a', x: 0, y: 0, w: 240, h: 240 },
      { id: 'b', x: 0, y: 400, w: 240, h: 240 },
    ],
    under = (tags) => arrange(boxes, [{ from: 'a', to: 'b', tags }]).at.get('b').y;
  assert.equal(under(true) - under(false), 24);
});

test('the maps of a few chosen cards show the same part of the board, and what stays is told apart', () => {
  const box = (x, y) => ({ x, y, w: 100, h: 100 });
  const was = new Map([
      ['far', box(-5000, 0)],
      ['a', box(0, 0)],
      ['b', box(50, 50)],
    ]),
    now = new Map([...was, ['b', box(0, 148)]]);
  const { still, view } = closeUp(was, now, new Set(['a', 'b']));
  assert.deepEqual([...still], ['far', 'a']);
  assert.deepEqual(view, { x: -48, y: -48, w: 246, h: 344 });
});
