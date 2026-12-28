import test from 'node:test';
import assert from 'node:assert/strict';
import { boxFrom, cornerOf, drawn, freeSpot, inside, landing, stepped } from '../../desk/shared/floats.js';
import { panelSpot } from '../../desk/boards/load-chip.js';

const room = { left: 16, top: 16, right: 1016, bottom: 716 },
  size = { w: 200, h: 40 };

test('a place is told from the nearest corner, so it stays there in a room of another size', () => {
  const c = cornerOf({ x: 800, y: 600, ...size }, room);
  assert.deepEqual(c, { right: true, bottom: true, dx: 16, dy: 76 });
  assert.deepEqual(boxFrom(c, size, room), { x: 800, y: 600, ...size });
  assert.deepEqual(boxFrom(c, size, { ...room, right: 616, bottom: 1016 }), { x: 400, y: 900, ...size });
  assert.deepEqual(boxFrom(c, { w: 100, h: 90 }, room), { x: 900, y: 550, w: 100, h: 90 }, 'and with another size');
});

test('it’s always wholly in view, and at the top left where it doesn’t fit', () => {
  assert.deepEqual(inside({ x: -50, y: 900, ...size }, room), { x: 16, y: 676, ...size });
  const tiny = { left: 16, top: 16, right: 100, bottom: 40 };
  assert.deepEqual(inside({ x: 300, y: 300, ...size }, tiny), { x: 16, y: 16, ...size });
});

test('it goes to the nearest free spot, and stays where there’s none', () => {
  const box = { x: 800, y: 20, ...size },
    bar = { x: 700, y: 16, w: 316, h: 100 };
  assert.deepEqual(freeSpot(box, room, []), box);
  assert.deepEqual(freeSpot(box, room, [bar]), { ...box, y: 124 });
  assert.deepEqual(freeSpot(box, room, [bar, { x: 700, y: 120, w: 316, h: 60 }]), { ...box, y: 188 }, 'past two');
  assert.deepEqual(freeSpot(box, room, [{ x: 0, y: 0, w: 2000, h: 2000 }]), box);
});

test('where the middle counts it’s drawn there, and stays there at any width', () => {
  const wide = { ...room, centred: true },
    b = landing({ x: 430, y: 300, ...size }, wide, []),
    c = cornerOf(b, wide);
  assert.equal(b.x, 416);
  assert.equal(c.mid, true);
  assert.equal(boxFrom(c, { w: 300, h: 40 }, { ...wide, right: 616 }).x, 166);
  assert.equal(landing({ x: 430, y: 300, ...size }, room, []).x, 430, 'and not where it doesn’t');
});

test('the panel goes where there’s room for it', () => {
  assert.deepEqual(panelSpot({ x: 16, y: 600, ...size }, room, 352), { x: 16, y: 592, up: true, most: 576 });
  assert.deepEqual(panelSpot({ x: 816, y: 16, ...size }, room, 352), { x: 664, y: 64, up: false, most: 652 });
  const low = { ...room, bottom: 416 };
  assert.deepEqual(panelSpot({ x: 16, y: 150, ...size }, low, 352), { x: 224, y: 150, up: false, most: 266 });
});

test('it’s drawn to the sides and to what else floats there, with an even space', () => {
  const plus = { x: 964, y: 648, w: 52, h: 52 }, // the + button, a little in from the bottom
    at = (x, y, others = []) => {
      const b = landing({ x, y, ...size }, room, others);
      return [b.x, b.y];
    };
  assert.deepEqual(at(30, 300), [16, 300], 'a side');
  assert.deepEqual(at(800, 30), [816, 16], 'a corner');
  assert.deepEqual(at(400, 300), [400, 300], 'nothing near');
  assert.deepEqual(at(740, 660, [plus]), [756, 654], 'beside the button, 8 away, their middles level');
  assert.deepEqual(at(300, 670, [plus]), [300, 654], 'and in its row from afar');
  assert.deepEqual(at(810, 590, [plus]), [816, 600], 'over it, 8 away and at the side');
  assert.deepEqual(at(850, 660, [plus]), [816, 600], 'dropped on it: over it');
  const window = { x: 400, y: 200, w: 300, h: 240 };
  assert.deepEqual(at(410, 450, [window]), [400, 448], 'under a window, level with its edge');
  assert.deepEqual(at(180, 210, [window]), [192, 200], 'beside it, level with its top');
});

test('while it’s carried a line holds it, and it comes away without a jump', () => {
  const x = (n) => drawn({ x: n, y: 300, ...size }, room, []).x;
  assert.deepEqual([x(16), x(26), x(400)], [16, 16, 400]);
  for (let n = 16; n < 60; n++) assert.ok(x(n + 1) >= x(n) && x(n + 1) - x(n) < 2, `${n}: ${x(n)} ${x(n + 1)}`);
});

test('an arrow key stops at a line on its way, and goes on from there', () => {
  const window = { x: 400, y: 200, w: 300, h: 240 },
    right = (x) => stepped({ x, y: 230, ...size }, [1, 0], room, [window]).x;
  assert.deepEqual([right(100), right(180), right(810), right(192)], [116, 192, 816, 208]);
});
