// Touch and light: what a message may be, the traffic along the cords, and where they may go round in a circle.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeSignals, safeLight, safeTouch, MAX_POINTS } from '../../desk/cords/signals.js';
import { circles, madePorts, portsOf, refusal, wild } from '../../desk/cords/patch.js';
import { keepLook, migrate, LAYOUT_VERSION } from '../../desk/boards/layout.js';
import {
  ahead,
  changesRows,
  feeders,
  keepsRows,
  leadsTo,
  readsFrom,
  setsOff,
  textFrom,
} from '../../desk/agents/uses.js';
import { flow, nextInLine, setOff, upstream } from '../../desk/cords/patch.js';
import { gathering } from '../../desk/custom/tryout-gave.js';
import { stepsOf } from '../../src/custom/tryout-steps.js';

test('light and touch are made safe, and anything else is refused', () => {
  assert.deepEqual(safeLight({ points: [{ at: 0.5, level: 2, cct: 2700, code: '<b>' }], fade: -1, hold: 5, more: 1 }), {
    v: 1,
    bar: 0,
    points: [{ at: 0.5, level: 1, cct: 2700 }],
    fade: 0,
    bend: 0,
    age: 0,
    hold: 5,
  });
  assert.deepEqual(
    safeLight({ bar: 2, points: [{ level: 0.25, xy: [0.3, 0.4], cct: 3000 }] }),
    { v: 1, bar: 2, points: [{ level: 0.25, xy: [0.3, 0.4] }], fade: 0, bend: 0, age: 0 },
    'a color goes before a white',
  );
  assert.equal(
    safeLight({ points: [{ level: 1 / 65535 }] }).points[0].level,
    0.0000153,
    'fine enough for the lowest step of 16 bits',
  );
  for (const bad of [
    null,
    'on',
    [],
    {},
    { points: [] },
    { points: [null] },
    { points: [{ at: 0 }] },
    { points: [{ at: 'x', level: 1 }] },
    { points: [{ at: 0, level: NaN }] },
    { points: Array.from({ length: MAX_POINTS + 1 }, () => ({ level: 1 })) },
  ])
    assert.equal(safeLight(bad), null, JSON.stringify(bad));
  assert.deepEqual(safeTouch({ kind: 'down', id: 7, at: 0.25, press: 3, t: 1 }), {
    v: 1,
    bar: 0,
    id: '7',
    kind: 'down',
    at: 0.25,
    press: 1,
  });
  assert.equal(safeTouch({ kind: 'up', at: 0, press: 1 }).press, 0);
  for (const bad of [null, {}, { kind: 'tap', at: 0 }, { kind: 'down' }, { kind: 'down', at: 0, id: {} }])
    assert.equal(safeTouch(bad), null, JSON.stringify(bad));
});

/** Cords with a clock of their own. got: what each inlet was given. */
function traffic(cords) {
  let time = 1000,
    n = 0;
  const timers = new Map(),
    got = [],
    off = new Set();
  const s = makeSignals({
    cords: () => cords,
    now: () => time,
    wall: () => time,
    later: (fn, ms) => {
      timers.set(++n, { fn, at: time + ms });
      return n;
    },
    give: (to, m) => {
      if (off.has(to)) return false;
      got.push({ to, ...m });
      return true;
    },
  });
  const pass = (ms) => {
    time += ms;
    for (const [k, t] of [...timers])
      if (t.at <= time) {
        timers.delete(k);
        t.fn();
      }
  };
  return {
    s,
    got,
    off,
    pass,
    set: (next) => {
      cords = next;
      s.sync();
    },
    events: (to) => got.filter((m) => m.to === to && m.touch).flatMap((m) => m.touch),
  };
}
const T = (from, to, out = 'touch', into = 'touch') => ({ from, out, to, in: into, type: 'touch' }),
  L = (from, to) => ({ from, out: 'light', to, in: 'light', type: 'light' });
const touch = (kind, at = 0.5, id = 1) => ({ kind, at, id });

