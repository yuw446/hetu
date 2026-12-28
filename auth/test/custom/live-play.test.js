// What friends see of a card while its owner uses it (desk/custom/live-play.js): hetu.live on one page, hetu.follow on another.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MOST, PACE, between, makeLive } from '../../desk/custom/live-play.js';
import { framePage } from '../../src/custom/made.js';

/** One card's page: its clock is moved by hand, and what it posts is in out. */
function page(t, from = 0) {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const p = { at: from, out: [], wrong: [], frames: [] };
  let hear;
  p.live = makeLive({
    wire: { postMessage: (m) => p.out.push(structuredClone(m)), addEventListener: (_, fn) => (hear = fn) },
    say: (e) => p.wrong.push(e.message),
    problem: (x) => p.wrong.push(x),
    frame: (fn) => p.frames.push(fn),
    now: () => p.at,
  });
  p.hear = (data) => hear({ data });
  p.pass = (ms) => {
    p.at += ms;
    t.mock.timers.tick(ms);
  };
  p.draw = () => p.frames.splice(0).forEach((fn) => fn());
  return p;
}

test('nothing leaves the card before it’s watched, then the newest state, 30 times a second at most', (t) => {
  const p = page(t);
  p.live.live({ x: 1 });
  p.pass(500);
  assert.deepEqual(p.out, []);
  p.hear({ watched: true });
  assert.deepEqual(p.out, [{ live: [500, '{"x":1}', false] }], 'at once, though the card stands still');
  for (let i = 0; i < 60; i++) {
    p.live.live({ x: 2 + i }, { jump: i === 30 });
    p.pass(16);
  }
  p.pass(PACE);
  assert.ok(p.out.length > 15 && p.out.length <= 31, `${p.out.length} in a second`);
  assert.equal(p.out.at(-1).live[1], '{"x":61}', 'the last one too');
  assert.equal(p.out.filter((m) => m.live[2]).length, 1, 'a jump is said once');
  const had = p.out.length;
  p.live.live({ x: 61 });
  p.pass(100);
  assert.equal(p.out.length, had, 'the same again says nothing');
  p.live.live('x'.repeat(MOST));
  p.pass(100);
  p.hear({ watched: false });
  p.live.live({ x: 5 });
  p.pass(100);
  assert.equal(p.out.length, had);
  assert.equal(p.wrong.length, 1);
  assert.match(p.wrong[0], /hetu\.live: a state holds 1000 characters/);
});

test('a friend’s copy moves evenly between the states, whatever the two clocks say', (t) => {
  const p = page(t, 90_000),
    seen = [];
  p.live.follow((s) => seen.push(s));
  // It moves 1 to the right each ms on the owner's page, whose clock says 1000. Updates come every 100 ms, now and then late.
  let sent = 1000;
  for (let ms = 0; ms < 3000; ms += 10) {
    if (ms % 100 === (ms % 300 ? 0 : 40)) {
      const list = [];
      for (; sent <= 1000 + ms; sent += 33) list.push([sent, { x: sent, pose: 'run' }]);
      if (list.length) p.hear({ live: list });
    }
    p.draw();
    p.pass(10);
  }
  const steps = seen.slice(20).map((s, i, all) => (i ? s.x - all[i - 1].x : 10));
  assert.ok(steps.length > 200, `${steps.length} frames`);
  assert.ok(Math.min(...steps) >= 0 && Math.max(...steps) < 40, `${Math.min(...steps)} to ${Math.max(...steps)}`);
  assert.ok(steps.filter((x) => Math.abs(x - 10) < 1).length > steps.length * 0.9, 'nearly all of them even');
  assert.equal(seen.at(-1).pose, 'run');
});

test('a jump, a long pause and a card that began anew aren’t smoothed over', (t) => {
  const p = page(t, 5000),
    seen = [];
  p.live.follow((s) => seen.push(s.x));
  const run = (ms) => {
    for (let i = 0; i < ms; i += 10) {
      p.draw();
      p.pass(10);
    }
  };
  p.hear({
    live: [
      [0, { x: 0 }],
      [30, { x: 300 }, true],
    ],
  });
  run(500);
  p.hear({ live: [[500, { x: 900 }]] });
  run(400);
  assert.deepEqual([...new Set(seen)], [0, 300, 900]);
  p.hear({ live: [[90_000, { x: 5 }]] });
  run(400);
  p.hear({ live: [[12, { x: 7 }]] }); // its page began anew, and so did its clock
  run(400);
  assert.deepEqual([...new Set(seen)], [0, 300, 900, 5, 7]);
  assert.equal(p.frames.length, 0, 'at rest it draws nothing');
  const late = [];
  p.live.follow((s) => late.push(s.x));
  assert.deepEqual(late, [7], 'one who asks later hears at once');
  p.live.follow('draw');
  assert.deepEqual(p.wrong, ['hetu.follow takes a function.']);
});

test('numbers move at any depth, and the rest waits', () => {
  assert.deepEqual(between({ a: [0, { b: 2 }], c: 'x', d: true, e: 1 }, { a: [4, { b: 4 }], c: 'y', d: false }, 0.5), {
    a: [2, { b: 3 }],
    c: 'x',
    d: true,
    e: 1,
  });
  assert.deepEqual(between([1, 2], [1, 2, 3], 0.5), [1, 2]);
  assert.equal(between(null, { a: 1 }, 0.5), null);
  assert.equal(between(1, null, 0.5), 1);
});

test('every card’s page has it', () => {
  const page = framePage('<main class="card-root"></main>');
  assert.match(page, /function makeLive\(/);
  assert.doesNotMatch(page, /const LIVE = null;/);
});
