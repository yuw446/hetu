// Undo for one card (desk/boards/card-undo.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  historyOf,
  onlyOf,
  saidIn,
  savedBack,
  savedOf,
  settingOf,
  shownAs,
  sinceOf,
} from '../../desk/boards/card-undo.js';
import { makeSteps } from '../../desk/boards/undo.js';

test('what a card saved goes back value by value, and again', () => {
  const was = { speed: 1, look: { hue: 3, on: true }, lamps: [{ x: 1 }, { x: 2 }], gone: 'a' },
    now = { speed: 2, look: { hue: 3, on: false }, lamps: [{ x: 1 }, { x: 5 }], fresh: [1] },
    words = savedOf(was, now);
  assert.equal(Object.keys(words).length, 5);
  const back = savedBack(words, now);
  assert.deepEqual(back.state, was);
  assert.equal(back.kept, 0);
  assert.deepEqual(savedBack(back.words, was).state, now);
});
test('what is different by now stays', () => {
  const words = savedOf({ a: 1, b: 1 }, { a: 2, b: 2 });
  const back = savedBack(words, { a: 2, b: 7, c: 1 });
  assert.deepEqual([back.state, back.kept], [{ a: 1, b: 7, c: 1 }, 1]);
  assert.deepEqual(savedBack(back.words, back.state).state, { a: 2, b: 7, c: 1 });
  assert.equal(savedBack(words, { a: 3, b: 3 }), null);
  assert.equal(savedBack(words, null), null);
  assert.equal(savedBack(savedOf({ l: [1, 2] }, { l: [1, 3] }), { l: [1] }), null);
});
test('the first save, a list that grew and a long text', () => {
  assert.deepEqual(savedBack(savedOf(null, { a: 1 }), { a: 1 }).state, null);
  assert.deepEqual(savedBack(savedOf({ l: [1] }, { l: [1, 2] }), { l: [1, 2] }).state, { l: [1] });
  const long = 'word '.repeat(30_000),
    words = savedOf({ t: long }, { t: `${long}more` });
  assert.ok(JSON.stringify(words).length < 200);
  assert.equal(savedBack(words, { t: `${long}more` }).state.t, long);
  assert.equal(savedOf({ t: '' }, { t: long }), null, 'too much for a step');
  assert.equal(savedOf({ a: 1 }, { a: 1 }), null);
});
test('a name out of a card’s data can’t reach what isn’t its data', () => {
  const was = JSON.parse('{"__proto__":{"x":1}}'),
    now = JSON.parse('{"__proto__":{"x":2}}'),
    back = savedBack(savedOf(was, now), now);
  assert.equal(JSON.stringify(back.state), JSON.stringify(was));
  assert.equal({}.x, undefined);
  assert.equal(savedBack(savedOf(was, now), {}), null);
});
test('a step is called by its setting when it’s one', () => {
  assert.equal(settingOf(savedOf({ speed: 1 }, { speed: 2 })), 'speed');
  assert.equal(settingOf(savedOf({ a: { x: 1, y: 1 } }, { a: { x: 2, y: 2 } })), 'a');
  assert.equal(settingOf(savedOf({ a: 1, b: 1 }, { a: 2, b: 2 })), '');
});

const card = (id, more = {}) => ({ id, app: 'wave', x: 0, y: 0, w: 300, h: 200, ...more }),
  board = (panes) => ({ id: 'b', name: 'B', layout: { panes, cables: [], deck: panes.map((p) => p.id) } });