test('a tap quicker than the cord still goes down and comes up, and moves are joined', () => {
  const t = traffic([T('a', 'b')]),
    say = (v) => assert.equal(t.s.send('a', 'touch', 'touch', v), '');
  say(touch('down'));
  say(touch('move', 0.6));
  say(touch('move', 0.7));
  say(touch('up', 0.7));
  say(touch('down', 0.1));
  say(touch('up', 0.1));
  assert.equal(t.got.length, 1, 'the first at once, the rest with the next beat');
  t.pass(40);
  assert.equal(t.got.length, 2);
  assert.deepEqual(
    t.events('b').map((e) => [e.kind, e.at]),
    [
      ['down', 0.5],
      ['move', 0.7],
      ['up', 0.7],
      ['down', 0.1],
      ['up', 0.1],
    ],
  );
  const ids = t.events('b').map((e) => e.id);
  assert.equal(new Set(ids).size, 2, 'each touch has a number of its own');
  assert.ok(t.events('b').every((e) => e.t >= 1000));
  assert.match(t.s.send('a', 'touch', 'touch', 'x'), /takes a touch/);
});
test('at most about 30 messages a second, however many are sent', () => {
  const t = traffic([T('a', 'b'), L('a', 'b')]);
  t.s.send('a', 'touch', 'touch', touch('down'));
  for (let i = 0; i < 1000; i++) {
    t.s.send('a', 'touch', 'touch', touch('move', i / 1000));
    t.s.send('a', 'light', 'light', { points: [{ level: i / 1000 }] });
    t.pass(1);
  }
  assert.ok(t.got.filter((m) => m.touch).length <= 32);
  assert.ok(t.got.filter((m) => m.light).length <= 32);
  const flood = traffic([T('a', 'b')]);
  for (let i = 0; i < 5000; i++) flood.s.send('a', 'touch', 'touch', touch(i % 2 ? 'up' : 'down', 0.5, i >> 1));
  flood.pass(40);
  assert.ok(flood.events('b').length <= 44, String(flood.events('b').length));
  const downs = flood.events('b').filter((e) => e.kind === 'down').length;
  assert.equal(downs, flood.events('b').filter((e) => e.kind === 'up').length);
});
test('a finger comes up when its cord is pulled, its card stops, or it goes down twice', () => {
  const kinds = (t, to = 'b') => t.events(to).map((e) => e.kind);
  const pulled = traffic([T('a', 'b')]);
  pulled.s.send('a', 'touch', 'touch', touch('down'));
  pulled.set([]);
  assert.deepEqual(kinds(pulled), ['down', 'up']);
  const stopped = traffic([T('a', 'b')]);
  stopped.s.send('a', 'touch', 'touch', touch('down'));
  stopped.s.stopped('a');
  assert.deepEqual(kinds(stopped), ['down', 'up']);
  const twice = traffic([T('a', 'b')]);
  twice.s.send('a', 'touch', 'touch', touch('down'));
  twice.pass(40);
  twice.s.send('a', 'touch', 'touch', touch('down'));
  assert.deepEqual(kinds(twice), ['down', 'up', 'down']);
  // One that was plugged in, or opened, in the middle of a touch hears nothing of it.
  const late = traffic([T('a', 'b')]);
  late.s.send('a', 'touch', 'touch', touch('down'));
  late.set([T('a', 'b'), T('a', 'c')]);
  late.pass(40);
  late.s.send('a', 'touch', 'touch', touch('up'));
  assert.deepEqual([kinds(late), kinds(late, 'c')], [['down', 'up'], []]);
  const shut = traffic([T('a', 'b')]);
  shut.off.add('b');
  shut.s.send('a', 'touch', 'touch', touch('down'));
  shut.off.clear();
  shut.pass(40);
  shut.s.send('a', 'touch', 'touch', touch('up'));
  assert.deepEqual(kinds(shut), []);
});
test('light reaches a cord plugged in later, a card that starts again, and ends with the last cord', () => {
  const t = traffic([]),
    lights = () => t.got.splice(0).map((m) => m.light && m.light.points[0].level);
  t.s.send('a', 'light', 'light', { points: [{ level: 0.2 }] });
  t.pass(40);
  t.set([L('a', 'b')]);
  assert.deepEqual(lights(), [0.2]);
  t.s.sync();
  assert.deepEqual(lights(), [], 'once');
  t.s.stopped('b');
  t.s.sync();
  assert.deepEqual(lights(), [0.2]);
  t.s.send('c', 'light', 'light', { points: [{ level: 0.9 }] });
  t.pass(40);
  t.set([L('c', 'b')]);
  assert.deepEqual(lights(), [0.9], 'another cord in its place');
  t.set([]);
  assert.deepEqual(lights(), [null]);
});

