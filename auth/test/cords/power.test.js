// Power cords: what they carry, that it goes both ways, and that whatever asks what can get from one card to another counts both.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makePower, safePower } from '../../desk/cords/power.js';
import {
  carried,
  circles,
  clash,
  flow,
  hears,
  madePorts,
  nextInLine,
  plugged,
  ready,
  refusal,
  says,
  upstream,
  wild,
} from '../../desk/cords/patch.js';
import {
  ahead,
  changesRows,
  feeders,
  keepsRows,
  leadsTo,
  readsFrom,
  setsOff,
  textFrom,
  ways,
} from '../../desk/agents/uses.js';
import { reachOf } from '../../desk/agents/ais-out.js';
import { joined } from '../../desk/boards/nest.js';
import { reachedByRows } from '../../src/cards/private.js';
import { leadsTo as leadsToLamps } from '../../src/cards/lights.js';
import { stepsOf } from '../../src/custom/tryout-steps.js';
import { gathering } from '../../desk/custom/tryout-gave.js';
import { keepLook, migrate, LAYOUT_VERSION } from '../../desk/boards/layout.js';

const port = (name, type) => ({ name, type }),
  IN = [
    port('power', 'power'),
    port('touch', 'touch'),
    port('light', 'light'),
    port('text', 'text'),
    port('level', 'number'),
  ],
  OUT = [
    port('feeds', 'power'),
    port('touch', 'touch'),
    port('light', 'light'),
    port('text', 'text'),
    port('level', 'number'),
  ];
const card = (id, more = {}) => ({
  id,
  app: 'made',
  made: 'a0123456789ab',
  x: 0,
  y: 0,
  w: 300,
  h: 300,
  ports: { in: madePorts(IN, 'in').ports, out: madePorts(OUT, 'out').ports },
  ...more,
});
const cord = (from, to, name = 'power') => ({ from, out: name === 'power' ? 'feeds' : name, to, in: name });

test('only volts and watts, as numbers in their range', () => {
  assert.deepEqual(safePower({ volts: 12, watts: 28.123, name: 'x' }), { volts: 12, watts: 28.12 });
  assert.deepEqual(safePower({}), {});
  for (const bad of [
    null,
    undefined,
    'x',
    5,
    [],
    { volts: '12' },
    { volts: -1 },
    { volts: 1001 },
    { watts: NaN },
    { watts: 1e6 },
    { watts: {} },
  ])
    assert.equal(safePower(bad), null, JSON.stringify(bad));
  assert.match(madePorts([port('volts', 'power')], 'in').problem, /always called "power"/);
  assert.match(madePorts([port('power', 'power')], 'out').problem, /"feeds"/);
  assert.ok(madePorts(IN, 'in').ports[0].single);
  assert.ok(!madePorts([port('power', 'text')], 'in').problem, 'another type may have that name');
});

