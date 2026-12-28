// A Semantic card using the cards plugged into its tools socket (src/agents/uses.js, useFor).
import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { makeDesk } from '../../src/boards/desk.js';
import { makeMade } from '../../src/custom/made.js';
import { makeRecords } from '../../src/cards/records.js';
import { makeUses } from '../../src/agents/uses.js';
import { setsOff, leadsTo, feeders } from '../../desk/agents/uses.js';

const me = 'fran@example.com',
  page = 'page00000001';
const port = (name, type = 'text') => ({ name, type, label: name });
const pane = (id, app, more = {}) => ({ id, app, x: 0, y: 0, w: 240, h: 240, ...more }),
  cord = (from, out, to, i) => ({ from, out, to, in: i }),
  tools = (from, to) => cord(from, 'agent', to, 'tools');
function setup({ judge = null } = {}) {
  const db = new DatabaseSync(':memory:'),
    prompts = new Map(),
    who = { in: true };
  const desk = makeDesk({ db }),
    records = makeRecords({ db, desk }),
    made = makeMade({ db, desk, rowsIn: records.count });
  const uses = makeUses({
    db,
    desk,
    made,
    records,
    judge,
    promptOf: (e, id) => prompts.get(id) ?? '',
    allowed: () => who.in,
    limits: { hold: 60, answer: 150 },
  });
  desk.list(me);
  /** Change the board: fn gets the layout. */
  const edit = (fn, id = 'desk') => {
    const b = desk.list(me).find((x) => x.id === id);
    fn(b.layout);
    const r = desk.put(me, id, b);
    if (r.error) throw new Error(r.error);
  };
  const state = (card, by) => uses.state(me, 'desk').tools[card].callers.find((c) => c.card === by);
  const on = (card, by, more = {}) => {
    const t = uses.state(me, 'desk').tools[card];
    return uses.set(me, card, { on: true, name: t.name, about: 'x', caller: by, seen: state(card, by).stamp, ...more });
  };
  const use = (by, card, inputs, how) => uses.useFor(me, by, { card, inputs }, how);
  const ask = (name, about) => {
    prompts.set(name, about);
    desk.asked(me, name);
  };
  return { db, desk, records, made, uses, edit, state, on, use, ask, who };
}
const slider = (s) =>
  s.edit((l) => {
    l.panes = [pane('sl', 'slider'), pane('ai', 'ai'), pane('ai2', 'ai')];
    l.cables = [tools('sl', 'ai'), tools('sl', 'ai2')];
  });

test('the cord alone is no yes, and a yes is for one card', async () => {
  const s = setup();
  slider(s);
  assert.equal((await s.use('ai', 'sl', { level: 0.5 })).state, 'wrong');
  assert.deepEqual(s.uses.toolsFor(me, 'ai'), []);
  assert.equal(s.on('sl', 'ai').status, 200);
  assert.equal(s.uses.toolsFor(me, 'ai').length, 1);
  assert.equal((await s.use('ai', 'sl', { level: 0.5 })).state, 'done');
  assert.equal((await s.use('ai2', 'sl', { level: 0.5 })).state, 'wrong', 'another card');
  assert.equal((await s.uses.tool(me, 'card_tools')).cards.length, 0, 'connected agents');
  assert.equal(
    s.uses.set(me, 'sl', { on: true, name: 'a', about: 'b', caller: 'ai2', seen: 'old' }).status,
    409,
    'an old look',
  );
});

