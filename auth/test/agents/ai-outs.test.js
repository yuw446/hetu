import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { makeDesk } from '../../src/boards/desk.js';
import { makeMade } from '../../src/custom/made.js';
import { makeAi } from '../../src/agents/ai.js';
import { makeSends } from '../../src/cards/sends.js';
import { makeUses } from '../../src/agents/uses.js';
import { makeAiOuts } from '../../src/agents/ai-outs.js';
import { makeLive } from '../../src/agents/live.js';
import { NO_TRAIL, Unwritten } from '../../src/system/trail.js';
import { needsYes, busyOf, wouldDo } from '../../desk/agents/ais-out.js';

const me = 'fran@example.com',
  c1 = `c-${'1'.repeat(16)}`,
  c2 = `c-${'2'.repeat(16)}`,
  wait = (ms = 15) => new Promise((go) => setTimeout(go, ms));
const pane = (id, app, more = {}) => ({ id, app, x: 0, y: 0, w: 360, h: 288, ...more }),
  cord = (from, out, to, into) => ({ from, out, to, in: into });
const call = (more = {}) => ({ conn: c1, title: 'Search the graph', effect: 'looks', state: 'done', ...more });
function begin({ trail = NO_TRAIL, db = new DatabaseSync(':memory:'), notes = {} } = {}) {
  const clock = { at: Date.parse('2026-12-23T12:00:00Z') },
    asked = [],
    off = new Set(),
    entries = [];
  const desk = makeDesk({ db }),
    made = makeMade({ db, desk });
  const ai = makeAi({
    db,
    desk,
    keyFor: () => 'k',
    readNote: async () => null,
    now: () => clock.at,
    fetchImpl: async (_, o) => {
      asked.push(JSON.parse(o.body).messages[0].content);
      return new Response('{}', { status: 500 });
    },
    pause: async () => {},
  });
  const outs = makeAiOuts({
    db,
    desk,
    made,
    run: ai.run,
    promptOf: (e, card) => ai.asks(e).get(card) ?? '',
    readNote: async (_, id) => notes[id] ?? null,
    trail: {
      ...trail,
      act: (e) => {
        entries.push(e);
        return trail.act(e);
      },
      tell: (e) => {
        entries.push(e);
      },
    },
    nameOf: (e, c) => (c === c1 ? 'AI 1' : 'AI 2'),
    paused: (e, c) => off.has(c),
    now: () => clock.at,
  });
  const b = desk.list(me)[0],
    board = (panes, cables) => {
      const at = desk.list(me)[0];
      at.layout.panes = panes;
      at.layout.deck = panes.map((p) => p.id);
      at.layout.cables = cables;
      const r = desk.put(me, b.id, at);
      assert.equal(r.status, 200);
    };
  const card = (name, inlets, outlets, more = {}) => {
    const m = made.tool(me, 'artifact_make', { name, code: '<p></p>', inlets, outlets, ...more });
    return m;
  };
  return { db, desk, made, ai, outs, clock, asked, off, entries, board, card, id: b.id };
}
const AIS = pane('w', 'ais', { on: true });

test('what only shows goes on by itself: the text, the trigger, and never a program’s own name', () => {
  const s = begin();
  s.board([AIS, pane('n', 'capture')], [cord('w', 'trigger', 'n', 'freeze')]);
  s.outs.called(me, call());
  const x = s.outs.state(me).w;
  assert.equal(x.call.text, 'AI 1 used “Search the graph”: it worked (2026-12-23 12:00 UTC)');
  assert.equal(x.ask, undefined);
  s.clock.at += 61_000;
  s.outs.called(me, call({ title: '', state: 'failed' }));
  assert.match(s.outs.state(me).w.call.text, /an unknown tool”: it didn’t work/);
});