function traffic(cords) {
  let time = 0,
    n = 0;
  const timers = new Map(),
    got = [],
    off = new Set();
  const p = makePower({
    cords: () => cords,
    now: () => time,
    later: (fn, ms) => {
      timers.set(++n, { fn, at: time + ms });
      return n;
    },
    give: (to, m) => {
      if (off.has(to)) return false;
      got.push([to, m.in, m.power]);
      return true;
    },
  });
  return {
    p,
    off,
    got: () => got.splice(0),
    pass: (ms) => {
      time += ms;
      for (const [k, t] of [...timers])
        if (t.at <= time) {
          timers.delete(k);
          t.fn();
        }
    },
    set: (c) => {
      cords = c;
      p.sync();
    },
  };
}
test('both ends hear each other, once a second at most, and nothing twice', () => {
  const t = traffic([cord('s', 'a'), cord('s', 'b')]);
  assert.equal(t.p.send('s', 'feeds', { volts: 12, watts: 60 }), '');
  assert.deepEqual(t.got(), [
    ['a', 'power', [{ volts: 12, watts: 60 }]],
    ['s', 'feeds', [{}, {}]],
    ['b', 'power', [{ volts: 12, watts: 60 }]],
  ]);
  for (let i = 1; i <= 500; i++) {
    t.p.send('a', 'power', { watts: i });
    t.pass(1);
  }
  assert.deepEqual(t.got(), []);
  t.pass(600);
  assert.deepEqual(t.got(), [['s', 'feeds', [{ watts: 500 }, {}]]]);
  t.p.sync();
  t.pass(5000);
  assert.deepEqual(t.got(), []);
  t.set([cord('s', 'b')]);
  assert.deepEqual(
    t.got(),
    [
      ['a', 'power', []],
      ['s', 'feeds', [{}]],
    ],
    'a cord pulled out',
  );
  assert.match(t.p.send('a', 'power', { volts: 'x' }), /takes power/);
});
test('a card that starts later, or again, hears what there is, and one that’s gone says nothing more', () => {
  const t = traffic([cord('s', 'a')]);
  t.off.add('a');
  t.p.send('s', 'feeds', { volts: 5 });
  t.got();
  t.off.clear();
  t.p.sync();
  assert.deepEqual(t.got(), [['a', 'power', [{ volts: 5 }]]]);
  t.p.stopped('a');
  t.pass(2000);
  t.p.sync();
  assert.deepEqual(t.got(), [['a', 'power', [{ volts: 5 }]]]);
  t.pass(1000);
  t.p.stopped('s');
  t.p.sync();
  assert.deepEqual(t.got(), [
    ['a', 'power', [{}]],
    ['s', 'feeds', [{}]],
  ]);
});

test('whatever asks what gets from one card to another counts a power cord both ways', () => {
  // The load has something of theirs, or leads somewhere. The supply is plugged in the other way around, and still it gets there.
  const l = {
      panes: [
        card('load'),
        card('supply'),
        { id: 'rows', app: 'records' },
        { id: 'ai', app: 'ai' },
        { id: 'send', app: 'send' },
        { id: 'lamp', app: 'lights' },
      ],
      cables: [cord('supply', 'load')],
    },
    boards = [{ id: 'b', layout: l }],
    none = () => [];
  assert.deepEqual(carried(l).length, 2);
  assert.equal(ways(l).length, 2);
  assert.equal(carried({ ...l, cables: [cord('supply', 'load', 'text')] }).length, 1);
  const fed = { ...l, cables: [...l.cables, { from: 'rows', out: 'rows', to: 'load', in: 'text' }] },
    on = [{ id: 'b', layout: fed }];
  assert.ok(reachedByRows(on, []).has('supply'));
  assert.ok(reachedByRows(boards, ['load']).has('supply'), 'an item in the load');
  assert.ok(reachedByRows(boards, ['supply']).has('load'));
  assert.deepEqual(readsFrom(fed, 'supply'), ['rows']);
  assert.ok(feeders(on, 'supply').some((x) => x.pane.id === 'rows'));
  assert.deepEqual(keepsRows(l, 'supply', new Set(['load'])), ['load']);
  const out = (c) => ({ ...l, cables: [...l.cables, c] }),
    rows = out({ from: 'load', out: 'text', to: 'rows', in: 'changes' }),
    run = out({ from: 'load', out: 'touch', to: 'ai', in: 'run' }),
    send = out({ from: 'load', out: 'touch', to: 'send', in: 'run' });
  assert.deepEqual(changesRows(rows, ['supply']), ['rows']);
  assert.deepEqual(setsOff(run, 'supply', none), [{ why: 'ai', card: 'ai' }]);
  assert.deepEqual(setsOff(send, 'supply', none), [{ why: 'sends', card: 'send' }]);
  assert.ok(leadsTo(run, 'supply', 'ai'));
  assert.ok(ahead([{ id: 'b', layout: run }], 'supply').some((x) => x.pane.id === 'ai'));
  assert.ok(textFrom(boards, (p) => p.id === 'load').has('supply'));
  assert.ok(
    leadsToLamps(
      [{ id: 'b', layout: out({ from: 'load', out: 'level', to: 'lamp', in: 'level' }) }],
      ['lamp'],
    ).cards.has('supply'),
  );
  const ais = out({ from: 'ais', out: 'text', to: 'load', in: 'text' });
  ais.panes = [...l.panes, { id: 'ais', app: 'ais' }];
  ais.cables.push({ from: 'supply', out: 'touch', to: 'send', in: 'run' });
  assert.ok(
    reachOf([{ id: 'b', layout: ais }], 'ais', ['text'], none, () => false).need.some((x) => x.card === 'send'),
  );
});
test('a trigger outlet that has the inlet’s name doesn’t hide the way back', () => {
  const load = card('load');
  load.ports.out = [{ name: 'power', type: 'trigger' }];
  assert.ok(
    reachedByRows(
      [{ id: 'b', layout: { panes: [load, card('supply')], cables: [cord('supply', 'load')] } }],
      ['load'],
    ).has('supply'),
  );
});

