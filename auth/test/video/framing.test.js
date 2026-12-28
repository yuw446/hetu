// How a Webcam card frames its picture (desk/video/framing.js), and that it's kept with the board.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dragged, framingOf, keptFraming, planOf, PLAIN } from '../../desk/video/framing.js';
import { LAYOUT_VERSION, keepLook, migrate } from '../../desk/boards/layout.js';

/** Where a point of what's shown comes from in the camera's picture, x to the right and y up. */
const from = (p, x, y) =>
  [p.off[0] + p.across[0] * x + p.up[0] * y, p.off[1] + p.across[1] * x + p.up[1] * y].map(
    (n) => Math.round(n * 1000) / 1000 + 0,
  );

test('as the camera gives it, nothing is kept and nothing changes', () => {
  assert.equal(keptFraming({}), null);
  assert.equal(keptFraming(PLAIN), null);
  assert.equal(keptFraming(null), null);
  const p = planOf({}, 1280, 720);
  assert.deepEqual([p.w, p.h, p.round], [1280, 720, false]);
  assert.deepEqual(
    [from(p, 0, 0), from(p, 1, 1)],
    [
      [0, 0],
      [1, 1],
    ],
  );
});
test('what a page sends is made safe', () => {
  assert.deepEqual(
    keptFraming({ mirror: 'yes', turn: 7, zoom: 99, x: -4, light: NaN, colour: '1', shape: 'constructor', extra: 1 }),
    { zoom: 4, x: 0 },
  );
  assert.equal(framingOf({ framing: 'x' }).zoom, 1);
});
test('mirror swaps the sides, and a quarter turn goes clockwise', () => {
  assert.deepEqual(from(planOf({ mirror: true }, 1280, 720), 0, 0.2), [1, 0.2]);
  const p = planOf({ turn: 1 }, 1280, 720);
  assert.deepEqual([p.w, p.h], [720, 1280]);
  assert.deepEqual(from(p, 1, 1), [0, 1], 'the top left corner is at the top right');
  assert.deepEqual(from(planOf({ turn: 2 }, 1280, 720), 0, 0), [1, 1]);
  assert.deepEqual(from(planOf({ turn: 3 }, 1280, 720), 0, 0), [0, 1], 'and three quarters put it at the bottom left');
});
test('zoom keeps the size, a shape cuts to the middle, and every point stays inside', () => {
  const z = planOf({ zoom: 2 }, 1280, 720);
  assert.deepEqual([z.w, z.h], [1280, 720]);
  assert.deepEqual(
    [from(z, 0, 0), from(z, 1, 1)],
    [
      [0.25, 0.25],
      [0.75, 0.75],
    ],
  );
  const s = planOf({ shape: 'square' }, 1280, 720);
  assert.deepEqual([s.w, s.h, s.moves], [720, 720, { x: true, y: false }]);
  assert.equal(planOf({ shape: 'circle' }, 640, 480).round, true);
  const t = planOf({ shape: 'tall', turn: 1 }, 1280, 720);
  assert.deepEqual([t.w, t.h], [720, 1280]);
  for (const mirror of [true, false])
    for (const turn of [0, 1, 2, 3])
      for (const x of [0, 1])
        for (const y of [0, 1])
          for (const shape of ['whole', 'wide', 'square', 'tall']) {
            const p = planOf({ mirror, turn, x, y, shape, zoom: 1.7 }, 640, 480);
            for (const c of [
              [0, 0],
              [1, 0],
              [0, 1],
              [1, 1],
            ])
              for (const n of from(p, ...c)) assert.ok(n >= 0 && n <= 1);
          }
});
test('the picture follows the hand, up to its edge', () => {
  const p = dragged({ zoom: 2 }, 0.25, 0, 1280, 720);
  assert.equal(p.x, 0.25);
  assert.equal(p.y, 0.5); // to the right: more of its left shows
  assert.deepEqual(
    [dragged({ zoom: 2 }, 9, -9, 1280, 720)].map((f) => [f.x, f.y]),
    [[0, 1]],
  );
  assert.equal(dragged({}, 0.5, 0.5, 1280, 720).x, 0.5, 'nothing more to see');
});
test('a board keeps it on a webcam only, and an older page can’t lose it', () => {
  const pane = (app) => ({ id: 'a', app, x: 0, y: 0, w: 360, h: 288, framing: { mirror: true, zoom: 1 } }),
    one = (app) => migrate({ v: LAYOUT_VERSION, panes: [pane(app)] }).panes[0].framing;
  assert.deepEqual(one('camera'), { mirror: true });
  assert.equal(one('filter'), undefined);
  const stored = migrate({ v: LAYOUT_VERSION, panes: [pane('camera')] }),
    sent = (v) =>
      keepLook({ v, panes: [{ ...pane('camera'), framing: undefined }], cables: [] }, stored).panes[0].framing;
  assert.deepEqual(sent(53), { mirror: true });
  assert.deepEqual(sent(56), { mirror: true });
  assert.equal(sent(57), undefined);
});
