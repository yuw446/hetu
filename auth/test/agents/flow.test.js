import test from 'node:test';
import assert from 'node:assert/strict';
import { cutAt, makeFlow } from '../../desk/agents/flow.js';

/** A flow on a clock of its own. to(ms): lets time go by, drawing again when it asks, and gives each { at, text, on } it drew. */
function world(still = false) {
  let at = 0,
    timer = null,
    now = ['', false, undefined];
  const drawn = [],
    draw = () => drawn.push({ at, ...flow(...now) }),
    flow = makeFlow(draw, {
      now: () => at,
      later: (f, ms) => {
        timer = { f, at: at + ms };
        return 1;
      },
      still: () => still,
    });
  return {
    has(text, writing, run) {
      now = [text, writing, run];
      draw();
      return drawn.at(-1);
    },
    to(ms) {
      const from = drawn.length;
      while (timer && timer.at <= ms) {
        const { f } = timer;
        at = timer.at;
        timer = null;
        f();
      }
      at = ms;
      return drawn.slice(from);
    },
  };
}
const words = (n) => Array.from({ length: n }, (_, i) => `word${i % 10}`).join(' ');

test('a block is laid out over the time until the next one, a few words at a time', () => {
  const w = world(),
    text = words(40);
  w.has(text, true, 'r1');
  const steps = w.to(400);
  assert.ok(steps.length >= 8, 'in several steps');
  for (const [i, s] of steps.entries()) {
    assert.ok(
      text.startsWith(s.text) && /(^|\w)$/.test(s.text) && !/^\w/.test(text.slice(s.text.length)),
      'whole words',
    );
    if (i) assert.ok(s.text.length - steps[i - 1].text.length < 60, 'no big jump');
  }
  assert.equal(steps.at(-1).text, text);
  assert.deepEqual(w.to(2000), [], 'and then nothing is drawn until more comes');
});

test('what is left when the AI is done still flows in, and soon ends', () => {
  const w = world(),
    text = words(20);
  w.has('word0', true, 'r1');
  w.to(150);
  const first = w.has(text, false);
  assert.ok(first.on && first.text.length < text.length);
  const end = w.to(700).at(-1);
  assert.deepEqual([end.text, end.on], [text, false]);
  assert.ok(end.at <= 600);
});

test('another text is just there: the last answer after a stop, one that never came in pieces, and with nothing to move', () => {
  const w = world();
  assert.deepEqual(w.has(words(30), false).on, false);
  w.has(words(30), true, 'r1');
  w.to(100);
  const back = w.has('The last answer.', false);
  assert.deepEqual([back.text, back.on], ['The last answer.', false]);
  assert.equal(world(true).has(words(30), true, 'r1').text, words(30));
});

test('a new run begins from its first word, also with the same words', () => {
  const w = world(),
    text = words(30);
  w.has(text, true, 'r1');
  w.to(1000);
  assert.ok(w.has(text, true, 'r2').text.length < 10);
});

test('it cuts at words, and inside a long one only between characters', () => {
  assert.equal(cutAt('one two', 1), 3);
  assert.equal(cutAt('one two', 5), 7);
  const long = '春'.repeat(40);
  assert.equal(cutAt(long, 7), 7);
  const moon = '🌕'.repeat(30);
  assert.equal(cutAt(moon, 7) % 2, 0);
});