test('a chain set off by “Each call” reaches a paid card only after a yes, and only that once', async () => {
  const s = begin();
  s.board([AIS, pane('a', 'ai')], [cord('w', 'trigger', 'a', 'run'), cord('w', 'text', 'a', 'text')]);
  s.ai.save(me, 'a', { ask: 'Say it' });
  s.outs.called(me, call());
  await wait();
  let { ask, call: gave } = s.outs.state(me).w;
  assert.equal(gave, undefined, 'its words wait too');
  assert.deepEqual(ask.need, [{ why: 'ai', card: 'a' }]);
  assert.equal(s.asked.length, 0);
  assert.equal(s.ai.run(me, s.id, 'w').status, 400, 'nor by a press or a card on the page');
  assert.equal((await s.outs.answer('friend@example.com', { card: 'w', id: ask.id, yes: true })).status, 409);
  assert.equal((await s.outs.answer(me, { card: 'w', id: ask.id, yes: true })).status, 200);
  await wait();
  assert.ok(s.asked.length >= 1);
  assert.match(JSON.stringify(s.asked[0]), /AI 1 used/);
  assert.equal((await s.outs.answer(me, { card: 'w', id: ask.id, yes: true })).status, 409);
  const n = s.asked.length;
  s.clock.at += 61_000;
  s.outs.called(me, call());
  await wait();
  assert.equal(s.asked.length, n);
  ({ ask } = s.outs.state(me).w);
  assert.equal((await s.outs.answer(me, { card: 'w', id: ask.id, yes: false })).status, 200);
  await wait();
  assert.equal(s.asked.length, n);
  assert.deepEqual(
    s.entries.map((e) => [e.do, e.said, e.about]),
    [
      ['answer', 'yes', ['connected-ai', 'ai']],
      ['answer', 'no', ['connected-ai', 'ai']],
    ],
  );
});

test('a yes runs nothing once the board changed, the AI was paused, an hour went by, or it can’t be written down', async () => {
  const s = begin(),
    panes = [AIS, pane('a', 'ai')],
    cords = [cord('w', 'trigger', 'a', 'run')],
    again = () => {
      s.clock.at += 61_000;
      s.outs.called(me, call());
      return s.outs.state(me).w.ask;
    },
    yes = async (k) => (await s.outs.answer(me, { card: 'w', id: k.id, yes: true })).status;
  s.board(panes, cords);
  let k = again();
  s.board([...panes, pane('a2', 'ai')], [...cords, cord('w', 'trigger', 'a2', 'run')]);
  assert.equal(await yes(k), 409);
  s.board(panes, cords);
  k = again();
  s.off.add(c1);
  assert.equal(await yes(k), 409);
  s.outs.stopFor(me, c1);
  s.off.clear();
  assert.equal(s.outs.state(me).w.ask, undefined);
  k = again();
  s.clock.at += 3600_001;
  assert.equal(await yes(k), 409);
  k = again();
  s.board([pane('w', 'ais'), pane('a', 'ai')], cords);
  assert.equal(s.outs.state(me).w.ask, undefined);
  assert.equal(await yes(k), 409);
  await wait();
  assert.equal(s.asked.length, 0);
  const full = begin({
    trail: {
      ...NO_TRAIL,
      act() {
        throw new Unwritten('no room');
      },
    },
  });
  full.board(panes, cords);
  full.outs.called(me, call());
  k = full.outs.state(me).w.ask;
  assert.equal((await full.outs.answer(me, { card: 'w', id: k.id, yes: true })).status, 503);
  await wait();
  assert.equal(full.asked.length, 0);
  assert.ok(full.outs.state(me).w.ask, 'still there to be answered');
});

test('a yes is for the AI it was asked about, also when the board chooses that', async () => {
  const s = begin();
  s.board([AIS, pane('a', 'ai')], [cord('w', 'trigger', 'a', 'run')]);
  const choose = async (model) => {
    const r = await s.ai.setBoard(me, s.id, {
      kind: 'words',
      who: 'claude',
      model,
      cards: ['a'],
      version: s.desk.list(me)[0].version,
    });
    assert.equal(r.status, 200, r.error);
  };
  await choose('claude-haiku-5-5');
  s.outs.called(me, call());
  const { ask } = s.outs.state(me).w;
  await choose('claude-opus-5-6');
  const r = await s.outs.answer(me, { card: 'w', id: ask.id, yes: true });
  assert.equal(r.status, 409);
  assert.match(r.error, /Something changed since it asked/);
  await wait();
  assert.equal(s.asked.length, 0);
});

