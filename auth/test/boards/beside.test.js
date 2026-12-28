import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  TILE,
  LEAST,
  rowsOf,
  arranged,
  wholeOf,
  laidIn,
  leavesAt,
  nearer,
  further,
  between,
} from '../../desk/boards/beside.js';
import { MIN_SCALE } from '../../desk/boards/camera.js';

const one = (id) => ({ board: { id } }),
  group = (id, ...ids) => ({ group: { id, name: id.toUpperCase() }, boards: ids.map((x) => ({ id: x })) });
const apart = (a, b) => a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y;
const card = (x, y, w = 240, h = 192) => ({ id: `${x} ${y}`, app: 'note', x, y, w, h }),
  layout = (...panes) => ({ panes, cables: [] });
const close = (a, b) => {
  for (const k of ['x', 'y', 'scale'])
    assert.ok(Math.abs(a[k] - b[k]) < 1e-6 * Math.max(1, Math.abs(b[k])), `${k}: ${a[k]} and ${b[k]}`);
};

test('boards stand in rows in the order of the tabs, and a group has rows of its own in a frame', () => {
  const { tiles, frames } = rowsOf([one('a'), one('b'), one('c'), group('g', 'd', 'e', 'f'), one('h')], 2);
  assert.deepEqual(
    tiles.map((t) => t.id),
    ['a', 'b', 'c', 'd', 'e', 'f', 'h'],
  );
  for (const [i, a] of tiles.entries())
    for (const b of tiles.slice(i + 1))
      assert.ok(apart(a, b) && (a.y < b.y || (a.y === b.y && a.x < b.x)), `${a.id} ${b.id}`);
  const inside = (t) => frames.some((f) => t.x > f.x && t.y > f.y && t.x + t.w < f.x + f.w && t.y + t.h < f.y + f.h);
  assert.deepEqual(
    tiles.filter(inside).map((t) => t.id),
    ['d', 'e', 'f'],
  );
  assert.ok(tiles.filter((t) => !inside(t)).every((t) => apart(t, frames[0])));
  assert.equal(rowsOf([], 3).tiles.length, 0);
});
test('all of them fit the window, and with too many it begins at the top', () => {
  for (const [n, w, h] of [
    [2, 1200, 800],
    [9, 1200, 800],
    [30, 1400, 800],
    [7, 800, 1100],
    [30, 700, 500],
  ]) {
    const rows = arranged(
        Array.from({ length: n }, (_, i) => one(`b${i}`)),
        w,
        h,
      ),
      cam = wholeOf(rows, w, h),
      first = rows.tiles[0];
    assert.ok(cam.scale >= LEAST);
    assert.ok(first.y * cam.scale + cam.y >= 0, `${n}`);
    for (const t of rows.tiles)
      assert.ok(
        t.x * cam.scale + cam.x >= 0 && (t.x + t.w) * cam.scale + cam.x <= w,
        `${n}: ${t.id} is no wider than the window`,
      );
    if (cam.scale > LEAST)
      for (const t of rows.tiles)
        assert.ok(
          t.x * cam.scale + cam.x >= 0 && (t.x + t.w) * cam.scale + cam.x <= w && (t.y + t.h) * cam.scale + cam.y <= h,
          `${n}: ${t.id}`,
        );
  }
});
test('a board is drawn inside its tile, and going out and in again shows it in the same place', () => {
  const tile = { x: 2720, y: 2260, ...TILE };
  for (const l of [layout(card(0, 0)), layout(card(-5000, 300), card(9000, 4000, 900, 700)), layout()]) {
    const at = laidIn(tile, l),
      cam = { x: 12, y: -340, scale: 0.13 };
    for (const p of l.panes)
      assert.ok(
        p.x * at.m + at.x >= tile.x &&
          (p.x + p.w) * at.m + at.x <= tile.x + tile.w &&
          p.y * at.m + at.y >= tile.y &&
          (p.y + p.h) * at.m + at.y <= tile.y + tile.h,
      );
    close(nearer(further(cam, at), at), cam);
  }
});
test('the others come in once a board is well inside the window, never while its cards can be read', () => {
  assert.equal(leavesAt(layout(card(0, 0)), 1200, 800), 0.2);
  assert.equal(leavesAt(layout(), 1200, 800), 0.2);
  assert.ok(leavesAt(layout(card(0, 0), card(60000, 0)), 1200, 800) > MIN_SCALE, 'the largest board can be left too');
});
test('flying goes evenly from one view to the other', () => {
  const a = { x: 10, y: 20, scale: 0.1 },
    b = { x: -900, y: 40, scale: 0.8 };
  close(between(a, b, 0), a);
  close(between(a, b, 1), b);
  assert.ok(Math.abs(between(a, b, 0.5).scale - Math.sqrt(0.08)) < 1e-9);
  close(between(a, { ...a, x: 110 }, 0.5), { ...a, x: 60 });
});
