import test from 'node:test';
import assert from 'node:assert/strict';
import {
  slots,
  withMore,
  crossed,
  reach,
  aimed,
  landed,
  middle,
  DISC,
  EDGE,
  FAR,
  MOST,
} from '../../desk/boards/ring.js';

const centre = { x: 0, y: 0 };

test('the cards go round from the top, and More is at the bottom', () => {
  const names = withMore(['a', 'b', 'c', 'd', 'e', 'f', 'g'], 'more'),
    at = slots(names.length);
  assert.equal(names[0], 'a');
  assert.deepEqual([Math.round(at[0].x), Math.round(at[0].y)], [0, -FAR]);
  assert.ok(at[1].x > 0 && at[1].y < 0, 'clockwise');
  assert.deepEqual([Math.round(at[names.indexOf('more')].x), Math.round(at[names.indexOf('more')].y)], [0, FAR]);
  for (let n = 1; n <= MOST; n++)
    assert.ok(slots(n + 1)[withMore(Array(n).fill('x'), 'more').indexOf('more')].y > 0, `${n} cards`);
});

test('a card is made at the edge, not on the way there', () => {
  const at = slots(MOST + 1);
  for (const [i, p] of at.entries()) {
    assert.equal(crossed(centre, p), null, 'on the card itself');
    const out = crossed(p, { x: p.x * 1.5, y: p.y * 1.5 });
    assert.ok(Math.abs(Math.hypot(out.x, out.y) - EDGE) < 0.001);
    assert.equal(aimed(out, at), i);
  }
  assert.equal(crossed({ x: 200, y: 0 }, { x: 300, y: 0 }), null, 'out already');
  assert.equal(crossed({ x: 200, y: 0 }, centre), null, 'coming in');
  assert.ok(EDGE < DISC);
});

test('a quick move far past the edge makes the one it went out by', () => {
  const at = slots(8);
  assert.equal(aimed(crossed(centre, { x: 900, y: 10 }), at), 2);
  assert.equal(aimed(crossed({ x: 0, y: -60 }, { x: 600, y: -60 }), at), 1);
});

test('the way to the edge goes from 0 to 1', () => {
  assert.equal(reach({ x: 10, y: 0 }), 0);
  assert.ok(reach({ x: 50, y: 0 }) < reach({ x: 90, y: 0 }));
  assert.equal(reach({ x: 0, y: EDGE }), 1);
});

test('the one ahead lights up, but none in the middle', () => {
  const at = slots(8);
  assert.equal(aimed({ x: 5, y: 5 }, at), -1);
  assert.equal(aimed({ x: 40, y: 4 }, at), 2);
});

test('a finger has to get to the edge too, and lifting far away makes nothing', () => {
  const at = slots(8);
  assert.equal(landed({ x: 20, y: 10 }, at), -1);
  assert.equal(landed({ x: FAR, y: 6 }, at), -1);
  assert.equal(landed({ x: EDGE, y: 6 }, at), 2);
  assert.equal(landed({ x: 150, y: 6 }, at), 2, 'past it');
  assert.equal(landed({ x: 300, y: 0 }, at), -1);
});

test('near an edge the ring moves in, to stay whole', () => {
  const box = { left: 0, top: 50, right: 1000, bottom: 700 };
  assert.deepEqual(middle({ x: 500, y: 400 }, box), { x: 500, y: 400 });
  const corner = middle({ x: 3, y: 699 }, box);
  assert.ok(corner.x > DISC && corner.y < 700 - DISC, 'with room left to reach its edge');
  assert.deepEqual(middle({ x: 3, y: 60 }, { left: 0, top: 50, right: 200, bottom: 250 }), { x: 100, y: 150 });
});
