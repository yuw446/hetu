// Where the view goes on something drawn over the board (desk/boards/roam.js, camera.js), and which cards X-ray's map shows a picture of.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { broughtIn } from '../../desk/boards/roam.js';
import { among, dotsAt } from '../../desk/boards/camera.js';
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
test('zooming out, no dot of the board comes, goes or moves at once', () => {
  // What's drawn, as the share of colour at places on the board: the four layers of dotsAt, each a dot in the middle of its square.
  const seen = (scale) => {
    const cam = { x: 130, y: -70, scale },
      at = dotsAt(cam),
      apart = parseFloat(at.backgroundSize) / 2,
      all = at.backgroundImage.split(/, (?=radial)/),
      strong = all.map((x) => (/ (\d+)%/.exec(x)?.[1] ?? 100) / 100);
    const dots = at.backgroundPosition.split(', ').map((p, i) => {
      const [x, y] = p.split(' ').map(parseFloat);
      return { x: (x + apart - cam.x) / scale, y: (y + apart - cam.y) / scale, strong: strong[i] };
    });
    const every = (2 * apart) / scale,
      off = (a, b) => Math.abs((a - b) / every - Math.round((a - b) / every)) < 1e-6;
    return (x, y) => dots.reduce((sum, d) => sum + (off(x, d.x) && off(y, d.y) ? d.strong : 0), 0);
  };
  const places = [0, 1, 2, 3, 4, 5, 6, 7].flatMap((i) => [0, 1, 2, 3].map((j) => [12 + 24 * i, 12 + 24 * j]));
  for (let s = 1.5; s > 0.05; s *= 0.995) {
    const [a, b] = [seen(s), seen(s * 0.995)];
    for (const [x, y] of places) assert.ok(Math.abs(a(x, y) - b(x, y)) < 0.04, `a dot changes at once at ${s}`);
  }
  assert.ok(
    places.every(([x, y]) => seen(1)(x, y) === 1),
    'near by, one in the middle of each square',
  );
  assert.equal(places.filter(([x, y]) => seen(0.376)(x, y) > 0.05).length, places.length / 4);
});
