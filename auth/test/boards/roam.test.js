// Where the view goes on something drawn over the board (desk/boards/roam.js, camera.js), and which cards X-ray's map shows a picture of.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { broughtIn } from '../../desk/boards/roam.js';
import { among } from '../../desk/boards/camera.js';
import { mayShow } from '../../desk/agents/xray-picture.js';
import { CARD, GAP, HEAD, colsOf, rowsOf, wayBetween } from '../../desk/agents/xray-places.js';

test('a box is brought in by the least that shows it, and one that doesn’t fit shows from its start', () => {
  const cam = { x: 0, y: 0, scale: 1 },
    to = (box) => broughtIn(cam, box, 800, 600);
  assert.deepEqual(to({ x: 100, y: 100, w: 200, h: 100 }), cam);
  assert.deepEqual(to({ x: 900, y: 100, w: 200, h: 100 }), { ...cam, x: 800 - 24 - 1100 });
  assert.deepEqual(to({ x: 100, y: -300, w: 200, h: 100 }), { ...cam, y: 324 });
  assert.equal(to({ x: 900, y: 0, w: 2000, h: 100 }).x, 24 - 900);
});
test('a card comes to the middle with its neighbours, and never too small to read', () => {
  const box = { x: 1000, y: 1000, w: 200, h: 100 },
    view = { width: 1000, height: 600 },
    mid = (c) => [c.x + 1100 * c.scale, c.y + 1050 * c.scale].map(Math.round);
  const near = among(box, [{ x: 700, y: 1000, w: 200, h: 100 }], view),
    far = among(box, [{ x: -9000, y: 1000, w: 200, h: 100 }], view);
  assert.deepEqual(mid(near), [500, 300]);
  assert.deepEqual(mid(far), [500, 300]);
  assert.ok(near.x + 700 * near.scale >= 0, 'the neighbour is in sight');
  assert.ok(far.scale >= 0.7);
});
test('rows and columns lie after each other, and a cord ends at a card narrower than its column', () => {
  const rows = rowsOf([100, 300, 88], 2),
    cols = colsOf([240, 420, 240]);
  assert.deepEqual(rows[1], { top: HEAD + 100 + GAP, h: 300 });
  assert.equal(rows[2].top, rows[1].top + 300 + GAP + HEAD, 'a heading over the loose ones');
  assert.equal(cols[2].left, cols[1].left + 420 + CARD.x - CARD.w);
  const way = wayBetween({ col: 0, row: 0 }, { col: 1, row: 1, inset: 90 }, rows, cols);
  assert.ok(way.endsWith(`L${cols[1].left + 90} ${rows[1].top + 150}`));
  assert.ok(!wayBetween({ col: 0, row: 0 }, { col: 1, row: 1 }, rows, cols).includes('L'));
});
test('no picture of a sensitive card, one in a sensitive stack, or a stack itself', () => {
  const inside = { id: 'in', app: 'slider', folder: 'f' },
    card = { id: 'a', app: 'slider' },
    folder = { id: 'f', app: 'folder' },
    layout = { panes: [inside, card, folder], cables: [] };
  const may = (p, ...ids) => mayShow(layout, p, (x) => ids.includes(x.id));
  assert.equal(may(card), true);
  assert.equal(may(card, 'a'), false);
  assert.equal(may(inside), true);
  assert.equal(may(inside, 'f'), false);
  assert.equal(may(folder), false);
});
