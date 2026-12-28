// Changes made in a copy of a board on a computer, joined with what changed on Hetu meanwhile (src/boards/joining-back.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EMPTY } from '../../src/boards/content.js';
import { joinBack, tableChanges } from '../../src/boards/joining-back.js';

const pane = (id, app, more = {}) => ({ id, app, x: 0, y: 0, w: 480, h: 384, ...more });
const layout = (panes, cables = []) => ({
  v: 9,
  camera: { x: 0, y: 0, scale: 1 },
  panes,
  cables,
  deck: panes.map((p) => p.id),
});
const has = (more) => ({ ...EMPTY, ...more });
/** panes: [as taken in, as left there, as it is here]. */
const join = ([was, now, here], cards = {}, content = {}, more = {}) =>
  joinBack({
    was: { name: 'B', layout: layout(was) },
    now: { name: 'B', layout: layout(now) },
    here: { name: 'B', layout: layout(here) },
    cards,
    of: (id) => content[id] || EMPTY,
    codeOf: () => 1,
    known: () => null,
    ...more,
  });
const ids = (r) => r.layout.panes.map((p) => p.id);
const kinds = (r) => r.notes.map((n) => n.kind);

test('a live timer stays on, and one that comes from there starts off', () => {
  const timer = pane('p-t', 'timer', { every: 5 }),
    r = join([[timer], [{ ...timer, x: 240 }, pane('p-n', 'timer', { every: 5, on: true })], [{ ...timer, on: true }]]);
  const [t, n] = ['p-t', 'p-n'].map((id) => r.layout.panes.find((p) => p.id === id));
  assert.equal(t.on, true);
  assert.equal(t.x, 240);
  assert.ok(!n.on);
});

test('a card closed on one side goes only when the other side left it alone', () => {
  const a = pane('p-a', 'ai'),
    n = pane('p-b', 'ai');
  assert.deepEqual(ids(join([[a, n], [n], [a, n]])), ['p-b']);
  const changed = { 'p-a': { was: has({ ask: 'old' }), now: EMPTY, code: 1 } };
  let r = join([[a, n], [n], [a, n]], changed, { 'p-a': has({ ask: 'new on Hetu' }) });
  assert.ok(ids(r).includes('p-a'));
  assert.deepEqual(kinds(r), ['stays']);
  r = join([[a, n], [a, n], [n]], { 'p-a': { was: has({ ask: 'old' }), now: has({ ask: 'mine' }), code: 1 } });
  assert.ok(ids(r).includes('p-a'));
  assert.deepEqual(kinds(r), ['back']);
  assert.deepEqual(ids(join([[a, n], [{ ...a, x: 48 }, n], [n]])), ['p-b'], 'only moved there, closed here');
});

test('a prompt changed on both sides: Hetu’s stays, and the other goes beside it', () => {
  const a = pane('p-a', 'ai'),
    c = { 'p-a': { was: has({ ask: 'old' }), now: has({ ask: 'offline' }), code: 1 } };
  let r = join([[a], [a], [a]], c, { 'p-a': has({ ask: 'old' }) });
  assert.deepEqual(r.puts, [{ card: 'p-a', ask: 'offline' }]);
  assert.deepEqual(r.beside, []);
  r = join([[a], [a], [a]], c, { 'p-a': has({ ask: 'on Hetu' }) });
  assert.deepEqual(r.puts, []);
  assert.equal(r.beside[0].ask, 'offline');
  assert.deepEqual(kinds(r), ['beside']);
  r = join([[a], [a], [a]], c, { 'p-a': has({ ask: 'offline' }) });
  assert.deepEqual([r.puts, r.beside, r.notes], [[], [], []], 'the same on both');
});

test('what a custom card saved goes beside when its code changed, and a hidden card gives only its prompt', () => {
  const a = pane('p-a', 'made', { made: 'a-0123456789abcdef' }),
    c = { 'p-a': { was: has({ state: '1' }), now: has({ state: '2', ask: 'q' }), code: 1 } },
    known = () => ({});
  let r = join([[a], [a], [a]], c, { 'p-a': has({ state: '1' }) }, { known, codeOf: () => 2 });
  assert.equal(r.beside[0].state, '2');
  r = join([[a], [a], [a]], c, { 'p-a': has({ state: '1' }) }, { known, hidden: new Set(['p-a']) });
  assert.deepEqual(r.puts, [{ card: 'p-a', ask: 'q' }]);
  r = join([[a], [a], [a]], c, { 'p-a': has({ state: '1' }) }, { known, rooms: new Set(['p-a']) });
  assert.deepEqual(kinds(r), ['left-room']);
});

test('a custom card whose code isn’t here is left out, and said', () => {
  const r = join([[], [pane('p-a', 'made', { made: 'a-0123456789abcdef' })], []]);
  assert.deepEqual(ids(r), []);
  assert.deepEqual(kinds(r), ['left-code']);
});

test('a card that is on another board by now stays there', () => {
  const a = pane('p-a', 'ai'),
    c = { 'p-a': { was: has({ ask: 'old' }), now: has({ ask: 'mine' }), code: 1 } },
    r = join([[a], [a], []], c, {}, { elsewhere: new Set(['p-a']) });
  assert.deepEqual([ids(r), r.puts, kinds(r)], [[], [], ['left-moved']]);
});

test('one setting changed on both sides stays as Hetu has it, and different ones join', () => {
  const t = pane('p-t', 'timer', { every: 5 });
  let r = join([[t], [{ ...t, every: 10 }], [{ ...t, every: 15 }]]);
  assert.equal(r.layout.panes[0].every, 15);
  assert.deepEqual([r.notes[0].key, r.notes[0].here, r.notes[0].there], ['every', 15, 10]);
  r = join([[t], [{ ...t, every: 10 }], [{ ...t, name: 'Tea' }]]);
  assert.equal(r.layout.panes[0].every, 10);
  assert.equal(r.layout.panes[0].name, 'Tea');
  assert.deepEqual(r.notes, []);
});

test('a table joins by cell', () => {
  const columns = [
      { id: 'c1', name: 'Name', kind: 'text' },
      { id: 'c2', name: 'Note', kind: 'text' },
    ],
    table = (rows, more = {}) => ({ columns, newest: false, rows, ...more }),
    was = table({ r1: { c1: 'a', c2: '' }, r2: { c1: 'b' }, r3: { c1: 'c' }, r4: { c1: 'd' } });
  const now = table({ r1: { c1: 'a', c2: 'there' }, r2: { c1: 'there' }, r5: { c1: 'new' }, r4: { c1: 'd', c2: 'x' } }),
    here = table({ r1: { c1: 'here', c2: '' }, r2: { c1: 'here' }, r3: { c1: 'c' } }),
    { changes, notes } = tableChanges(was, now, here, {});
  assert.deepEqual(changes.find((c) => c.put === 'r1').vals, { c2: 'there' });
  assert.ok(!changes.some((c) => c.put === 'r2'));
  assert.ok(changes.some((c) => c.put === 'r5' && c.fresh));
  assert.ok(changes.some((c) => c.back === 'r4'));
  assert.ok(changes.some((c) => c.drop === 'r3'));
  assert.deepEqual(notes.map((n) => n.kind).sort(), ['both', 'row-back']);
  const kept = tableChanges(was, table({}), table({ r1: { c1: 'here' } }), {});
  assert.deepEqual(kept.changes, []);
  assert.deepEqual(
    kept.notes.map((n) => n.kind),
    ['row-stays'],
  );
});
