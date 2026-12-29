// A Slider's label, unit, step, stand and look: what the board keeps of them, and what an agent may set.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dialOf, keepDials, resized, roomFor, stepOf, wordsOf } from '../../desk/cards/dial-rules.js';
import { boardOf, savedOf } from '../../desk/basics/open-kinds.js';
import { migrate } from '../../desk/boards/layout.js';
import { makeSliderSet } from '../../src/custom/slider-set.js';

const slider = (dial, more) => ({
  id: 's',
  app: 'slider',
  x: 0,
  y: 0,
  w: 288,
  h: 168,
  ...more,
  ...(dial ? { dial } : {}),
});

test('only what was set is kept, and nothing that isn’t one line', () => {
  assert.equal(dialOf(slider()), undefined);
  assert.equal(dialOf(slider({ label: ' ', step: -1, look: 'line', upright: 'yes', more: 1 })), undefined);
  assert.deepEqual(dialOf(slider({ label: 'a\n\u202eb', unit: 'x'.repeat(50), look: 'filled' })), {
    label: 'a b',
    unit: 'x'.repeat(12),
    look: 'filled',
  });
  assert.equal(dialOf(slider({ look: 'constructor' })), undefined);
  const kept = (pane) => migrate({ version: 86, panes: [pane], cables: [] }).panes[0].dial;
  assert.deepEqual(kept(slider({ label: 'Tide', junk: 1 })), { label: 'Tide' });
  assert.equal(kept({ ...slider({ label: 'Tide' }), app: 'scope' }), undefined);
});

test('the card’s code gets them by name, and the board keeps them together', () => {
  const p = slider({ label: 'Tide', upright: true }, { value: 0.2 }),
    saved = savedOf(p);
  assert.deepEqual([saved.label, saved.upright, saved.look, saved.value], ['Tide', true, 'line', 0.2]);
  assert.deepEqual(dialOf({ app: 'slider', ...boardOf('slider', saved) }), p.dial);
  assert.equal(boardOf('slider', { ...saved, label: '', upright: false }).dial, undefined);
});

test('a step that doesn’t fit between the ends isn’t used, and a number has its unit', () => {
  assert.equal(stepOf(slider({ step: 0.25 })), 0.25);
  assert.equal(stepOf(slider({ step: 5 })), 0.01);
  assert.equal(wordsOf(slider({ step: 0.5, unit: 'dB' }, { low: -12, high: 12 }))(-3), '−3.0 dB');
  assert.equal(wordsOf(slider({ unit: '%' }, { low: 0, high: 100 }))(40), '40%');
});

test('a card gets the room its look needs, and keeps a size somebody chose', () => {
  const tall = { upright: true };
  assert.deepEqual(resized({ w: 288, h: 168 }, undefined, tall), roomFor(tall));
  assert.deepEqual(resized({ w: 240, h: 336 }, tall, undefined), { w: 288, h: 168 });
  assert.deepEqual(resized({ w: 480, h: 400 }, undefined, { label: 'a' }), { w: 480, h: 400 });
  assert.deepEqual(resized({ w: 200, h: 100 }, { label: 'a' }, { label: 'a' }), { w: 200, h: 100 });
});

test('a page from before them doesn’t take them off the board', () => {
  const sent = { panes: [slider()] };
  assert.deepEqual(keepDials(sent, { panes: [slider({ label: 'Tide' })] }).panes[0].dial, { label: 'Tide' });
});

test('an agent sets how it reads and looks, and not its value or its ends', () => {
  class No extends Error {}
  const layout = { panes: [slider({ label: 'Tide' }, { value: 0.4 })] };
  let locked = null;
  const desk = {
      locks: { agent: () => locked },
      change: (e, id, fn) => (fn(layout), { status: 200 }),
    },
    set = (settings, more) =>
      makeSliderSet({ desk, No })('a', { id: 'b', name: 'B' }, layout.panes[0], {
        board: 'b',
        card: 's',
        settings,
        ...more,
      });
  assert.deepEqual(set({ unit: 'm', upright: true }).settings, { label: 'Tide', unit: 'm', upright: true });
  assert.deepEqual([layout.panes[0].w, layout.panes[0].value], [240, 0.4]);
  for (const bad of [
    {},
    { value: 1 },
    { low: 3 },
    { step: 7 },
    { look: 'round' },
    { label: 'a\nb' },
    { other: 1 },
    null,
  ])
    assert.throws(() => set(bad), No, JSON.stringify(bad));
  assert.throws(() => set({ unit: 'm' }, { name: 'x' }), No);
  locked = { error: 'Locked.' };
  assert.throws(() => set({ unit: 'm' }), /Locked/);
});