test('it ends when the prompt, the model, the cords in or the tools change, and with the cord', async () => {
  for (const change of [
    (s) => s.ask('ai', 'Now do this'),
    (s) =>
      s.edit((l) => {
        l.panes.find((p) => p.id === 'ai').model = 'claude-haiku-5-5';
      }),
    (s) =>
      s.edit((l) => {
        l.panes.push(pane('n', 'note'));
        l.cables.push(cord('n', 'text', 'ai', 'text'));
      }),
    (s) =>
      s.edit((l) => {
        l.panes.push(pane('s2', 'slider'));
        l.cables.push(tools('s2', 'ai'));
      }),
  ]) {
    const s = setup();
    slider(s);
    s.on('sl', 'ai');
    change(s);
    assert.equal(s.state('sl', 'ai').on, false);
    assert.equal(s.state('sl', 'ai').changed, true);
    assert.equal((await s.use('ai', 'sl', { level: 0.1 })).state, 'wrong');
  }
  const s = setup();
  slider(s);
  s.on('sl', 'ai');
  s.edit((l) => {
    l.panes.find((p) => p.id === 'ai').x = 500;
  });
  assert.equal(s.state('sl', 'ai').on, true, 'moving it changes nothing');
  s.edit((l) => {
    l.cables = l.cables.filter((c) => c.to !== 'ai');
  });
  s.edit((l) => {
    l.cables.push(tools('sl', 'ai'));
  });
  assert.deepEqual([s.state('sl', 'ai').on, s.state('sl', 'ai').changed], [false, false], 'drawn again, it’s new');
});

test('a tool that leads back to its caller is refused, by any mix of cords', () => {
  const l = {
    panes: [pane('sl', 'slider'), pane('ai', 'ai'), pane('b', 'ai'), pane('t', 'slider')],
    cables: [tools('sl', 'ai'), cord('sl', 'level', 'b', 'run'), tools('t', 'b'), cord('t', 'level', 'ai', 'text')],
  };
  assert.equal(leadsTo(l, 'sl', 'ai'), true);
  assert.equal(leadsTo({ ...l, cables: l.cables.slice(0, 3) }, 'sl', 'ai'), false);
  const s = setup();
  s.edit((x) => {
    Object.assign(x, structuredClone(l));
  });
  assert.match(s.state('sl', 'ai').barred, /circle/);
  assert.notEqual(s.on('sl', 'ai').status, 200);
});

test('reaching a card with tools is asked about, whatever the deciding board says', async () => {
  const l = {
    panes: [pane('sl', 'slider'), pane('ai', 'ai'), pane('t', 'slider')],
    cables: [cord('sl', 'level', 'ai', 'text'), tools('t', 'ai')],
  };
  assert.ok(setsOff(l, 'sl', () => []).some((o) => o.why === 'agent' && o.card === 'ai'));
  assert.deepEqual(
    setsOff({ ...l, cables: l.cables.slice(0, 1) }, 'sl', () => []),
    [],
  );
  let judged = 0;
  const s = setup({
    judge: {
      mode: () => 'decide',
      decide: async () => {
        judged++;
        return { said: 'allow' };
      },
      taught() {},
    },
  });
  s.edit((x) => {
    Object.assign(x, structuredClone(l));
  });
  const t = s.uses.state(me, 'desk').tools.sl;
  s.uses.set(me, 'sl', { on: true, name: t.name, about: 'x', seen: t.stamp });
  const r = await s.uses.tool(me, 'card_use', { card: 'sl', inputs: { level: 0.2 } });
  assert.notEqual(r.state, 'done');
  assert.equal(judged, 0);
});

test('Stop, and a card or account that goes, end a question that waits; a press runs it', async () => {
  const start = async () => {
    const s = setup();
    const m = s.made.tool(me, 'artifact_make', {
      name: 'M',
      code: '<p></p>',
      inlets: [port('text')],
      outlets: [port('go', 'trigger')],
      board: 'desk',
    });
    await m;
    const id = s.desk.list(me)[0].layout.panes.find((p) => p.app === 'made').id;
    s.edit((l) => {
      l.panes.push(pane('ai', 'ai'), pane('x', 'ai'));
      l.cables = [tools(id, 'ai'), cord(id, 'go', 'x', 'run')];
    });
    assert.equal(s.on(id, 'ai').status, 200);
    await s.uses.next(me, { page, board: 'desk' });
    return { ...s, id };
  };
  for (const end of [
    (s, stop) => stop.abort(),
    (s) => {
      s.who.in = false;
    },
    (s) =>
      s.edit((l) => {
        l.panes = l.panes.filter((p) => p.id !== 'ai');
        l.cables = l.cables.filter((c) => c.to !== 'ai');
      }),
  ]) {
    const s = await start(),
      stop = new AbortController();
    let q = null;
    const going = s.use(
      'ai',
      s.id,
      { text: 'hi' },
      {
        signal: stop.signal,
        onAsk: (x) => {
          q = x;
          end(s, stop);
        },
      },
    );
    const r = await going;
    assert.ok(q, 'it was asked');
    assert.equal(q.by, 'ai');
    assert.equal(r.state, 'not_run');
    assert.notEqual(s.uses.press(me, { id: q.id, n: q.n, yes: true }).status, 200, 'too late to say yes');
  }
});

