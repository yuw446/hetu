// Whether a board keeps up while something is moved on it (desk/boards/moves.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { costOf, judge, kindOf, makeTally } from '../../desk/boards/moves.js';

/** Frames of these lengths, the hand moving in each until `moves` of them have passed. */
function run(frames, moves = frames.length) {
  const tally = makeTally(0);
  let at = 0,
    goes = true;
  for (const [i, ms] of frames.entries()) {
    if (i < moves) tally.sign(at + ms / 2);
    at += ms;
    goes = tally.frame(at);
    if (!goes) break;
  }
  return { ...tally.t, goes };
}
const many = (n, ms) => Array.from({ length: n }, () => ms);
const sum = (t) => ({ ...t, layout: 0, code: 0, told: true });

test('only frames while the hand moves count, and a rest ends the move', () => {
  const t = run([...many(100, 16), ...many(100, 16)], 100);
  assert.equal(t.goes, false);
  assert.ok(t.ms >= 1600 && t.ms < 1800, `${t.ms}`);
  assert.equal(run([16, 16, 9000]).goes, null, 'a page that was put away');
});

test('choppy is half the time in frames over 40 ms: not one hitch, nor an iPad that saves power', () => {
  assert.equal(judge(sum(run(many(80, 50)))).choppy, true);
  assert.equal(Math.round(judge(sum(run(many(80, 50)))).fps), 20);
  assert.equal(judge(sum(run(many(80, 33.4)))).choppy, false);
  assert.equal(judge(sum(run([...many(120, 16.7), 400]))).choppy, false);
  assert.equal(judge(sum(run([...many(60, 16.7), ...many(5, 300)]))).choppy, true, 'smooth for a second, then stuck');
  assert.equal(judge(sum(run(many(10, 50)))), null, 'too short to say');
});

test('what a move was is told by the camera, also when the view came back to where it began', () => {
  const c = { x: 0, y: 0, scale: 1 };
  assert.equal(kindOf(c, { x: 40, y: 9, scale: 1.2 }), 'zoom');
  assert.equal(kindOf(c, { ...c, x: 40 }), 'pan');
  assert.equal(kindOf(c, { ...c }), '');
  assert.equal(kindOf(c, { ...c }, 'pan'), 'pan');
  assert.equal(kindOf(c, { ...c, scale: 1.2 }, 'pan'), 'zoom', 'two fingers move the view as they zoom');
  assert.equal(kindOf({}, undefined), '');
});

test('layout that code asked for counts as layout, and what a browser doesn’t tell stays unsaid', () => {
  const script = { duration: 50, forcedStyleAndLayoutDuration: 30 };
  assert.deepEqual(costOf([{ startTime: 100, duration: 90, styleAndLayoutStart: 150, scripts: [script] }]), {
    layout: 70,
    code: 20,
  });
  assert.deepEqual(costOf([{ startTime: 0, duration: 60, styleAndLayoutStart: 0, scripts: [] }]), {
    layout: 0,
    code: 0,
  });
  const t = { ms: 2000, seen: 1e5, late: 2000, longest: 50, layout: 1000, code: 200 };
  assert.deepEqual([judge({ ...t, told: true }).layout, judge({ ...t, told: false }).layout], [500, null]);
});
