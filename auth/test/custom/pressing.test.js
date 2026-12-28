// When a press on a question that's drawn again and again counts (desk/custom/pressing.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeStanding, makeLine } from '../../desk/custom/pressing.js';

const AT = [100, 200, 80, 32];
/** A page whose clock and frames are set by hand. */
function page() {
  let t = 0,
    frames = [];
  const standing = makeStanding({ now: () => t, frame: (f) => frames.push(f) });
  return {
    ...standing,
    at(ms) {
      t = ms;
    },
    paint() {
      for (const f of frames.splice(0)) f();
    },
  };
}

test('a question takes presses once it has stood, also when it’s drawn again meanwhile', () => {
  const p = page();
  p.drawn([{ key: 'a', at: AT }]);
  p.paint();
  for (const ms of [200, 400, 600]) {
    p.at(ms);
    p.drawn([{ key: 'a', at: AT }]);
    p.paint();
  }
  assert.equal(p.takes('a', 599), false);
  assert.equal(p.takes('a', 600), true);
});

test('another question in its place, or the same one somewhere else, starts anew', () => {
  const p = page();
  p.drawn([{ key: 'a', at: AT }]);
  p.paint();
  p.at(1000);
  p.drawn([{ key: 'b', at: AT }]);
  p.paint();
  assert.equal(p.takes('a', 1100), false, 'it’s gone');
  assert.equal(p.takes('b', 1100), false);
  assert.equal(p.takes('b', 1600), true);
  p.at(2000);
  p.drawn([{ key: 'b', at: [100, 240, 80, 32] }]);
  p.paint();
  assert.equal(p.takes('b', 2100), false);
});

test('what was drawn but not painted yet takes no press, however long the page was busy', () => {
  const p = page();
  p.drawn([{ key: 'a', at: AT }], ['x']);
  p.at(3000);
  assert.equal(p.takes('a', 3000), false);
  p.paint();
  assert.equal(p.takes('a', 3500), false);
  assert.equal(p.takes('a', 3600), true);
  assert.equal(p.covers('x', 3500), false);
});

test('one press on all covers what had stood by then, not what came since or came back', () => {
  const p = page();
  p.drawn([], ['x']);
  p.paint();
  p.at(1000);
  p.drawn([], ['x', 'y']);
  p.paint();
  assert.deepEqual(
    ['x', 'y', 'z'].filter((k) => p.covers(k, 1100)),
    ['x'],
  );
  p.drawn([], ['y']);
  p.paint();
  p.drawn([], ['x', 'y']);
  p.paint();
  assert.equal(p.covers('x', 1100), false);
});

test('presses wait their turn, the same one counts once, and a no takes away what waits for that card', async () => {
  const did = [],
    ends = [];
  const line = makeLine({
    does: (job) => {
      did.push(job.key);
      return new Promise((r) => {
        ends.push(r);
      });
    },
    changed() {},
  });
  const turn = () =>
    new Promise((r) => {
      setImmediate(r);
    });
  for (const key of ['a', 'b', 'b', 'c']) line.add({ key, card: key });
  assert.deepEqual(did, ['a']);
  assert.ok(line.has('b') && line.busy());
  line.drop('b');
  ends[0]();
  await turn();
  assert.deepEqual(did, ['a', 'c']);
  ends[1]();
  await turn();
  assert.equal(line.busy(), false);
});