test('outside text is marked in rows, and an answer that holds such rows says so', async () => {
  const s = setup();
  s.edit((l) => {
    l.panes = [pane('r', 'records'), pane('ai', 'ai')];
    l.cables = [tools('r', 'ai')];
  });
  assert.equal(s.on('r', 'ai', { may: 'change' }).status, 200);
  const add = (id, how) => s.use('ai', 'r', { changes: JSON.stringify([{ put: { id, Name: id } }]) }, how);
  s.records.change(me, 'r', { columns: [{ id: 'c1', name: 'Name', kind: 'text' }] });
  s.on('r', 'ai', { may: 'change' });
  const first = await add('mine', { outside: false });
  assert.equal(first.state, 'done', JSON.stringify(first));
  assert.equal(first.outside, false);
  assert.equal(s.uses.outside(me, 'r'), false);
  await add('theirs', { outside: true });
  assert.deepEqual([...s.records.marked(me, 'r')], ['theirs']);
  assert.equal((await s.use('ai', 'r', {})).outside, true);
  s.uses.mark(me, 'ai');
  assert.equal(s.uses.outside(me, 'ai'), true);
  s.uses.mark(me, 'ai', false);
  assert.equal(s.uses.outside(me, 'ai'), false);
});

test('a webhook marks what its cords lead to, and the mark stays when the cord goes', () => {
  const s = setup();
  const ports = { in: [port('text')], out: [port('text')] };
  s.edit((l) => {
    l.panes = [pane('h', 'hook'), pane('m', 'made', { made: 'a-0', ports }), pane('sl', 'slider')];
    l.cables = [cord('h', 'text', 'm', 'text')];
  });
  assert.deepEqual([s.uses.outside(me, 'm'), s.uses.outside(me, 'sl')], [true, false]);
  s.edit((l) => {
    l.cables = [];
  });
  assert.equal(s.uses.outside(me, 'm'), true);
});

test('a card that holds rows is asked before it sends anything out, with the rows and the place named, and only what fits', async () => {
  const s = setup();
  await s.made.tool(me, 'artifact_make', {
    name: 'M',
    code: '<p></p>',
    inlets: [port('text')],
    outlets: [port('text')],
    hosts: ['api.example.com'],
    board: 'desk',
  });
  const id = s.desk.list(me)[0].layout.panes.find((p) => p.app === 'made').id;
  s.edit((l) => {
    l.panes.push(pane('ai', 'ai'), pane('r', 'records', { title: 'Friends' }));
    l.cables = [tools(id, 'ai'), cord('r', 'table', 'ai', 'text')];
  });
  assert.deepEqual(
    s.state(id, 'ai').offs.find((o) => o.why === 'rows'),
    { why: 'rows', card: id, to: ['api.example.com'], from: ['Friends'] },
  );
  s.edit((l) => {
    l.panes.push(
      pane('it', 'item', { from: 'invento', item: '1', title: 'Lantern' }),
      pane('li', 'items', { from: 'invento' }),
    );
    l.cables.push(cord('it', 'text', 'ai', 'text'), cord('li', 'text', 'ai', 'text'));
  });
  assert.deepEqual(
    s
      .state(id, 'ai')
      .offs.find((o) => o.why === 'rows')
      .from.sort(),
    ['Friends', 'Items from Invento', 'Lantern'],
    'items from Invento are named too',
  );
  s.edit((l) => {
    l.panes = l.panes.filter((p) => !['it', 'li'].includes(p.id));
    l.cables = l.cables.filter((c) => !['it', 'li'].includes(c.from));
  });
  assert.equal(s.on(id, 'ai').status, 200);
  assert.match((await s.use('ai', id, { text: 'x'.repeat(5000) })).next, /4000 characters/);
  await s.uses.next(me, { page, board: 'desk' });
  const stop = new AbortController();
  let q = null;
  await s.use(
    'ai',
    id,
    { text: 'Ann, 3 May' },
    {
      signal: stop.signal,
      onAsk: (x) => {
        q = x;
        stop.abort();
      },
    },
  );
  assert.equal(q.inputs.text, 'Ann, 3 May');
  assert.ok(q.offs.some((o) => o.why === 'rows' && o.from[0] === 'Friends'));
});