test('a card takes back its own newest step, and the board’s list has it no more', async () => {
  let at = 0;
  const steps = makeSteps({ now: () => (at += 10_000) }),
    here = new Set(['b']),
    does = async (panes, says) => {
      await new Promise((go) => setTimeout(go, 2)); // what one press does is one step
      steps.pressed();
      steps.note([board(panes)], () => says);
    },
    of = (id) => steps.top(here, false, (s) => onlyOf(s, id));
  steps.know(board([card('one'), card('two')]));
  await does([card('one', { value: 0.2 }), card('two')], 'set one');
  await does([card('one', { value: 0.2 }), card('two', { value: 0.4 })], 'set two');
  await does([card('one', { value: 0.2, x: 48 }), card('two', { value: 0.4 })], 'moved one');
  assert.equal(of('one').says, 'set one');
  assert.equal(of('two').says, 'set two');
  steps.took(of('one'), { ...of('one') });
  assert.equal(of('one'), null);
  assert.equal(steps.top(here).says, 'moved one');
  assert.equal(steps.top(here, true, (s) => onlyOf(s, 'one')).says, 'set one');
  assert.equal(
    steps.top(here, true, (s) => onlyOf(s, 'two')),
    null,
  );
});
test('one drag is one step, however long they hold it', () => {
  let at = 0;
  const steps = makeSteps({ now: () => at }),
    about = { board: 'b', card: 'c', kind: 'saved' },
    keep = (a, b) => (savedOf(a, b) ? { words: savedOf(a, b) } : null),
    here = new Set(['b']);
  const save = (was, now, held) => steps.wrote(about, { v: was }, { v: now }, 'x', { typing: true, held, keep });
  steps.pressed();
  save(1, 2, true);
  at = 60_000;
  save(2, 3, true);
  const s = steps.top(here);
  assert.deepEqual(savedBack(s.words.words, { v: 3 }).state, { v: 1 });
  at = 120_000;
  save(3, 4, false);
  assert.notEqual(steps.top(here), s);
  steps.unsaved('other');
  assert.ok(steps.top(here));
  steps.unsaved('c');
  assert.equal(steps.top(here), null, 'deleted with what it saved');
});
test('steps of a sensitive card stay on the page, and signing out drops all', () => {
  let text = null,
    secret = false;
  const kept = { get: () => text, set: (t) => (text = t) },
    make = () => makeSteps({ keep: kept, hides: (id) => secret && id === 'one' }),
    steps = make(),
    here = new Set(['b']),
    write = (card, was, now) =>
      steps.wrote({ board: 'b', card, kind: 'saved' }, { v: was }, { v: now }, card, {
        keep: (a, b) => ({ words: savedOf(a, b) }),
      });
  write('two', 1, 2);
  write('one', 'before', 'hush');
  assert.match(text, /hush/);
  secret = true;
  steps.save();
  assert.doesNotMatch(text, /hush/);
  assert.equal(steps.top(here).says, 'one');
  assert.equal(make().top(here).says, 'two');
  steps.clear();
  assert.equal(steps.top(here), null);
  assert.equal(make().top(here), null);
});

test('a card’s history is one list: what was taken back, what it has now, and what was before', () => {
  const [a, b, c, d] = ['a', 'b', 'c', 'd'].map((says) => ({ says }));
  const rows = historyOf([b, a], [c, d]).map((r) => [r.step?.says || 'start', r.now, r.again, r.to?.says || '']);
  assert.deepEqual(rows, [
    ['d', false, true, 'd'],
    ['c', false, true, 'c'],
    ['b', true, false, ''],
    ['a', false, false, 'b'],
    ['start', false, false, 'a'],
  ]);
  assert.deepEqual(
    historyOf([], [a]).map((r) => [r.step?.says || 'start', r.now]),
    [
      ['a', false],
      ['start', true],
    ],
  );
});
test('a step in its own card’s history says what the setting became', () => {
  const saved = (was, now, says) => {
    const words = savedOf(was, now);
    return { says, parts: [], words: { kind: 'saved', words, ...shownAs(was, now, words) } };
  };
  const speed = saved({ speed: 0.5 }, { speed: 0.91234 }, 'changed “Speed” in “Glow lamp”');
  assert.equal(saidIn(speed, false), 'Changed “Speed” to 0.912');
  assert.equal(saidIn(saved({ on: false }, { on: true }, 'changed “Lamp”'), false), 'Changed it to on');
  assert.equal(saidIn(saved({ a: 1, b: 1 }, { a: 2, b: 2 }, 'changed “Lamp”'), false), 'Changed it');
  assert.equal(saidIn(saved({ t: '' }, { t: 'word '.repeat(9) }, 'changed “Lamp”'), false), 'Changed it');
  assert.equal(saidIn(saved({ t: '' }, { t: 'a\u202Eb' }, 'changed “Lamp”'), false), 'Changed it');
  assert.equal(saidIn({ says: 'wrote in “A “good” note”', parts: [], words: {} }, false), 'Wrote in it');
  const wave = { says: 'changed “Wave”', parts: [{ d: { set: [{ id: 'w', f: [['value', 0.5, 0.8]] }] } }] };
  assert.equal(saidIn(wave, false), 'Changed it to 0.8');
  assert.equal(saidIn(wave, true), 'Changed it to 0.5', 'taken back, it holds the way there the other way round');
  assert.deepEqual(
    [2, 40, 200, 8000].map((s) => sinceOf(s * 1000)),
    ['just now', '40 s ago', '3 min ago', '2 h ago'],
  );
});
test('a step keeps when it was done, however often it goes back and forth', () => {
  let at = 1000;
  const steps = makeSteps({ now: () => at }),
    here = new Set(['b']);
  steps.wrote({ board: 'b', card: 'x', kind: 'saved' }, 1, 2, 'changed “X”');
  const [one] = steps.list(here, false);
  at = 5000;
  steps.took(one, { ...one });
  assert.deepEqual([steps.list(here, false).length, steps.list(here, true)[0].when], [0, 1000]);
  at = 9000;
  steps.took(steps.list(here, true)[0], { ...one, when: 1000 });
  assert.equal(steps.list(here, false)[0].when, 1000);
});
