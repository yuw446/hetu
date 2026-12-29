// The open cards' code has rules of its own, so that it can run anywhere. Here they're held against the desk's, which the stacks, agents and board files use.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { basic } from '../../src/basics/basics.js';
import { OPEN_KINDS } from '../../desk/basics/open-kinds.js';
import { SHAPES, period } from '../../desk/cards/numbers.js';
import { limitsOf, middleOf, ranged, sliderAt, stepOver, wordsOver } from '../../desk/cards/number-rules.js';
import { FILTERS, FIRST, filterOf } from '../../desk/video/filters.js';
import { stepOf, wordsOf } from '../../desk/cards/dial-rules.js';
import { portsOf } from '../../desk/cords/patch.js';

/** What a card's script calls names, as its first lines leave them. set: code to run after it. */
const inside = (kind, names, set = '') => {
  const node = new Proxy(function () {}, {
      get: (_, k) => (k === Symbol.iterator ? [][k].bind([]) : node),
      set: () => true,
      apply: () => node,
    }),
    page = { querySelector: () => node, querySelectorAll: () => [], createElement: () => node },
    hetu = { ready: { then() {} }, effects: () => node };
  return new Function('document', 'hetu', `${basic(kind).script}\n${set}\nreturn { ${names} };`)(page, hetu);
};

test('each open card has the sockets the desk gives it', () => {
  for (const kind of Object.keys(OPEN_KINDS)) {
    const { inlets = [], outlets = [] } = basic(kind),
      ports = portsOf({ app: kind }),
      plain = (list) => list.map((p) => `${p.name} ${p.type} ${!!p.single}`);
    assert.deepEqual([plain(inlets), plain(outlets)], [plain(ports.in), plain(ports.out)], kind);
  }
});

test('a Slider steps, reads and starts as the desk says', () => {
  for (const [low, high] of [
    [0, 1],
    [-12, 12],
    [0, 100],
    [3, 3.5],
    [-7, -2],
  ]) {
    const ends = { low, high },
      s = inside('slider', 'step, precise, middle', `low = ${low}; high = ${high};`);
    assert.equal(s.step(), stepOver(ends));
    assert.equal(s.middle(), middleOf(ends));
    assert.equal(s.middle(), sliderAt({ app: 'slider', ...ends }));
    for (const n of [low, high, (low + high) / 2, low + (high - low) / 3])
      assert.equal(s.precise(n), wordsOver(ends)(n));
  }
});

test('a Slider’s own step and unit read as the desk says', () => {
  for (const [low, high, step, unit] of [
    [0, 1, 0.25, ''],
    [-12, 12, 0.5, 'dB'],
    [0, 100, 1, '%'],
    [0.5, 3, 1, 'm'],
    [0, 1, 5, 'm'],
  ]) {
    const p = { app: 'slider', low, high, dial: { step, unit } },
      s = inside('slider', 'step, precise', `low = ${low}; high = ${high}; how.step = ${step}; how.unit = '${unit}';`);
    assert.equal(s.step(), stepOf(p));
    for (const n of [low, low + stepOf(p), high]) assert.equal(s.precise(n), wordsOf(p)(n));
  }
});

test('a Wave has the desk’s shapes and speeds', () => {
  const w = inside('wave', 'SHAPES, seconds');
  assert.deepEqual(Object.keys(w.SHAPES), Object.keys(SHAPES));
  for (let t = 0; t < 1; t += 0.01) {
    for (const k of Object.keys(SHAPES)) assert.equal(w.SHAPES[k].at(t), SHAPES[k].at(t));
    assert.equal(w.seconds(t), period(t));
  }
});

test('a Range gives what the desk says, for any limits and any number', () => {
  for (const p of [{}, { flip: true }, { low: -2, high: 8 }, { low: 0.4, high: 0.4 }, { low: 3, high: 9, flip: true }])
    for (const from of [
      { low: 0, high: 1 },
      { low: 0.2, high: 0.6 },
      { low: -12, high: 12 },
    ]) {
      const { low, high } = limitsOf(p),
        given = inside(
          'range',
          'fitted, place',
          `limits.low = ${low}; limits.high = ${high}; flip = ${!!p.flip};
           ends = ${from.low < 0 || from.high > 1} ? { from: ${from.low}, to: ${from.high} } : UNIT;`,
        );
      for (const n of [-20, -3, 0, 0.3, 1, 12])
        assert.ok(Math.abs(given.fitted(given.place(n)) - ranged(n, p, from)) < 1e-9, JSON.stringify([p, from, n]));
    }
});

test('the Filter card has the filters the desk knows by name', () => {
  const f = inside('filter', 'EFFECTS, FIRST');
  assert.equal(f.FIRST, FIRST);
  assert.deepEqual(
    Object.fromEntries(
      Object.entries(f.EFFECTS).map(([k, { label, start, glsl }]) => [
        k,
        { label, ...(start === undefined ? {} : { start }), ...(/\blast\(/.test(glsl) ? { remembers: true } : {}) },
      ]),
    ),
    FILTERS,
  );
  for (const { amount, start } of Object.values(f.EFFECTS)) assert.equal(amount === undefined, start === undefined);
  for (const saved of [
    null,
    { kind: 'none' },
    { kind: 'hue' },
    { kind: 'pixels', amount: 0.1 },
    { kind: 'blur', amount: 7 },
  ]) {
    const now = inside('filter', 'now', `take(${JSON.stringify(saved)}); const now = { kind, amount };`).now;
    assert.deepEqual(now, filterOf({ filter: saved }), JSON.stringify(saved));
  }
});
