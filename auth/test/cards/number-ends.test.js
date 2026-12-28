// How far a number goes: the Min and Max of a Slider and a Range card, and what an inlet takes of it.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  limitsOf,
  middleOf,
  ranged,
  sliderAt,
  statedEnds,
  stepOver,
  withLimit,
  wordsOver,
} from '../../desk/cards/number-rules.js';
import { makeEnds } from '../../desk/cords/number-ends.js';
import { madePorts } from '../../desk/cords/patch.js';
import { readSchema } from '../../desk/custom/schema.js';
import { LAYOUT_VERSION, migrate } from '../../desk/boards/layout.js';
import { setsOf } from '../../src/custom/kinds.js';

const slider = (more) => ({ id: 's', app: 'slider', ...more }),
  range = (more) => ({ id: 'r', app: 'range', ...more });

test('a Slider and a Range card go from 0 to 1 until somebody types other ends, below zero too', () => {
  assert.deepEqual(limitsOf(slider()), { low: 0, high: 1 });
  assert.deepEqual(limitsOf(slider({ low: -12, high: 12 })), { low: -12, high: 12 });
  assert.deepEqual(limitsOf(slider({ low: 3, high: 3 })), { low: 0, high: 1 }, 'a slider has some way to go');
  assert.deepEqual(limitsOf(range({ low: -1e9, high: NaN })), { low: -1e6, high: 0 });
  assert.equal(sliderAt(slider({ low: -12, high: 12 })), 0);
  assert.equal(sliderAt(slider({ low: -12, high: 12, value: 40 })), 12);
  assert.equal(middleOf({ low: 20, high: 100 }), 60);
});

test('one end pushed past the other: a Slider keeps its length, a Range card takes the other along', () => {
  assert.deepEqual(withLimit(slider(), 'low', 5), { low: 5, high: 6 });
  assert.deepEqual(withLimit(slider({ low: -12, high: 12 }), 'high', -20), { low: -44, high: -20 });
  assert.deepEqual(withLimit(range(), 'low', 5), { low: 5, high: 5 });
  assert.deepEqual(withLimit(range(), 'high', -2), { low: -2, high: -2 });
});

test('its steps and its words fit how far it goes', () => {
  const ends = [
    [0, 1, 0.01, 0.4, '0.40'],
    [-12, 12, 0.1, -4.5, '−4.5'],
    [0, 100, 1, 37, '37'],
    [-12, 12, 0.1, -0.004, '0.00'],
  ];
  for (const [low, high, step, n, words] of ends) {
    assert.equal(stepOver({ low, high }), step);
    assert.equal(wordsOver({ low, high })(n), words);
  }
});

test('a Range card reads 0 to 1, or the scale of a card that goes beyond', () => {
  const wide = { low: -12, high: 12 };
  assert.equal(ranged(0.5, range(wide)), 0);
  assert.equal(ranged(-12, range(), wide), 0);
  assert.equal(ranged(6, range({ flip: true }), wide), 0.25);
  // As it was before: a Range card after another one stays on the same scale.
  assert.equal(ranged(0.4, range(), { low: 0.4, high: 0.6 }), 0.4);
});

const desk = (panes, cables, gives = {}) => {
  const said = [],
    ends = makeEnds({
      cordInto: (id, port) => cables.find((c) => c.to === id && c.in === port),
      cordsFrom: (id) => cables.filter((c) => c.from === id),
      pane: (id) => panes.find((p) => p.id === id),
      read: (id) => gives[id] ?? null,
      say: (c, words) => said.push(words(c.to)),
    });
  return { ends, said };
};
const cord = (from, to, into, out = 'level') => ({ from, out, to, in: into });