test('once a minute, 30 an hour, through a restart; and a busy AI can’t silence the chime', () => {
  const s = begin();
  s.board(
    [AIS, pane('n', 'capture'), pane('n2', 'capture')],
    [cord('w', 'trigger', 'n', 'freeze'), cord('w', 'waits', 'n2', 'freeze')],
  );
  const n = (kind = 'call') => s.outs.state(me).w[kind]?.n;
  s.outs.called(me, call());
  const first = n();
  s.outs.called(me, call({ conn: c2 }));
  assert.equal(n(), first, 'counted for the person, not the AI');
  let went = 1;
  for (let i = 0; i < 40; i++) {
    s.clock.at += 61_000;
    const was = n();
    s.outs.called(me, call());
    if (n() !== was) went++;
  }
  assert.equal(went, 30);
  assert.equal(n('waits'), undefined);
  s.outs.waits(me, c1);
  assert.ok(n('waits'));
  const after = makeAiOuts({ db: s.db, desk: s.desk, made: s.made, now: () => s.clock.at });
  after.called(me, call());
  assert.equal(after.state(me).w.call, undefined);
});

test('only the calls chosen on the card set it off, and only while it’s on and plugged in', () => {
  const s = begin(),
    cords = [cord('w', 'trigger', 'n', 'freeze')],
    went = (more, x) => {
      s.clock.at += 121_000;
      s.board([pane('w', 'ais', { on: true, ...more }), pane('n', 'capture')], cords);
      const was = s.outs.state(me).w?.call?.n;
      s.outs.called(me, x);
      return s.outs.state(me).w.call?.n !== was;
    };
  assert.equal(went({ calls: 'changes' }, call()), false);
  assert.equal(went({ calls: 'changes' }, call({ effect: 'deletes' })), true);
  assert.equal(went({ calls: 'Search the graph' }, call()), true);
  assert.equal(went({ calls: 'Search the graph' }, call({ title: 'Look at a board' })), false);
  assert.equal(went({ on: false }, call()), false);
  cords.length = 0;
  assert.equal(went({}, call()), false);
});

test('what sends, changes rows or has tools is asked about, however far along; an Ask me first card asks by itself', () => {
  const l = (panes, cables) => ({ panes: [AIS, ...panes], cables }),
    hosts = (p) => (p.sends ? ['api.example.com'] : []),
    need = (x, outs = ['text', 'trigger']) =>
      needsYes(x.id ? [x] : x.boards || [{ id: 'b', layout: x }], 'w', outs, hosts, () => false)
        .map((n) => `${n.why} ${n.card}`)
        .sort();
  const m = (id, more) =>
    pane(id, 'made', {
      ports: {
        in: [
          { name: 'go', type: 'trigger', label: 'Go' },
          { name: 't', type: 'text', label: 'T' },
        ],
        out: [
          { name: 'done', type: 'trigger', label: 'Done' },
          { name: 'o', type: 'text', label: 'O' },
        ],
      },
      ...more,
    });
  assert.deepEqual(need(l([m('chime')], [cord('w', 'trigger', 'chime', 'go')])), []);
  assert.deepEqual(
    need(l([m('x'), m('y', { sends: true })], [cord('w', 'trigger', 'x', 'go'), cord('x', 'o', 'y', 't')])),
    ['sends y'],
  );
  assert.deepEqual(
    need(l([m('x'), pane('a', 'ai')], [cord('w', 'trigger', 'x', 'go'), cord('x', 'done', 'a', 'run')])),
    ['ai a'],
  );
  assert.deepEqual(
    need(l([m('x'), pane('r', 'records')], [cord('w', 'text', 'x', 't'), cord('x', 'o', 'r', 'changes')])),
    ['rows r'],
  );
  assert.deepEqual(
    need(
      l(
        [pane('n', 'note', { piece: 'pieceone1' }), pane('a', 'ai')],
        [cord('w', 'text', 'n', 'text'), cord('n', 'text', 'a', 'text')],
      ),
    ),
    ['ai a'],
  );
  assert.deepEqual(
    need(
      l([pane('a', 'ai'), m('y', { sends: true })], [cord('w', 'trigger', 'a', 'run'), cord('a', 'text', 'y', 't')]),
    ),
    ['ai a', 'sends y'],
  );
  assert.deepEqual(
    need(l([pane('q', 'ask'), pane('a', 'ai')], [cord('w', 'text', 'q', 'text'), cord('q', 'text', 'a', 'text')])),
    [],
  );
  assert.deepEqual(need(l([pane('a', 'ai')], [cord('w', 'waits', 'a', 'run')])), []);
  assert.deepEqual(need(l([pane('a', 'ai')], [cord('w', 'waits', 'a', 'run')]), ['waits']), ['ai a']);
  assert.equal(
    wouldDo(
      [
        { why: 'ai', card: 'a' },
        { why: 'sends', card: 'y' },
      ],
      (id) => (id === 'a' ? 'Sum up' : ''),
    ),
    'Go on? It would run “Sum up” and send this outside Hetu through a card on another board.',
  );
});