test('a card that joins in the middle of a fade hears how far it is', () => {
  const t = traffic([L('a', 'b')]),
    last = () => t.got.at(-1).light,
    fade = { points: [{ level: 0 }], from: [{ level: 1, cct: 2700 }], fade: 7200, bend: -0.6 };
  t.s.send('a', 'light', 'light', fade);
  assert.deepEqual(last(), { v: 1, bar: 0, ...fade, age: 0 });
  t.pass(600_000);
  t.set([L('a', 'b'), L('a', 'c')]);
  assert.equal(t.got.length, 2, 'only the new one hears it again');
  assert.deepEqual([t.got[1].to, last().age, last().from], ['c', 600, fade.from]);
  t.s.stopped('b');
  t.pass(60_000);
  t.s.sync();
  assert.equal(last().age, 660);
  t.s.send('a', 'light', 'light', { ...fade, age: 30 });
  t.pass(40);
  assert.equal(last().age, 30, 'one that passes a light on may say its age');
  // Waiting for its turn on the cord doesn't count.
  t.s.send('a', 'light', 'light', fade);
  t.s.send('a', 'light', 'light', fade);
  t.pass(33);
  assert.equal(last().age, 0);
  assert.equal(safeLight({ ...fade, fade: 1e6, bend: -9 }).fade, 14_400);
  assert.equal(safeLight({ ...fade, bend: -9 }).bend, -1);
  for (const from of [[], [{}], 'x', null]) assert.equal(safeLight({ ...fade, from }), null, JSON.stringify(from));
});

// ---------- circles ----------
const port = (name, type) => ({ name, type });
const card = (id, ins, outs, more = {}) => ({
  id,
  app: 'made',
  made: 'a1',
  x: 0,
  y: 0,
  w: 300,
  h: 300,
  ports: { in: madePorts(ins, 'in').ports, out: madePorts(outs, 'out').ports },
  ...more,
});
const ALL = [
  port('touch', 'touch'),
  port('light', 'light'),
  port('level', 'number'),
  port('text', 'text'),
  port('go', 'trigger'),
];
const one = (id, more) => card(id, ALL, ALL, more),
  cord = (from, to, name, into = name) => ({ from, out: name, to, in: into });
const round = (panes = [], cables = []) => ({
  panes: [one('bar'), one('play'), ...panes],
  cables: [cord('bar', 'play', 'touch'), cord('play', 'bar', 'light'), ...cables],
});