test('also when the two cards are on boards joined by a board card', () => {
  const strip = {
    id: 'in',
    layout: {
      panes: [card('supply'), { id: 'send', app: 'send' }],
      cables: [{ from: 'supply', out: 'text', to: 'send', in: 'text' }],
    },
  };
  const desk = {
      id: 'out',
      layout: {
        panes: [card('bar'), card('other'), { id: 'box', app: 'folder', board: 'in' }, { id: 'rows', app: 'records' }],
        cables: [cord('box.supply', 'bar'), { from: 'rows', out: 'rows', to: 'bar', in: 'text' }],
      },
    },
    boards = [desk, strip],
    all = joined(boards);
  assert.ok(reachedByRows(boards, []).has('supply'));
  assert.ok(feeders(all, 'supply').some((x) => x.pane.id === 'rows'));
  assert.ok(ahead(all, 'bar').some((x) => x.pane.id === 'send'));
  assert.ok(textFrom(all, (p) => p.id === 'bar').has('supply'));
  assert.ok(leadsToLamps(boards, ['supply']).cards.has('bar'));
  const turned = [
    {
      id: 'out',
      layout: {
        panes: [card('supply2'), { id: 'box', app: 'folder', board: 'in2' }, { id: 'rows', app: 'records' }],
        cables: [cord('supply2', 'box.load')],
      },
    },
    {
      id: 'in2',
      layout: {
        panes: [card('load'), { id: 'more', app: 'records' }],
        cables: [{ from: 'more', out: 'rows', to: 'load', in: 'text' }],
      },
    },
  ];
  assert.ok(reachedByRows(turned, []).has('supply2'), 'the load inside');
  assert.ok(textFrom(joined(turned), (p) => p.id === 'load').has('supply2'));
  const text = {
    ...desk,
    layout: {
      ...desk.layout,
      panes: desk.layout.panes.map((p) =>
        p.id === 'bar' ? { ...p, ports: { in: [port('power', 'text')], out: [] } } : p,
      ),
    },
  };
  assert.ok(!reachedByRows([text, strip], []).has('supply'), 'a text cord by those names goes one way');
});
test('two cards can’t feed each other, straight or by a third', () => {
  const l = { panes: ['a', 'b', 'c'].map((x) => card(x)), cables: [cord('a', 'b'), cord('b', 'c')] };
  for (const c of [cord('b', 'a'), cord('c', 'a')]) assert.match(refusal(l, c), /Power goes both ways/);
  assert.equal(refusal({ ...l, cables: [cord('a', 'b')] }, cord('b', 'c')), '', 'one after another is fine');
});
test('no other port of a card may take the name of its power port', () => {
  const p = (name, type) => [port(name, type)];
  assert.match(clash({ in: p('power', 'power'), out: p('power', 'trigger') }), /no outlet/);
  assert.match(clash({ in: p('feeds', 'text'), out: p('feeds', 'power') }), /no inlet/);
  for (const x of [
    { in: p('power', 'power'), out: p('feeds', 'power') },
    { in: p('text', 'text'), out: p('power', 'trigger') },
    { in: p('power', 'text'), out: p('power', 'text') },
  ])
    assert.equal(clash(x), '');
});
test('one supply may feed a bar and the card that plays it, and no other loop goes by power', () => {
  let l = {
    panes: [card('supply'), card('bar'), card('play'), card('x', { api: true }), { id: 'ai', app: 'ai' }],
    cables: [],
  };
  const all = [
    cord('supply', 'bar'),
    cord('supply', 'play'),
    cord('bar', 'play', 'touch'),
    cord('play', 'bar', 'light'),
  ];
  for (const order of [all, [...all].reverse(), [all[2], all[0], all[3], all[1]]]) {
    l = { ...l, cables: [] };
    for (const c of order) {
      assert.equal(refusal(l, c), '', JSON.stringify(c));
      l = { ...l, cables: plugged(l, c) };
    }
    assert.deepEqual(wild(l), []);
  }
  assert.match(refusal(l, { from: 'bar', out: 'touch', to: 'ai', in: 'run' }), /takes trigger/);
  assert.match(refusal(l, cord('supply', 'x', 'level')), /go round in a circle/);
  const two = { ...l, cables: [all[0]] };
  for (const c of [cord('bar', 'supply', 'text'), cord('supply', 'bar', 'text')]) {
    assert.ok(circles(two, c));
    assert.match(refusal(two, c), /Power goes both ways/);
  }
  for (const c of [cord('bar', 'supply', 'text'), cord('supply', 'bar', 'text')])
    assert.match(refusal({ ...l, cables: [c] }, all[0]), /Power goes both ways/, 'whichever comes last');
  assert.equal(refusal(two, cord('bar', 'x', 'level')), '', 'power alone is no circle');
  assert.ok(circles(two, cord('bar', 'bar')));
});
test('every walk ends on a board where power joins everything', { timeout: 5000 }, () => {
  const ids = ['a', 'b', 'c', 'd'],
    l = {
      panes: ids.map((x) => card(x)),
      cables: ids.flatMap((x) =>
        ids.filter((y) => y !== x).flatMap((y) => [cord(x, y), cord(x, y, 'touch'), cord(x, y, 'text')]),
      ),
    },
    boards = [{ id: 'b', layout: l }],
    none = () => [];
  readsFrom(l, 'a');
  leadsTo(l, 'a', 'z');
  changesRows(l, ['a']);
  setsOff(l, 'a', none);
  ahead(boards, 'a');
  feeders(boards, 'a');
  textFrom(boards, () => true);
  keepsRows(l, 'a', new Set());
  reachedByRows(boards, ['a']);
  leadsToLamps(boards, ['a']);
  reachOf(boards, 'a', ['text'], none, () => false);
  upstream(l, 'a');
  nextInLine(l, 'a');
  ready(l, new Set(ids), new Set());
  flow(l, () => 'x');
  circles(l, cord('a', 'b'));
  wild(l);
});