test('an inlet never gets more than it takes, however far a Slider goes', () => {
  const made = { id: 'm', app: 'made', ports: { in: [{ name: 'pitch', type: 'number', from: -5, to: 5 }], out: [] } },
    panes = [slider({ low: -12, high: 12 }), { id: 'f', app: 'filter' }, { id: 'c', app: 'scope' }, range(), made],
    cords = [cord('s', 'f', 'amount'), cord('s', 'c', 'level'), cord('c', 'r', 'level'), cord('s', 'm', 'pitch')];
  const { ends } = desk(panes, cords, { s: -9 });
  assert.equal(ends.number('f', 'amount'), 0);
  assert.equal(ends.number('c', 'level'), -9);
  assert.equal(ends.number('r', 'level'), -9, 'a Scope passes it on as it came');
  assert.deepEqual(ends.into('r', 'level'), { low: -12, high: 12 });
  assert.equal(ends.number('m', 'pitch'), -5);
  assert.equal(ends.number('f', 'video'), null);
});

test('Scopes in a circle, as only a stored board could have them, give nothing', () => {
  const { ends } = desk(
    [
      { id: 'a', app: 'scope' },
      { id: 'b', app: 'scope' },
    ],
    [cord('a', 'b', 'level'), cord('b', 'a', 'level')],
  );
  assert.equal(ends.number('a', 'level'), null);
  assert.deepEqual(ends.into('a', 'level'), { low: 0, high: 1 });
});

test('the desk says where a number stops, once for each cord', () => {
  const panes = [slider({ low: -12 }), { id: 'f', app: 'filter' }],
    { ends, said } = desk(panes, [cord('s', 'f', 'amount')]);
  const words = 'This gives −12 to 1, and Hue takes 0 to 1, so it stops at 0. A Range card in between fits it.';
  assert.equal(ends.told(cord('s', 'f', 'amount'), 'Hue'), words);
  ends.moved('s');
  panes[0].low = -13;
  ends.moved('s');
  assert.equal(said.length, 1);
  panes[0].low = 0;
  ends.moved('s');
  panes[0].low = -12;
  ends.moved('s');
  assert.equal(said.length, 2);
});

test('the ends are kept with the board, and a board from before goes on as it was', () => {
  const at = { x: 0, y: 0, w: 288, h: 168 },
    l = migrate({
      v: LAYOUT_VERSION,
      panes: [slider({ ...at, low: -12, high: 12, value: -4.5 }), { ...range(at), low: 20, high: 20000 }],
      cables: [],
    }),
    old = migrate({ v: LAYOUT_VERSION - 1, panes: [slider({ ...at, value: 0.3 })], cables: [] }).panes[0];
  assert.deepEqual([l.panes[0].low, l.panes[0].high, l.panes[0].value], [-12, 12, -4.5]);
  assert.deepEqual(limitsOf(l.panes[1]), { low: 20, high: 20000 });
  assert.deepEqual([old.low, old.high, old.value], [undefined, undefined, 0.3]);
});

test('a custom card’s number port can say how far it goes, and an agent hears what’s wrong with that', () => {
  const port = (p, side = 'in') => madePorts([{ name: 'pitch', label: 'Pitch', ...p }], side, readSchema);
  const { ports } = port({ type: 'number', from: -12, to: 12 });
  assert.deepEqual([ports[0].from, ports[0].to], [-12, 12]);
  for (const bad of [{ from: 1, to: 0 }, { from: 0 }, { from: '0', to: 1 }, { from: 0, to: 1e12 }])
    assert.ok(port({ type: 'number', ...bad }).problem, JSON.stringify(bad));
  assert.ok(port({ type: 'text', from: 0, to: 2 }).problem);
  assert.equal(statedEnds({ from: 0, to: Infinity }), null);
});

test('an agent sets the ends of a Slider and a Range card', () => {
  assert.deepEqual(setsOf('slider', { low: -12, high: 12, value: 3 }).set, { low: -12, high: 12, value: 3 });
  for (const bad of [{ low: 2 }, { low: -1, value: 3 }, { high: 1e9 }]) assert.ok(setsOf('slider', bad).why);
  assert.ok(setsOf('range', { low: -20, high: 20 }).set);
});