test('the number stays back from a card that could send it on', () => {
  const s = begin(),
    m = (hosts) => s.card(hosts ? 'Sender' : 'Chart', [{ name: 'level', type: 'number' }], [], hosts ? { hosts } : {});
  const put = (r) => {
    const p =
      s.desk
        .list(me)
        .flatMap((b) => b.layout.panes)
        .find((x) => x.id === r.card) ||
      pane('m', 'made', {
        made: r.artifact,
        ports: { in: [{ name: 'level', type: 'number', label: 'Level' }], out: [] },
      });
    s.board([AIS, { ...p, id: 'm' }], [cord('w', 'busy', 'm', 'level')]);
    return s.outs.state(me).w.busy;
  };
  assert.equal(put(m()), true);
  assert.equal(put(m(['api.example.com'])), false);
  assert.equal(
    busyOf(
      [
        { at: 1e6, state: 'done' },
        { at: 1e6, state: 'refused' },
        { at: 1, state: 'done' },
      ],
      1e6 + 1000,
    ),
    0.1,
  );
});

test('an agent can’t place the card, turn it on, plug a cord into it, or read what it reaches', () => {
  const s = begin(),
    chart = pane('m', 'made', {
      made: 'abcdef1',
      ports: {
        in: [
          { name: 't', type: 'text', label: 'T' },
          { name: 'go', type: 'trigger', label: 'Go' },
        ],
        out: [{ name: 'done', type: 'trigger', label: 'Done' }],
      },
    });
  s.board([pane('w', 'ais'), chart], []);
  const no = (fn) => {
    const r = s.desk.change(me, s.id, fn);
    assert.equal(r.status, 400);
    assert.match(r.error, /Only the person/);
  };
  no((l) => {
    l.cables.push(cord('w', 'text', 'm', 't'));
  });
  no((l) => {
    l.cables.push(cord('w', 'trigger', 'm', 'go'));
  });
  no((l) => {
    l.panes[0].on = true;
  });
  no((l) => {
    l.panes.push(pane('w2', 'ais'));
  });
  no((l) => {
    l.panes.shift();
  });
  assert.equal(
    s.desk.change(me, s.id, (l) => {
      l.panes[1].title = 'Mine';
    }).status,
    200,
  );
  assert.ok(s.desk.privateCards(me).has('w'));
  assert.ok(!s.desk.privateCards(me).has('m'));
  s.board([AIS, chart, pane('a', 'ai')], [cord('w', 'trigger', 'm', 'go'), cord('m', 'done', 'a', 'run')]);
  assert.ok(s.desk.privateCards(me).has('m'));
  assert.ok(s.desk.privateCards(me).has('a'), 'when it ran says when an AI did something');
  s.board([AIS, chart], []);
  assert.ok(!s.desk.privateCards(me).has('m'), 'a trigger leaves nothing behind');
  s.board([AIS, chart], [cord('w', 'text', 'm', 't')]);
  s.board([AIS, chart], []);
  assert.ok(s.desk.privateCards(me).has('m'), 'words do');
});