test('a page from before power leaves its ports and cords alone', () => {
  const stored = migrate({
      v: LAYOUT_VERSION,
      panes: [card('s'), card('a')],
      cables: [cord('s', 'a'), cord('s', 'a', 'touch')],
    }),
    old = structuredClone(stored);
  assert.equal(stored.cables.length, 2);
  for (const v of [37, 36]) {
    old.v = v;
    const drop = v === 37 ? ['power'] : ['power', 'touch', 'light'];
    for (const p of old.panes)
      for (const side of ['in', 'out']) p.ports[side] = p.ports[side].filter((x) => !drop.includes(x.type));
    old.cables = old.cables.filter((c) => c.out !== 'feeds' && (v === 37 || c.out !== 'touch'));
    const back = migrate(keepLook(old, stored));
    assert.deepEqual(back.panes, stored.panes);
    assert.equal(back.cables.length, 2, String(v));
  }
});
test('a card test takes power at both ends', () => {
  const ports = { in: madePorts(IN, 'in').ports, out: madePorts(OUT, 'out').ports };
  assert.deepEqual(
    stepsOf(
      [
        { in: 'feeds', value: [{ volts: 12, x: 1 }, {}] },
        { in: 'power', value: [] },
      ],
      hears(ports),
    ),
    [
      { in: 'feeds', value: [{ volts: 12 }, {}] },
      { in: 'power', value: [] },
    ],
  );
  for (const value of ['x', [{ volts: 'x' }], undefined, { volts: 1 }])
    assert.throws(() => stepsOf([{ in: 'power', value }], hears(ports)), /takes a list/);
  const g = gathering(says(ports));
  assert.equal(g.send('power', { watts: 5 }), '');
  assert.match(g.send('feeds', 'x'), /takes \{ volts/);
  assert.equal(g.done().power.last, '{"watts":5}');
});