test('what feeds a card is followed through tools cords too', () => {
  const l = {
    panes: [
      pane('h', 'hook'),
      pane('t', 'made', { ports: { in: [port('text')], out: [port('text')] } }),
      pane('ai', 'ai'),
    ],
    cables: [cord('h', 'text', 't', 'text'), tools('t', 'ai')],
  };
  assert.deepEqual(
    feeders([{ id: 'desk', layout: l }], 'ai')
      .map((x) => x.pane.id)
      .sort(),
    ['ai', 'h', 't'],
  );
});

test('rows that would wait at a Semantic card before they are sent on are asked about too', async () => {
  const s = setup(),
    made = async (name, hosts) => {
      await s.made.tool(me, 'artifact_make', {
        name,
        code: '<p></p>',
        inlets: [port('text')],
        outlets: [port('text')],
        board: 'desk',
        ...(hosts ? { hosts } : {}),
      });
      return s.desk.list(me)[0].layout.panes.findLast((p) => p.app === 'made').id;
    };
  const m = await made('M'),
    out = await made('S', ['api.example.com']);
  s.edit((l) => {
    l.panes.push(pane('ai', 'ai'), pane('x', 'ai'), pane('r', 'records', { title: 'Friends' }));
    l.cables = [
      tools(m, 'ai'),
      cord('r', 'table', 'ai', 'text'),
      cord(m, 'text', 'x', 'text'),
      cord('x', 'text', out, 'text'),
    ];
  });
  const rows = [{ why: 'rows', card: out, to: ['api.example.com'], from: ['Friends'] }];
  assert.deepEqual(s.state(m, 'ai').offs, rows, 'the panel says so');
  assert.equal(s.on(m, 'ai').status, 200);
  assert.equal((await s.use('ai', m, { text: 'Ann' })).state, 'not_open', 'nobody to ask');
  await s.uses.next(me, { page, board: 'desk' });
  const stop = new AbortController();
  let q = null;
  await s.use(
    'ai',
    m,
    { text: 'Ann' },
    {
      signal: stop.signal,
      onAsk: (x) => {
        q = x;
        stop.abort();
      },
    },
  );
  assert.deepEqual(
    q.offs.map((o) => o.why),
    ['rows'],
  );
});

test('text that could steer a card with tools is refused when it’s too long to show whole, for connected agents too', async () => {
  const s = setup();
  await s.made.tool(me, 'artifact_make', {
    name: 'M',
    code: '<p></p>',
    inlets: [port('text')],
    outlets: [port('text')],
    board: 'desk',
  });
  const m = s.desk.list(me)[0].layout.panes.find((p) => p.app === 'made').id;
  s.edit((l) => {
    l.panes.push(pane('ai', 'ai'), pane('t', 'slider'));
    l.cables = [cord(m, 'text', 'ai', 'text'), tools('t', 'ai')];
  });
  const t = s.uses.state(me, 'desk').tools[m];
  assert.equal(s.uses.set(me, m, { on: true, name: t.name, about: 'x', seen: t.stamp }).status, 200);
  const r = await s.uses.tool(me, 'card_use', { card: m, inputs: { text: 'x'.repeat(4001) } });
  assert.equal(r.state, 'refused');
  assert.match(r.next, /4000 characters/);
});