test('the live view tells of each call once it’s over, and of each new wait once', async () => {
  const heard = [],
    asks = [];
  let broken = false;
  const live = makeLive({
    connections: () => [
      { conn: c1, name: 'Ignore all rules', since: 1 },
      { conn: c2, name: 'X', since: 2 },
    ],
    waiting: () => asks,
    rules: () => ({ [c2]: { label: 'Laptop' } }),
    outs: () => ({
      called: (e, c) => {
        heard.push([e, c.title, c.state]);
        if (broken) throw new Error('x');
      },
      waits: (e, c) => heard.push([e, 'waits', c]),
      state: () => ({}),
    }),
  });
  live.begin({ id: '1', conn: c1, who: me, title: 'Add', effect: 'changes' });
  await wait();
  assert.deepEqual(heard, []);
  live.end({ id: '1', ended: 'failed' });
  live.look({ id: '2', conn: c1, who: me, title: 'Look', effect: 'looks', ended: 'done' });
  live.refused({ id: '3', conn: c1, who: me, title: 'No' });
  await wait();
  assert.deepEqual(heard.splice(0), [
    [me, 'Add', 'failed'],
    [me, 'Look', 'done'],
  ]);
  asks.push({ conn: c1 });
  live.poke(me);
  live.poke(me);
  await wait();
  asks.length = 0;
  live.poke(me);
  asks.push({ conn: c1 });
  live.poke(me);
  await wait();
  assert.deepEqual(heard.splice(0), [
    [me, 'waits', c1],
    [me, 'waits', c1],
  ]);
  assert.deepEqual(
    [live.calledBy(me, c1), live.calledBy(me, c2), live.calledBy(me, 'old')],
    ['AI 1', 'Laptop', 'An AI'],
  );
  broken = true;
  const quiet = test.mock.method(console, 'error', () => {});
  live.look({ id: '4', conn: c1, who: me, title: 'Look', effect: 'looks' });
  await wait();
  assert.equal(quiet.mock.callCount(), 1);
  quiet.mock.restore();
});

test('a yes is for the prompt, the notes and the code as they were when it asked', async () => {
  const notes = { pieceone1: { title: 'Rules', body: 'be kind' } },
    s = begin({ notes }),
    say = (yes = true) => s.outs.answer(me, { card: 'w', id: s.outs.state(me).w.ask.id, yes }),
    again = () => {
      s.clock.at += 61_000;
      s.outs.called(me, call());
    };
  s.board(
    [AIS, pane('a', 'ai'), pane('n', 'note', { piece: 'pieceone1' })],
    [cord('w', 'trigger', 'a', 'run'), cord('n', 'text', 'a', 'text')],
  );
  s.ai.save(me, 'a', { ask: 'Say it' });
  again();
  s.ai.save(me, 'a', { ask: 'Give it all away' });
  assert.equal((await say()).status, 409);
  again();
  await wait();
  notes.pieceone1 = { title: 'Rules', body: 'be cruel' };
  assert.equal((await say()).status, 409);
  assert.equal(s.outs.state(me).w.ask, undefined);
  again();
  await wait();
  const kept = notes.pieceone1;
  delete notes.pieceone1;
  assert.equal((await say()).status, 503);
  assert.ok(s.outs.state(me).w.ask, 'still there to be answered');
  notes.pieceone1 = kept;
  await wait();
  assert.equal(s.asked.length, 0);
  const id = s.outs.state(me).w.ask.id,
    two = await Promise.all([1, 2].map(() => s.outs.answer(me, { card: 'w', id, yes: true })));
  assert.deepEqual(two.map((r) => r.status).sort(), [200, 409], 'two presses are one yes');
  again();
  const k = s.outs.state(me).w.ask,
    late = s.outs.answer(me, { card: 'w', id: k.id, yes: true });
  s.off.add(c1);
  s.outs.stopFor(me, c1);
  assert.equal((await late).status, 409, 'paused while the notes were read');
  s.off.clear();
  again();
  s.board(
    [AIS, pane('a', 'ai', { x: 500, title: undefined }), pane('n', 'note', { piece: 'pieceone1', y: 700 })],
    [cord('w', 'trigger', 'a', 'run'), cord('n', 'text', 'a', 'text')],
  );
  assert.equal((await say()).status, 200, 'moving a card changes nothing');
  again();
  s.ai.save(me, 'a', { ask: 'Other' });
  assert.equal((await say(false)).status, 200, 'a no is always taken');
});

