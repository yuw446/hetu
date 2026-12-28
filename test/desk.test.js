// Fran's boards in the graph, read from a real sign-in service.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../src/server.js';
import { syncAll, freshBoards, makeFreshen } from '../src/sync.js';
import { link } from '../src/linker.js';
import * as desk from '../src/adapters/desk.js';
import { tempStore } from './helpers.js';
import { bootAuth } from '../auth/test/helpers.js';
import { graphView } from '../auth/src/boards/graph.js';
import { makeDesk } from '../auth/src/boards/desk.js';
import { makeAi } from '../auth/src/agents/ai.js';
import { DatabaseSync } from 'node:sqlite';

const E = 'fran@example.com',
  ADMIN = 'a'.repeat(40),
  TOKEN = 'x'.repeat(40);
const pane = (id, app, more = {}) => ({ id, app, x: 5, y: 5, w: 400, h: 300, ...more }),
  cord = (from, out, to, into) => ({ from, out, to, in: into });
const SORT = {
  panes: [
    pane('inv', 'invento'),
    pane('new', 'arrival', { watch: 'item', on: true }),
    pane('say', 'ai', { title: 'Say which box' }),
    pane('log', 'note', { piece: 'abcd1234', title: 'Parts log' }),
    pane('cam', 'camera'),
  ],
  cables: [
    cord('inv', 'events', 'new', 'events'),
    cord('new', 'text', 'say', 'text'),
    cord('say', 'text', 'log', 'text'),
  ],
};
const ASK = 'Light bar parts go in F-001. Answer like [[Night sky]] does, for the Triplett multimeter.';

/** A desk with boards and prompts, and a graph with a box, an item, a thought and the note. */
function world(t, boards = { sort: SORT }, asks = { say: ASK }) {
  const db = new DatabaseSync(':memory:'),
    d = makeDesk({ db }),
    ai = makeAi({ db, desk: d, keyFor: () => '', readNote: null });
  for (const [id, layout] of Object.entries(boards)) assert.equal(d.put(E, id, { name: id, layout }).status, 200);
  for (const [card, ask] of Object.entries(asks)) ai.save(E, card, { ask });
  const { store, cleanup } = tempStore();
  t.after(cleanup);
  const sources = {
    invento: {
      nodes: [
        { id: 'invento:box:1', type: 'box', label: 'F-001', props: { code: 'F-001' } },
        { id: 'invento:item:1', type: 'item', label: 'Triplett multimeter', props: { named: true } },
        { id: 'invento:item:2', type: 'item', label: 'Printer', props: { named: true } },
      ],
      edges: [{ src: 'invento:item:1', rel: 'IN_BOX', dst: 'invento:box:1' }],
    },
    garden: { nodes: [{ id: 'garden:thought:t1', type: 'thought', label: 'Night sky', text: '' }], edges: [] },
    pieces: {
      nodes: [{ id: 'pieces:note:abcd1234', type: 'note', label: 'Parts log', text: 'See [[Night sky]]' }],
      edges: [],
    },
  };
  const view = () => graphView({ email: E, desk: d, ai });
  const load = (opts) => {
    for (const [k, g] of Object.entries(sources)) store.replaceSource(k, g);
    store.replaceSource('desk', desk.toGraph(view(), opts));
    store.finishSync(link(store.snapshot().nodes));
  };
  load();
  return {
    d,
    ai,
    store,
    view,
    load,
    out: (id) => store.getNode(id).out.map((o) => `${o.rel} ${o.node.id}`),
    in: (id) => store.getNode(id).in.map((o) => `${o.rel} ${o.node.id}`),
  };
}

test('cards and cords are nodes and links, and a note card is the note itself', (t) => {
  const w = world(t);
  assert.deepEqual(w.out('desk:card:inv').sort(), [
    'FEEDS desk:card:new',
    'ON_BOARD desk:board:sort',
    'SHOWS app:invento',
  ]);
  assert.ok(w.out('desk:card:say').includes('FEEDS pieces:note:abcd1234'));
  assert.ok(w.out('pieces:note:abcd1234').includes('ON_BOARD desk:board:sort'));
  assert.equal(w.store.getNode('desk:card:log'), null);
  const c = w.store.getNode('desk:card:new');
  assert.equal(c.label, 'Event trigger: new item');
  assert.equal(c.app_id, 'new');
  assert.equal(c.board, 'sort');
  assert.equal(c.on, true);
  assert.deepEqual(w.store.getNode('desk:card:say').out.find((o) => o.rel === 'FEEDS').edge.cords, [
    { out: 'text', in: 'text', board: 'sort' },
  ]);
});