test('light goes round among touch and light, and anything where a touch cord closes the circle', () => {
  const l = round(),
    open = { ...l, cables: [l.cables[0]] };
  assert.equal(refusal(open, l.cables[1]), '');
  assert.deepEqual(wild(l), []);
  // With a touch cord in the circle, any other cord may be too, whichever comes last.
  for (const name of ['level', 'text', 'go']) {
    const other = cord('play', 'bar', name);
    assert.equal(refusal(open, other), '', name);
    assert.equal(refusal({ ...l, cables: [other] }, l.cables[0]), '', name);
    assert.deepEqual(wild({ ...l, cables: [other, l.cables[0]] }), [], name);
    // Without one it's refused, also beside a circle that has one.
    for (const back of ['level', 'text', 'go', 'light']) {
      const beside = { ...l, cables: [l.cables[0], other] };
      assert.ok(circles(beside, cord('bar', 'play', back)), `${name} ${back}`);
      assert.match(refusal(beside, cord('bar', 'play', back)), /make a loop/);
    }
  }
  assert.match(
    refusal({ ...l, cables: [cord('bar', 'play', 'level')] }, cord('play', 'bar', 'light')),
    /make a loop/,
    'whichever cord comes last',
  );
  // Round three cards, with one other cord along the way.
  const three = [one('a'), one('b'), one('c')];
  assert.equal(
    refusal({ panes: three, cables: [cord('a', 'b', 'touch'), cord('b', 'c', 'text')] }, cord('c', 'a', 'light')),
    '',
  );
  assert.ok(
    circles({ panes: three, cables: [cord('a', 'b', 'light'), cord('b', 'c', 'text')] }, cord('c', 'a', 'light')),
  );
  assert.equal(refusal(round([one('x')]), cord('play', 'x', 'level')), '', 'out of the circle, anything');
  assert.ok(circles(l, cord('bar', 'bar', 'touch')));
});
test('a circle never leads to a card that costs money, keeps things or acts outside', () => {
  const l = round(
    [
      one('x'),
      { id: 'ai', app: 'ai' },
      { id: 'note', app: 'note', piece: 'n' },
      { id: 'rows', app: 'records' },
      { id: 'send', app: 'send' },
      { id: 'lamp', app: 'lights' },
      one('web', { api: true }),
    ],
    [cord('play', 'x', 'text')],
  );
  for (const c of [
    cord('play', 'ai', 'go', 'run'),
    cord('play', 'note', 'text'),
    cord('x', 'note', 'text'),
    cord('x', 'rows', 'text', 'changes'),
    cord('x', 'send', 'go', 'run'),
    cord('bar', 'lamp', 'level'),
    cord('x', 'web', 'text'),
  ])
    assert.match(refusal(l, c), /go round in a circle/, JSON.stringify(c));
  // The same when the circle is closed last.
  const open = { ...l, cables: [l.cables[0], cord('play', 'ai', 'go', 'run')] };
  assert.match(refusal(open, l.cables[1]), /go round in a circle/);
  // One that came to be some other way carries nothing.
  assert.equal(wild({ ...l, cables: [...l.cables, cord('x', 'ai', 'go', 'run')] }).length, 2);
  assert.equal(
    wild({ ...l, cables: [...l.cables, cord('play', 'gone', 'text')] }).length,
    2,
    'a card this board doesn’t know',
  );
  assert.equal(wild(round([], [])).length, 0);
  // The same with a circle that only its touch cord closes: a room that gives a person back to the card it came from.
  const room = { ...l, cables: [cord('play', 'bar', 'text'), l.cables[0]] };
  for (const c of [cord('play', 'ai', 'go', 'run'), cord('bar', 'note', 'text'), cord('bar', 'web', 'text')])
    assert.match(refusal(room, c), /go round in a circle/, JSON.stringify(c));
  assert.match(
    refusal({ ...l, cables: [cord('play', 'bar', 'text'), cord('bar', 'note', 'text')] }, l.cables[0]),
    /go round in a circle/,
  );
  assert.deepEqual(wild({ ...l, cables: [...room.cables, cord('play', 'ai', 'go', 'run')] }), [l.cables[0]]);
  // What isn't in the circle may be plugged into anything.
  assert.equal(refusal({ panes: l.panes, cables: [l.cables[0]] }, cord('play', 'ai', 'go', 'run')), '');
});
test('a circle through a Records card or back into a loop counts too', () => {
  const rows = { id: 'rows', app: 'records' },
    loop = { id: 'loop', app: 'loop' };
  // The hand on one card goes to another, which keeps something, and that comes back to the first.
  const records = {
    panes: [one('bar'), one('play'), rows],
    cables: [cord('play', 'rows', 'text', 'changes'), cord('rows', 'bar', 'rows', 'text')],
  };
  assert.match(refusal(records, cord('bar', 'play', 'touch')), /go round in a circle/);
  assert.equal(refusal(records, cord('bar', 'play', 'text')), '', 'without touch or light it’s as before');
  const back = {
    panes: [one('bar'), one('play'), loop],
    cables: [cord('loop', 'bar', 'round', 'text'), cord('play', 'loop', 'text', 'back')],
  };
  assert.match(refusal(back, cord('bar', 'play', 'touch')), /go round in a circle/);
  assert.equal(wild({ ...back, cables: [...back.cables, cord('bar', 'play', 'touch')] }).length, 1);
  // No circle: a card that is touched may still write rows.
  const line = { panes: records.panes, cables: [cord('bar', 'play', 'touch')] };
  assert.equal(refusal(line, cord('play', 'rows', 'text', 'changes')), '');
});
test('every walk along the cords ends on a board with a circle', { timeout: 5000 }, () => {
  const l = round(
      [one('x'), one('in')],
      [cord('play', 'x', 'text'), cord('in', 'bar', 'touch'), cord('x', 'in', 'light')],
    ),
    boards = [{ id: 'b', layout: l }],
    none = () => [];
  assert.deepEqual(readsFrom(l, 'x'), []);
  assert.equal(leadsTo(l, 'bar', 'nowhere'), false);
  assert.deepEqual(changesRows(l, ['bar']), []);
  assert.deepEqual(setsOff(l, 'bar', none), []);
  assert.deepEqual(
    ahead(boards, 'bar')
      .map((x) => x.pane.id)
      .sort(),
    ['bar', 'in', 'play', 'x'],
  );
  assert.equal(feeders(boards, 'bar').length, 4);
  assert.equal(textFrom(boards, (p) => p.id === 'bar').size, 4);
  assert.deepEqual(keepsRows(l, 'x', new Set(['bar'])), ['bar']);
  assert.equal(upstream(l, 'bar').length, 3);
  assert.deepEqual(nextInLine(l, 'bar'), []);
  assert.deepEqual(setOff(l, 'bar'), []);
  assert.ok(flow(l, () => 'x'));
  // And with text and triggers in the circle too.
  const m = { ...l, cables: [...l.cables, ...['text', 'go', 'level'].map((name) => cord('play', 'bar', name))] },
    there = [{ id: 'b', layout: m }];
  readsFrom(m, 'bar');
  setsOff(m, 'bar', none);
  changesRows(m, ['bar']);
  ahead(there, 'bar');
  feeders(there, 'bar');
  textFrom(there, (p) => p.id === 'bar');
  keepsRows(m, 'x', new Set(['bar']));
  upstream(m, 'bar');
  nextInLine(m, 'bar');
  setOff(m, 'bar');
  flow(m, () => 'x');
});