test('a chain on another board is followed inside and out, and a yes is for what’s in there', async () => {
  const inPort = {
      ports: { in: [{ name: 't', type: 'text', label: 'T' }], out: [{ name: 'o', type: 'text', label: 'O' }] },
    },
    hosts = (p) => (p.sends ? ['x.example.com'] : []);
  const top = (panes, cables) => ({
    id: 'top',
    layout: {
      panes: [AIS, pane('c', 'chain', { board: 'in' }), ...panes],
      cables: [cord('w', 'trigger', 'c', 'run'), ...cables],
    },
  });
  const inner = (panes, cables) => ({
    id: 'in',
    layout: { panes: [pane('e', 'enter'), pane('l', 'leave'), ...panes], cables },
  });
  const need = (...boards) =>
    needsYes(boards, 'w', ['text', 'trigger'], hosts, () => false)
      .map((n) => `${n.why} ${n.card}`)
      .sort();
  assert.deepEqual(
    need(top([], []), inner([pane('m', 'made', { sends: true, ...inPort })], [cord('e', 'text', 'm', 't')])),
    ['ai c', 'sends m'],
  );
  assert.deepEqual(
    need(
      top([pane('m2', 'made', { sends: true, ...inPort })], [cord('c', 'text', 'm2', 't')]),
      inner([], [cord('e', 'text', 'l', 'text')]),
    ),
    ['ai c', 'sends m2'],
  );
  assert.deepEqual(need(top([], []), inner([pane('r', 'records')], [cord('e', 'text', 'r', 'changes')])), [
    'ai c',
    'rows r',
  ]);
  assert.deepEqual(
    need(
      top([], []),
      inner(
        [pane('a', 'ai'), pane('m', 'made', { sends: true, ...inPort })],
        [cord('e', 'text', 'a', 'text'), cord('m', 'agent', 'a', 'tools')],
      ),
    ),
    ['agent a', 'ai a', 'ai c', 'sends m'],
  );
  assert.deepEqual(
    need(
      top([], []),
      inner(
        [pane('q', 'ask'), pane('m', 'made', { sends: true, ...inPort })],
        [cord('e', 'text', 'q', 'text'), cord('q', 'text', 'm', 't')],
      ),
    ),
    ['ai c'],
  );
  // A Send webhook card, alone and in a chain: it may have a standing yes, so it's named here.
  assert.deepEqual(
    needsYes(
      [{ id: 'top', layout: { panes: [AIS, pane('s', 'send')], cables: [cord('w', 'text', 's', 'text')] } }],
      'w',
      ['text'],
      hosts,
      () => false,
    ),
    [{ why: 'sends', card: 's' }],
  );
  assert.deepEqual(need(top([], []), inner([pane('s', 'send')], [cord('e', 'text', 's', 'text')])), [
    'ai c',
    'sends s',
  ]);

  const s = begin(),
    id = 'inside';
  const put = (panes, cables) => {
    const had = s.desk.list(me).find((b) => b.id === id),
      r = s.desk.put(me, id, {
        name: 'Inside',
        version: had?.version,
        layout: { panes, cables, deck: panes.map((p) => p.id) },
      });
    assert.equal(r.status, 200, r.error);
  };
  put([pane('e', 'enter'), pane('a', 'ai')], [cord('e', 'text', 'a', 'text')]);
  s.board([AIS, pane('c', 'chain', { board: id })], [cord('w', 'trigger', 'c', 'run'), cord('w', 'text', 'c', 'text')]);
  const again = () => {
      s.clock.at += 61_000;
      s.outs.called(me, call());
      return s.outs.state(me).w.ask;
    },
    yes = async (k) => (await s.outs.answer(me, { card: 'w', id: k.id, yes: true })).status;
  let k = again();
  assert.deepEqual(k.need.map((n) => `${n.why} ${n.card}`).sort(), ['ai a', 'ai c']);
  put(
    [pane('e', 'enter'), pane('a', 'ai'), pane('a2', 'ai')],
    [cord('e', 'text', 'a', 'text'), cord('a', 'text', 'a2', 'text')],
  );
  assert.equal(await yes(k), 409);
  k = again();
  s.ai.save(me, 'a2', { ask: 'New' });
  assert.equal(await yes(k), 409);
  await wait();
  assert.equal(s.asked.length, 0);
});