test('a prompt links to what it names, and a note to a thought in brackets', (t) => {
  const w = world(t);
  const says = w.store.getNode('desk:card:say').out.filter((o) => o.rel === 'MENTIONS');
  assert.deepEqual(says.map((o) => [o.node.id, !!o.edge?.inferred]).sort(), [
    ['garden:thought:t1', false],
    ['invento:box:1', false],
    ['invento:item:1', true],
  ]);
  assert.ok(w.out('pieces:note:abcd1234').includes('MENTIONS garden:thought:t1'));
});

test('a path follows cords and mentions, never a shared board or app', (t) => {
  const two = {
    panes: [pane('inv2', 'invento'), pane('poem', 'ai', { title: 'Poem' })],
    cables: [cord('inv2', 'events', 'poem', 'text')],
  };
  const w = world(t, { sort: SORT, other: { ...two, cables: [] } }, { say: 'Put it in F-001.', poem: '[[Night sky]]' });
  assert.deepEqual(
    w.store.findPath('invento:item:1', 'pieces:note:abcd1234').nodes.map((n) => n.id),
    ['invento:item:1', 'invento:box:1', 'desk:card:say', 'pieces:note:abcd1234'],
  );
  assert.equal(w.store.findPath('desk:card:cam', 'desk:card:say'), null, 'on one board, but nothing joins them');
  assert.equal(w.store.findPath('desk:card:inv', 'desk:card:inv2'), null, 'the same app, but nothing joins them');
  assert.equal(w.store.findPath('desk:card:cam', 'desk:board:sort').steps.length, 1, 'a board is fine as an end');
  assert.equal(w.store.findPath('desk:board:sort', 'desk:card:cam').steps.length, 1);
});

test('search finds prompts and triggers, and not a plain webcam', (t) => {
  const w = world(t);
  assert.deepEqual(
    w.store.search('light bar').map((r) => r.id),
    ['desk:card:say'],
  );
  assert.deepEqual(w.store.search('webcam'), []);
  assert.ok(w.store.search('new item').some((r) => r.id === 'desk:card:new'));
  w.load({ prompts: false });
  assert.deepEqual(w.store.search('light bar'), [], 'with prompts left out, their words are nowhere');
  assert.ok(!JSON.stringify(w.store.snapshot()).includes('Light bar parts'));
  assert.ok(
    w.out('desk:card:say').includes('MENTIONS invento:box:1') &&
      w.out('desk:card:say').includes('MENTIONS garden:thought:t1'),
    'what they name exactly still links',
  );
});

test('a card that feedback reaches goes as its kind and cords alone, also after its cord is pulled', (t) => {
  const panes = [
    pane('fb', 'feedback'),
    pane('tick', 'arrival', { watch: 'ticket', on: true }),
    pane('sort', 'ai', { title: 'SECRET title' }),
  ];
  const w = world(
    t,
    { fb: { panes, cables: [cord('fb', 'events', 'tick', 'events'), cord('tick', 'text', 'sort', 'text')] } },
    { sort: 'SECRET prompt F-001' },
  );
  const n = w.store.getNode('desk:card:sort');
  assert.equal(n.label, 'Semantic card');
  assert.equal(n.private, true);
  assert.deepEqual(w.out('desk:card:sort'), ['ON_BOARD desk:board:fb']);
  assert.deepEqual(w.in('desk:card:sort'), ['FEEDS desk:card:tick']);
  const b = w.d.list(E).find((x) => x.id === 'fb');
  assert.equal(w.d.put(E, 'fb', { ...b, layout: { ...b.layout, cables: [] } }).status, 200);
  assert.ok(!JSON.stringify(w.view()).includes('SECRET'));
});