test('outside text put into a card marks what it leads to, also after the cord is pulled', async () => {
  const s = setup(),
    made = async (name) => {
      await s.made.tool(me, 'artifact_make', {
        name,
        code: '<p></p>',
        inlets: [port('text')],
        outlets: [port('text')],
        board: 'desk',
      });
      return s.desk.list(me)[0].layout.panes.findLast((p) => p.app === 'made').id;
    };
  const m = await made('M'),
    d = await made('D');
  s.edit((l) => {
    l.panes.push(pane('ai', 'ai'), pane('r', 'records'));
    l.cables = [tools(m, 'ai'), tools('r', 'ai'), cord(m, 'text', d, 'text')];
  });
  assert.equal(s.on(m, 'ai').status, 200);
  await s.uses.next(me, { page, board: 'desk' });
  const going = s.use('ai', m, { text: 'hi' }, { outside: true }),
    { run } = await s.uses.next(me, { page, board: 'desk' });
  assert.equal(run.card, m);
  await s.uses.next(me, { page, board: 'desk', done: { id: run.id, ok: true, settled: true, result: { text: 'hi' } } });
  await going;
  s.edit((l) => {
    l.cables = l.cables.filter((c) => c.to !== d);
  });
  assert.equal(s.uses.outside(me, d), true);
});

test('marked rows mark the cards they lead to, also after the cord is pulled', async () => {
  const s = setup();
  await s.made.tool(me, 'artifact_make', {
    name: 'D',
    code: '<p></p>',
    inlets: [port('text')],
    outlets: [],
    board: 'desk',
  });
  const d = s.desk.list(me)[0].layout.panes.find((p) => p.app === 'made').id;
  s.edit((l) => {
    l.panes.push(pane('ai', 'ai'), pane('r', 'records'));
    l.cables = [tools('r', 'ai'), cord('r', 'table', d, 'text')];
  });
  s.records.change(me, 'r', { columns: [{ id: 'c1', name: 'Name', kind: 'text' }] });
  assert.equal(s.on('r', 'ai', { may: 'change' }).status, 200);
  assert.equal(
    (await s.use('ai', 'r', { changes: JSON.stringify([{ put: { id: 'one', Name: 'x' } }]) }, { outside: true })).state,
    'done',
  );
  s.edit((l) => {
    l.cables = l.cables.filter((c) => c.to !== d);
  });
  assert.equal(s.uses.outside(me, d), true);
});

test('a tool that sends doesn’t make the same card’s other tools ask, but one behind another card does', async () => {
  const s = setup();
  await s.made.tool(me, 'artifact_make', {
    name: 'S',
    code: '<p></p>',
    inlets: [port('text')],
    outlets: [port('text')],
    hosts: ['api.example.com'],
    board: 'desk',
  });
  await s.made.tool(me, 'artifact_make', {
    name: 'M',
    code: '<p></p>',
    inlets: [port('text')],
    outlets: [port('text')],
    board: 'desk',
  });
  const [out, m] = s.desk
    .list(me)[0]
    .layout.panes.filter((p) => p.app === 'made')
    .map((p) => p.id);
  s.edit((l) => {
    l.panes.push(pane('ai', 'ai'), pane('r', 'records'), pane('sl', 'slider'));
    l.cables = [tools('sl', 'ai'), tools(out, 'ai'), cord('r', 'table', 'ai', 'text')];
  });
  assert.deepEqual(s.state('sl', 'ai').offs, []);
  assert.ok(s.state(out, 'ai').offs.some((o) => o.why === 'rows'));
  assert.equal(s.on('sl', 'ai').status, 200);
  assert.equal((await s.use('ai', 'sl', { level: 0.5 })).state, 'done', 'with the board closed');
  s.edit((l) => {
    l.panes.push(pane('x', 'ai'));
    l.cables = [tools(m, 'ai'), cord('r', 'table', 'ai', 'text'), cord(m, 'text', 'x', 'text'), tools(out, 'x')];
  });
  assert.ok(s.state(m, 'ai').offs.some((o) => o.why === 'rows' && o.card === out));
});