test('a page from before touch and light leaves their ports and cords alone', () => {
  const stored = migrate({ v: LAYOUT_VERSION, ...round() }),
    old = structuredClone(stored);
  old.v = 36;
  for (const p of old.panes)
    for (const side of ['in', 'out']) p.ports[side] = p.ports[side].filter((x) => !['touch', 'light'].includes(x.type));
  old.cables = [];
  const back = migrate(keepLook(old, stored));
  assert.deepEqual(back.cables, stored.cables);
  assert.deepEqual(portsOf(back.panes[0]), portsOf(stored.panes[0]));
  const now = { ...structuredClone(stored), cables: [] };
  assert.deepEqual(keepLook(now, stored).cables, [], 'taken out on purpose');
});
test('a card test takes both, and says what came out', () => {
  const ins = [port('touch', 'touch'), port('light', 'light')];
  assert.deepEqual(stepsOf([{ in: 'light', value: null }], ins), [{ in: 'light', value: null }]);
  assert.equal(stepsOf([{ in: 'touch', value: { kind: 'down', at: 0.5 } }], ins)[0].value.press, 1);
  assert.throws(() => stepsOf([{ in: 'touch', value: 'x' }], ins), /takes a touch/);
  assert.throws(() => stepsOf([{ in: 'light', value: {} }], ins), /takes light/);
  const g = gathering(ins);
  assert.equal(g.send('light', { points: [{ level: 1 }] }), '');
  assert.match(g.send('touch', 'x'), /isn’t touch/);
  assert.match(g.done().light.last, /"level":1/);
});