test('nothing goes that isn’t meant to: no places, answers, or other people’s boards', (t) => {
  const w = world(t);
  w.d.put('friend@example.com', 'theirs', { name: 'THEIRS', layout: SORT });
  const s = JSON.stringify(w.view());
  assert.ok(!s.includes('THEIRS'));
  assert.ok(!/"(x|y|w|h|answer|state|outs|token)":/.test(s));
});

test('the graph reads boards again when they change, and only then', async (t) => {
  const a = await bootAuth(t, { env: { OWNER_EMAILS: E, SIGNIN_EMAILS: E, APP_HETU_EMAILS: E }, adminToken: ADMIN });
  const { store, cleanup } = tempStore(),
    cfg = { AUTH_ADMIN_URL: a.base, AUTH_ADMIN_TOKEN: ADMIN };
  assert.equal((await fetch(`${a.base}/admin/graph`, { headers: { authorization: 'Bearer no' } })).status, 401);
  assert.equal(
    (
      await fetch(`${a.base}/admin/graph`, {
        headers: { authorization: `Bearer ${ADMIN}`, 'x-forwarded-for': '1.2.3.4' },
      })
    ).status,
    401,
    'never from outside',
  );
  const r = await syncAll(store, cfg, { log: { warn() {} } });
  assert.equal(r.desk.ok, true);
  assert.ok(store.getNode('desk:board:desk'));
  store.replaceSource('invento', { nodes: [{ id: 'invento:item:1', type: 'item', label: 'Thing' }] });
  const apps = store.syncedAt();
  assert.equal(await freshBoards(store, cfg), false, 'nothing changed');
  const app = createApp(store, { token: TOKEN, freshen: () => freshBoards(store, cfg) });
  await new Promise((ok) => app.listen(0, '127.0.0.1', ok));
  t.after(() => {
    app.close();
    cleanup();
  });
  const made = await (
    await fetch(`${a.base}/admin/desk`, {
      method: 'POST',
      headers: { authorization: `Bearer ${ADMIN}`, 'content-type': 'application/json' },
      body: JSON.stringify({
        tool: 'artifact_make',
        args: { name: 'Moon phase', about: 'Shows the moon', code: '<p>hi</p>' },
      }),
    })
  ).json();
  const call = async (name, args) =>
    (
      await (
        await fetch(`http://127.0.0.1:${app.address().port}/mcp`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', authorization: `Bearer ${TOKEN}` },
          body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }),
        })
      ).json()
    ).result.structuredContent;
  const found = (await call('search', { query: 'moon' })).results;
  assert.deepEqual(found.map((x) => x.type).sort(), ['artifact', 'card'], 'a card made just now is found at once');
  assert.ok((await call('get_node', { id: `desk:artifact:${made.artifact}` })).in.some((x) => x.rel === 'SHOWS'));
  assert.equal(store.syncedAt(), apps, 'reading boards doesn’t say the apps were read');
  assert.equal(
    store.newSince('2000-01-01T00:00:00Z').filter((n) => n.id.startsWith('desk:')).length,
    0,
    'a new card is no news to a chain',
  );
  store.replaceSource('desk', { nodes: [], edges: [] });
  assert.equal(await freshBoards(store, cfg), true, 'boards missing after a deploy come with the next question');
  assert.equal(
    await freshBoards(store, { ...cfg, AUTH_ADMIN_URL: 'http://127.0.0.1:1' }, { log: { warn() {} } }),
    null,
  );
  assert.ok(store.getNode('desk:board:desk'), 'boards that can’t be read stay as they were');
});

test('with prompts left out, a title that is the prompt’s first line is too', (t) => {
  const w = world(
    t,
    { c: { ...SORT, panes: SORT.panes.map((p) => (p.id === 'say' ? { ...p, title: 'Reply to Dr Lee' } : p)) } },
    { say: 'Reply to Dr Lee' },
  );
  const c = w.d.list(E).find((b) => b.id === 'c');
  w.d.put(E, 'c', { ...c, name: 'Chain: Reply to Dr Lee' });
  w.load({ prompts: false });
  assert.ok(!JSON.stringify(w.store.snapshot()).includes('Dr Lee'));
});

