import { test } from 'node:test';
import assert from 'node:assert/strict';
import { reachTo, readValue, turnedAxes } from '../../desk/guide/view3d.js';
import { framePage } from '../../src/custom/made.js';

const close = (a, b, why) => a.forEach((n, i) => assert.ok(Math.abs(n - b[i]) < 1e-3, `${why}: ${a} for ${b}`));
/** A camera at `eye` in which far things are smaller, looking along y. */
const far = ([x, y, z]) => [300 + (400 * x) / (y + 6), 200 - (400 * (z - 1)) / (y + 6)];
/** One that shows every metre as long, from the side and above. */
const straight = ([x, y, z]) => [300 + 80 * (0.85 * x - 0.53 * y), 200 - 80 * (-0.25 * x - 0.4 * y + 0.88 * z)];

test('a handle goes where the finger is, in a straight view and in one with a far end', () => {
  for (const [name, to] of Object.entries({ far, straight })) {
    for (const s of [0.05, 0.8, -1.7])
      close(reachTo(to, [0, 0, 0.5], [[1, 0, 0]], to([s, 0, 0.5])), [s], `${name}, one way`);
    close(
      reachTo(
        to,
        [0.2, 0, 0],
        [
          [1, 0, 0],
          [0, 1, 0],
        ],
        to([1.4, 0.7, 0]),
      ),
      [1.2, 0.7],
      `${name}, over the floor`,
    );
  }
});
test('a direction that points straight at you moves nothing, rather than to nowhere', () => {
  const plan = ([x, y]) => [x * 50, y * 50];
  assert.deepEqual(reachTo(plan, [1, 1, 1], [[0, 0, 1]], [900, 20]), [0]);
  assert.deepEqual(
    reachTo(
      plan,
      [1, 1, 1],
      [
        [0, 0, 1],
        [1, 0, 0],
      ],
      [900, 20],
    ),
    [0, 0],
  );
});
test('typed values are read with their units, and nothing else is', () => {
  for (const [text, n] of [
    ['0.25', 0.25],
    ['25 cm', 0.25],
    ['-10 mm', -0.01],
    ['1,5', 1.5],
    ['\u22122 m', -2],
    ['.5', 0.5],
    ['45°', null],
    ['two', null],
    ['', null],
    ['1.2.3', null],
  ])
    assert.equal(readValue(text), n, text);
  assert.equal(readValue('45°', true), 45);
  assert.equal(readValue('-30', true), -30);
  assert.equal(readValue('3 cm', true), null);
});
test('what is turned keeps its three directions square', () => {
  const [a, b, up] = turnedAxes(90);
  close(a, [0, 1, 0], 'a');
  close(b, [-1, 0, 0], 'b');
  assert.deepEqual(up, [0, 0, 1]);
});
test('only a card that is in 3D gets the code for it, and its lines are still counted right', () => {
  const lines = (page) => +/const LINES = (\d+);/.exec(page)[1],
    flat = framePage('<p>x</p>'),
    deep = framePage('<p>x</p><script>hetu.space(box, {})</script>');
  assert.match(flat, /const SPACE = null;/);
  assert.doesNotMatch(deep, /const SPACE = null;/);
  for (const page of [flat, deep]) {
    assert.equal(
      page.split('\n').findIndex((l) => l.startsWith('<p>x</p>')),
      lines(page),
    );
    for (const [, code] of page.matchAll(/<script>([\s\S]*?)<\/script>/g))
      assert.doesNotThrow(() => new Function(code));
  }
  assert.match(
    framePage('<p>hetu.space</p>', 'page'),
    /const SPACE = null;/,
    'a page of someone else’s has a look of its own',
  );
});