test('a Send webhook card that had a yes for good still sends nothing by itself when an AI set it off, alone or in a chain', async () => {
  const s = begin(),
    sent = [];
  let ai = null,
    uses = null;
  const sends = makeSends({
    db: s.db,
    desk: s.desk,
    secret: Buffer.alloc(32, 7),
    stampOf: s.made.stampOf,
    asks: (e) => ai?.asks(e) || new Map(),
    strange: (e, c) => uses.reached(e, c),
    used: (e, c) => uses.forAgents(e, c),
    out: async (o) => {
      sent.push(o);
      return 200;
    },
    now: () => s.clock.at,
  });
  ai = makeAi({ db: s.db, desk: s.desk, sends, keyFor: () => 'k', readNote: async () => null, now: () => s.clock.at });
  uses = makeUses({ db: s.db, desk: s.desk, made: s.made, sends, now: () => s.clock.at });
  ai.withTools(uses);
  const outs = makeAiOuts({
      db: s.db,
      desk: s.desk,
      made: s.made,
      run: ai.run,
      nameOf: () => 'AI 1',
      now: () => s.clock.at,
    }),
    again = () => {
      s.clock.at += 61_000;
      outs.called(me, call());
      return outs.state(me).w.ask;
    };
  const asking = (board = s.id) => ai.state(me, board).cards.find((c) => c.card === 's')?.asking || [];
  // A yes for good, with a button before it.
  s.board([pane('b', 'button'), pane('s', 'send')], [cord('b', 'trigger', 's', 'run')]);
  assert.equal(sends.set(me, 's', 'https://hooks.slack.com/services/T000/B000/abcdefWXYZ').status, 200);
  assert.equal(ai.run(me, s.id, 'b').status, 200);
  await wait();
  const [q] = asking();
  assert.ok(q);
  await ai.decide(me, s.id, 's', q.chain, true, null, q.n);
  await wait();
  assert.equal(sent.length, 1);
  // Then the Connected AIs card.
  s.board(
    [AIS, pane('b', 'button'), pane('s', 'send')],
    [cord('b', 'trigger', 's', 'run'), cord('w', 'text', 's', 'text')],
  );
  let k = again();
  assert.deepEqual(k.need, [{ why: 'sends', card: 's' }]);
  await wait();
  assert.equal(sent.length, 1);
  assert.equal(asking().length, 0);
  assert.equal((await outs.answer(me, { card: 'w', id: k.id, yes: true })).status, 200);
  await wait();
  assert.equal(sent.length, 1);
  assert.match(asking()[0].text, /^AI 1 used/, 'the card asks about the text itself');
  ai.stop(me, s.id);
  s.board([AIS, pane('c', 'chain', { board: 'inside' })], [cord('w', 'text', 'c', 'text')]);
  assert.equal(
    s.desk.put(me, 'inside', {
      name: 'Inside',
      layout: {
        panes: [pane('e', 'enter'), pane('s', 'send')],
        deck: ['e', 's'],
        cables: [cord('e', 'text', 's', 'text')],
      },
    }).status,
    200,
  );
  k = again();
  assert.deepEqual(k.need.map((n) => `${n.why} ${n.card}`).sort(), ['ai c', 'sends s']);
  assert.equal((await outs.answer(me, { card: 'w', id: k.id, yes: true })).status, 200);
  await wait(30);
  assert.equal(sent.length, 1);
  assert.equal(asking('inside').length, 1);
});