test('a folded chain doesn’t carry a private card’s title in its board’s name', (t) => {
  const w = world(
    t,
    {
      fb: {
        panes: [
          pane('fb', 'feedback'),
          pane('tick', 'arrival', { watch: 'ticket' }),
          pane('go', 'chain', { board: 'inner', title: 'Chain: SECRET' }),
        ],
        cables: [cord('fb', 'events', 'tick', 'events'), cord('tick', 'text', 'go', 'text')],
      },
      inner: {
        panes: [pane('in', 'enter'), pane('s', 'ai', { title: 'SECRET' })],
        cables: [cord('in', 'text', 's', 'text')],
      },
    },
    {},
  );
  const b = w.d.list(E).find((x) => x.id === 'inner');
  assert.equal(w.d.put(E, 'inner', { ...b, name: 'Chain: SECRET' }).status, 200);
  assert.ok(!JSON.stringify(w.view()).includes('SECRET'));
});

test('a path goes through a chain by its In and Out cards, not by the board', (t) => {
  const one = (id) => ({ panes: [pane(id, 'chain', { board: 'inner', title: 'X' })], cables: [] });
  const w = world(
    t,
    {
      a: one('c1'),
      b: one('c2'),
      inner: {
        panes: [pane('in', 'enter'), pane('s', 'ai', { title: 'S' }), pane('out', 'leave')],
        cables: [cord('in', 'text', 's', 'text'), cord('s', 'text', 'out', 'text')],
      },
    },
    {},
  );
  assert.deepEqual(
    w.store.findPath('desk:card:c1', 'desk:card:s').steps.map((s) => s.rel),
    ['FEEDS', 'FEEDS'],
  );
  assert.ok(!w.store.findPath('desk:card:c1', 'desk:card:c2').steps.some((s) => s.rel === 'RUNS'));
});

test('a note made just now stands in until pieces is read, and doesn’t replace the real one', (t) => {
  const w = world(t);
  w.d.put(E, 'n', {
    name: 'n',
    layout: {
      panes: [pane('k', 'ai', { title: 'K' }), pane('nn', 'note', { piece: 'newnote1', title: 'Fresh' })],
      cables: [cord('k', 'text', 'nn', 'text')],
    },
  });
  w.load();
  assert.equal(w.store.getNode('pieces:note:newnote1').label, 'Fresh');
  assert.ok(w.out('desk:card:k').includes('FEEDS pieces:note:newnote1'));
  assert.equal(w.store.getNode('pieces:note:abcd1234').text, 'See [[Night sky]]');
});

test('one read for all who ask at once, a rest after a failure, and another try when the links couldn’t be made', async (t) => {
  const w = world(t),
    log = { warn() {} },
    g = desk.toGraph(w.view());
  let n = 0,
    at = 0,
    bad = false;
  const pull = async (cfg, f, { have }) => {
    n++;
    if (bad) throw new Error('stalled');
    return have === 's' ? null : { ...g, stamp: 's' };
  };
  const fresh = makeFreshen(w.store, {}, { pull, enabled: true, log, now: () => at });
  await Promise.all([fresh(), fresh(), fresh()]);
  assert.equal(n, 1);
  await fresh();
  assert.equal(n, 2);
  bad = true;
  await fresh();
  await fresh();
  assert.equal(n, 3, 'no second wait');
  bad = false;
  at = 31_000;
  await fresh();
  assert.equal(n, 4);
  w.store.replaceSource('desk', { ...g, stamp: 's' });
  assert.equal(w.store.stampOf('desk'), '', 'not done until links and search are');
});

test('a card can be named by its title', async (t) => {
  const w = world(t);
  w.store.replaceSource('garden', {
    nodes: [{ id: 'garden:thought:t2', type: 'thought', label: 'Boxes', text: 'say which box' }],
  });
  w.store.finishSync(link(w.store.snapshot().nodes));
  const app = createApp(w.store, { token: TOKEN });
  await new Promise((ok) => app.listen(0, '127.0.0.1', ok));
  t.after(() => app.close());
  const p = await (
    await fetch(`http://127.0.0.1:${app.address().port}/api/path?from=Say which box&to=Parts log`, {
      headers: { authorization: `Bearer ${TOKEN}` },
    })
  ).json();
  assert.equal(p.from, 'desk:card:say');
  assert.equal(p.path.steps.length, 1);
});
