import { test } from 'node:test';
import assert from 'node:assert/strict';
import { heldAt, scaleOf, setText, typedNumber } from '../../desk/shared/kit.js';
import { KNOBS, says } from '../../desk/sound/synth-rules.js';
import { sliderOf, typedKnob } from '../../desk/sound/synth-sliders.js';
import { framePage } from '../../src/custom/made.js';

const near = (a, b, by = 1e-9) => assert.ok(Math.abs(a - b) <= by, `${a} is not ${b}`);

test('a scale goes from its low end to its high one, and back again', () => {
  for (const [low, high, how] of [
    [0, 10, 'linear'],
    [-24, 36, 'linear'],
    [20, 20_000, 'log'],
    [-60, 6, 1.4],
  ]) {
    const s = scaleOf(low, high, how);
    near(s.at(low), 0);
    near(s.at(high), 1);
    near(s.of(0), low, 1e-6);
    near(s.of(1), high, 1e-6);
    for (const p of [0.1, 0.37, 0.5, 0.9]) near(s.at(s.of(p)), p, 1e-6);
  }
  near(scaleOf(20, 20_000, 'log').of(1 / 3), 200, 1e-6);
  assert.ok(scaleOf(-60, 6, 1.4).at(-27) < 0.5, 'above 1, the upper end has more room');
});
test('a figure that moves keeps its words in place and only changes them', () => {
  // A stand-in for an element with one text in it, which counts how often its content is replaced.
  const node = (words) => ({
    replaced: 0,
    firstChild: words === null ? null : { nodeType: 3, data: words },
    get textContent() {
      return this.firstChild?.data ?? '';
    },
    set textContent(t) {
      this.replaced++;
      this.firstChild = { nodeType: 3, data: t };
    },
  });
  const full = node('0.41'),
    words = full.firstChild;
  setText(full, '0.42');
  assert.equal(words.data, '0.42');
  assert.equal(full.replaced, 0);
  const empty = node(null);
  setText(empty, '');
  assert.equal(empty.replaced, 0, 'nothing to show, nothing to do');
  setText(empty, '1');
  setText(empty, '2');
  assert.deepEqual([empty.textContent, empty.replaced], ['2', 1]);
  const mixed = node('a');
  mixed.firstChild.nextSibling = {};
  setText(mixed, 'b');
  assert.equal(mixed.textContent, 'b');
  assert.equal(mixed.replaced, 1);
});
test('a number is found in what somebody types', () => {
  for (const [text, n] of [
    ['12', 12],
    ['−3,7 dB', -3.7],
    ['-0.5', -0.5],
    ['+6', 6],
    ['1.2k', 1200],
    ['1.4 kHz', 1400],
    [' 45% ', 45],
    ['30 left', 30],
  ])
    near(typedNumber(text), n);
  for (const text of ['', 'loud', '-']) assert.ok(!Number.isFinite(typedNumber(text)), text);
});
test('the nearest point holds it, and only when it’s near', () => {
  assert.equal(heldAt(0.51, [0, 0.5, 1], 0.03), 0.5);
  assert.equal(heldAt(0.6, [0, 0.5, 1], 0.03), null);
  assert.equal(heldAt(0.52, [0.5, 0.53], 0.05), 0.53);
  assert.equal(heldAt(0.5, [], 1), null);
});
test('a synth’s setting can be typed the way it reads', () => {
  const read = (app, name, text, more) => {
    const p = { app, ...more };
    return says(p, name, typedKnob(p, name, text));
  };
  assert.equal(read('tone', 'cutoff', '800'), '800 Hz');
  assert.equal(read('tone', 'cutoff', '1.2k'), '1.2 kHz');
  assert.equal(read('osc', 'tune', '-3'), '−3.0');
  assert.equal(read('env', 'attack', '200'), '200 ms');
  assert.equal(read('env', 'attack', '1.1 s'), '1.1 s');
  assert.equal(read('osc', 'tune', '2 Hz', { octave: 'slow' }), '2.0 Hz');
  assert.equal(typedKnob({ app: 'volume' }, 'level', '0'), 0);
  assert.equal(typedKnob({ app: 'volume' }, 'level', '100%'), 1);
  assert.ok(Number.isNaN(typedKnob({ app: 'volume' }, 'level', 'loud')));
  for (const [app, all] of Object.entries(KNOBS))
    for (const [name, start] of Object.entries(all)) {
      const p = { app };
      assert.equal(says(p, name, typedKnob(p, name, says(p, name, start))), says(p, name, start), `${app} ${name}`);
    }
});
test('the marks of a synth’s slider stand where their numbers are', () => {
  for (const [app, name] of [
    ['osc', 'tune'],
    ['tone', 'cutoff'],
  ])
    for (const [k, text] of sliderOf({ app }, name).marks)
      near(typedNumber(says({ app }, name, k)), typedNumber(text), 0.01);
  assert.equal(sliderOf({ app: 'osc', octave: 'slow' }, 'tune').marks, undefined, 'a slow wave’s tune is a speed');
});
test('a custom card has the slider, and the name stays free for its own', () => {
  assert.match(framePage('<p>x</p>'), /function makeSlider/);
  assert.doesNotMatch(framePage('<p>x</p>'), /const { drawChart, [^}]*\} = \{\}/);
  for (const [, code] of framePage('<p>x</p>').matchAll(/<script>([\s\S]*?)<\/script>/g))
    assert.doesNotThrow(() => new Function(code));
});
