import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createApp } from '../src/server.js';
import { openStore } from '../src/store.js';
import { link } from '../src/linker.js';
import { syncAll } from '../src/sync.js';
import { tempStore, fakeFetch, CFG } from './helpers.js';

const TOKEN = 'x'.repeat(40);

async function boot(t) {
  const { store, cleanup } = tempStore();
  const f = fakeFetch();
  const syncNow = () => syncAll(store, CFG, { fetchImpl: f, log: { warn() {} } });
  await syncNow();
  const server = createApp(store, { token: TOKEN, syncNow });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  t.after(() => {
    server.close();
    cleanup();
  });
  const base = `http://127.0.0.1:${server.address().port}`;
  const call = (p, { method = 'GET', body, token = TOKEN } = {}) =>
    fetch(base + p, {
      method,
      headers: {
        ...(token ? { authorization: `Bearer ${token}` } : {}),
        ...(body ? { 'content-type': 'application/json' } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
  const rpc = async (method, params, id = 1) =>
    (await call('/mcp', { method: 'POST', body: { jsonrpc: '2.0', id, method, params } })).json();
  return { call, rpc };
}

import { makeTasks, makeThoughts } from '../src/tasks.js';

test('everything but /healthz needs the token', async (t) => {
  const { call } = await boot(t);
  assert.equal((await call('/healthz', { token: null })).status, 200);
  for (const p of ['/api/stats', '/api/search?q=matrix']) {
    assert.equal((await call(p, { token: null })).status, 401);
    assert.equal((await call(p, { token: 'y'.repeat(40) })).status, 401);
  }
  assert.equal((await call('/mcp', { method: 'POST', token: null, body: {} })).status, 401);
});

test('the read API: search, a node with its links, a path, a list and stats', async (t) => {
  const { call } = await boot(t);
  const s = await (await call('/api/search?q=portal')).json();
  assert.ok(s.results.some((r) => r.id === 'invento:item:1'));
  const n = await (await call('/api/node?id=' + encodeURIComponent('invento:box:10'))).json();
  assert.ok(n.in.some((i) => i.rel === 'IN_BOX' && i.node.id === 'invento:item:2'));
  assert.equal((await call('/api/node?id=nope')).status, 404);
  const p = await (await call('/api/path?from=Touch%20sensing&to=P-001')).json();
  assert.equal(p.from, 'garden:thought:cccc3333');
  assert.equal(p.path.nodes.at(-1).id, 'invento:box:10');
  const tags = await (await call('/api/nodes?type=tag')).json();
  assert.ok(tags.nodes.some((x) => x.id === 'tag:light bars'));
  const st = await (await call('/api/stats')).json();
  assert.equal(st.nodes.item, 4);
  assert.deepEqual(
    st.sources.map((x) => x.source),
    ['garden', 'invento'],
  );
  const sync = await (await call('/api/sync', { method: 'POST' })).json();
  assert.equal(sync.invento.ok, true);
});

test('MCP: initialize, list tools, call them; notifications get 202 and bad calls an error', async (t) => {
  const { call, rpc } = await boot(t);
  const init = await rpc('initialize', {
    protocolVersion: '2025-06-18',
    capabilities: {},
    clientInfo: { name: 'test', version: '1' },
  });
  assert.equal(init.result.serverInfo.name, 'hetu');
  assert.equal(init.result.serverInfo.title, 'Hetu (河图)');
  const note = await call('/mcp', { method: 'POST', body: { jsonrpc: '2.0', method: 'notifications/initialized' } });
  assert.equal(note.status, 202);
  const list = await rpc('tools/list', {});
  assert.deepEqual(
    list.result.tools.map((x) => x.name),
    ['search', 'get_node', 'find_path', 'list_nodes', 'graph_stats', 'sync_now'],
  );
  const hit = await rpc('tools/call', { name: 'search', arguments: { query: 'lamplight' } });
  assert.ok(hit.result.structuredContent.results.some((r) => r.id === 'garden:thought:bbbb2222'));
  const node = await rpc('tools/call', { name: 'get_node', arguments: { id: 'tag:light bars' } });
  assert.ok(node.result.structuredContent.in.length >= 4);
  const missing = await rpc('tools/call', { name: 'get_node', arguments: { id: 'nope' } });
  assert.equal(missing.result.isError, true);
  const path = await rpc('tools/call', { name: 'find_path', arguments: { from: 'lamplight', to: 'closet shelf' } });
  assert.ok(path.result.structuredContent.path.steps.length >= 2);
  assert.equal((await rpc('nope/method', {})).error.code, -32601);
  assert.equal((await call('/mcp')).status, 405);
});

test('a node with more links than shown says so', async () => {
  const { tempStore: ts } = await import('./helpers.js');
  const { store, cleanup } = ts();
  try {
    const items = Array.from({ length: 5 }, (_, i) => ({
      id: i + 1,
      name: `Thing ${i}`,
      tags: ['many'],
      inventory_id: 1,
    }));
    const { toGraph } = await import('../src/adapters/invento.js');
    store.replaceSource('invento', toGraph({ inventories: [{ id: 1, name: 'Inv' }], boxes: [], items }));
    store.finishSync([]);
    assert.match(store.getNode('tag:many', { limit: 3 }).truncated, /first 3/);
    assert.equal(store.getNode('tag:many').truncated, undefined);
  } finally {
    cleanup();
  }
});

test("results carry what a question needs: app ids, an item's box, a box's place, the matching words", async () => {
  const { tempStore: ts, fakeFetch: ff, CFG: cfg } = await import('./helpers.js');
  const { syncAll: sa } = await import('../src/sync.js');
  const { store, cleanup } = ts();
  try {
    await sa(store, cfg, { fetchImpl: ff(), log: { warn() {} } });
    const hit = store.search('portal')[0];
    assert.equal(hit.app_id, 1);
    assert.equal(hit.box, 'P-002');
    assert.match(hit.match, /Portal/);
    const box = store.getNode('tag:light bars').in.find((i) => i.node.type === 'item').node;
    assert.ok('box' in box && Array.isArray(box.tags));
    assert.match(store.search('closet', { type: 'box' })[0].place, /closet/i);
    assert.equal(store.search('lamplight', { type: 'thought' })[0].app_id, 'bbbb2222');
  } finally {
    cleanup();
  }
});

test("a change made through an app's tool refreshes the graph at once; a read does not", async (t) => {
  const { tempStore: ts } = await import('./helpers.js');
  const { makeMcp } = await import('../src/mcp.js');
  const { store, cleanup } = ts();
  t.after(cleanup);
  let syncs = 0;
  const relay = {
    list: async () => ({ tools: [] }),
    readOnly: async (n) => n === 'invento_search_items',
    call: async () => ({ content: [{ type: 'text', text: 'done' }] }),
  };
  const mcp = makeMcp(store, {
    relay,
    syncNow: async () => {
      syncs++;
      return {};
    },
  });
  const call = (name) => mcp.handle({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: {} } });
  await call('invento_search_items');
  assert.equal(syncs, 0);
  const r = await call('invento_add_item');
  assert.equal(syncs, 1);
  assert.match(r.result.content.at(-1).text, /graph is updated/);
});

test('search can match any word, for checking a list of parts at once; items carry their box name and place', async () => {
  const { tempStore: ts, fakeFetch: ff, CFG: cfg } = await import('./helpers.js');
  const { syncAll: sa } = await import('../src/sync.js');
  const { store, cleanup } = ts();
  try {
    await sa(store, cfg, { fetchImpl: ff(), log: { warn() {} } });
    assert.deepEqual(
      store.search('multimeter portal', { type: 'item' }).map((x) => x.id),
      [],
    );
    assert.deepEqual(
      store
        .search('multimeter portal', { type: 'item', any: true })
        .map((x) => x.id)
        .sort(),
      ['invento:item:1', 'invento:item:4'],
    );
    const portal = store.search('portal', { type: 'item' })[0];
    assert.equal(portal.box_name, 'Controllers');
    assert.equal(portal.place, 'closet  shelf');
  } finally {
    cleanup();
  }
});

test('tools say when they cannot help: no words, a wrong kind, more matches than shown; all are marked read-only', async () => {
  const { tempStore: ts } = await import('./helpers.js');
  const { makeMcp } = await import('../src/mcp.js');
  const { toGraph } = await import('../src/adapters/invento.js');
  const { store, cleanup } = ts();
  try {
    const items = Array.from({ length: 5 }, (_, i) => ({
      id: i + 1,
      name: `Widget ${i}`,
      tags: ['parts'],
      inventory_id: 1,
    }));
    store.replaceSource('invento', toGraph({ inventories: [{ id: 1, name: 'Inv' }], boxes: [], items }));
    store.finishSync([]);
    const mcp = makeMcp(store);
    const call = async (name, args) =>
      (await mcp.handle({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } })).result;
    for (const args of [{ query: '' }, {}, { query: '  ...  ' }])
      assert.match((await call('search', args)).content[0].text, /needs some words/, JSON.stringify(args));
    assert.match(
      (await call('search', { query: 'widget', type: 'items' })).content[0].text,
      /type must be one of: item, box/,
    );
    assert.match((await call('list_nodes', { type: 'boxes' })).content[0].text, /type must be one of/);
    assert.equal((await call('list_nodes', { type: 'item' })).structuredContent.nodes.length, 5);
    const few = (await call('search', { query: 'widget', limit: 3 })).structuredContent;
    assert.equal(few.results.length, 3);
    assert.match(few.more, /first 3/);
    assert.equal((await call('search', { query: 'widget', limit: 10 })).structuredContent.more, undefined);
    assert.equal(
      (await call('search', { query: 'widget', limit: 2.5 })).structuredContent.results.length,
      2,
      'a fractional limit is rounded down',
    );
    assert.equal((await call('list_nodes', { type: 'item', limit: 1.7 })).structuredContent.nodes.length, 1);
    assert.equal(
      (await call('search', { query: 'widget', type: null })).structuredContent.results.length,
      5,
      'type null means any kind',
    );
    assert.ok(mcp.tools.every((t) => t.annotations?.readOnlyHint === true));
  } finally {
    cleanup();
  }
});

test('find_path does not join two items just because they are in the same inventory', async () => {
  const { tempStore: ts } = await import('./helpers.js');
  const { toGraph } = await import('../src/adapters/invento.js');
  const { store, cleanup } = ts();
  try {
    const items = [
      { id: 1, name: 'Alpha', tags: ['red'], inventory_id: 1 },
      { id: 2, name: 'Beta', tags: ['blue'], inventory_id: 1 },
      { id: 3, name: 'Gamma', tags: ['red'], inventory_id: 1 },
    ];
    store.replaceSource('invento', toGraph({ inventories: [{ id: 1, name: 'Inv' }], boxes: [], items }));
    store.finishSync([]);
    assert.equal(store.findPath('invento:item:1', 'invento:item:2'), null, 'only the inventory joins them');
    assert.deepEqual(
      store.findPath('invento:item:1', 'invento:item:3').nodes.map((n) => n.id),
      ['invento:item:1', 'tag:red', 'invento:item:3'],
    );
    assert.equal(
      store.findPath('invento:item:1', 'invento:inventory:1').steps.length,
      1,
      'the inventory itself is still reachable as an end',
    );
    assert.equal(store.findPath('invento:inventory:1', 'invento:item:2').steps.length, 1, 'and as a start');
  } finally {
    cleanup();
  }
});

test('/api/new: for the desk on this server only, and pulls from the apps first when its copy is old', async (t) => {
  const store = openStore(':memory:');
  let synced = 0;
  const app = createApp(store, {
    token: 'g'.repeat(32),
    deskToken: 'd'.repeat(32),
    syncNow: async () => {
      synced++;
      store.replaceSource('invento', { nodes: [{ id: 'invento:item:1', type: 'item', label: 'x' }] });
    },
  });
  await new Promise((r) => app.listen(0, '127.0.0.1', r));
  t.after(() => app.close());
  const get = (q, headers) => fetch(`http://127.0.0.1:${app.address().port}/api/new?${q}`, { headers });
  const mine = { authorization: `Bearer ${'d'.repeat(32)}` },
    since = 'since=2026-01-01T00:00:00.000Z';
  assert.equal((await get(since, {})).status, 401);
  assert.equal((await get(since, { ...mine, 'x-forwarded-for': '1.2.3.4' })).status, 401);
  assert.equal((await get('since=yesterday', mine)).status, 400);
  assert.deepEqual(await (await get(`${since}&fresh=3`, mine)).json(), { nodes: [] });
  await get(`${since}&fresh=3`, mine);
  assert.equal(synced, 1, "a fresh copy isn't pulled again");
  const other = await fetch(`http://127.0.0.1:${app.address().port}/api/stats`, { headers: mine });
  assert.equal(other.status, 401, "the desk's token opens nothing else here");
});

test('/api/items: Invento’s items for the desk on this server only, read again when its copy is old', async (t) => {
  const store = openStore(':memory:');
  const asked = [];
  const item = {
    id: 'invento:item:1',
    type: 'item',
    label: 'Lantern',
    props: { qty: 2, tags: ['light'], box_id: 3, box: 'F-002', box_name: 'Camping kit', photo: 'x.jpg' },
  };
  const app = createApp(store, {
    token: 'g'.repeat(32),
    deskToken: 'd'.repeat(32),
    syncNow: async (only) => {
      asked.push(only);
      store.replaceSource('invento', {
        nodes: [
          item,
          {
            id: 'invento:box:3',
            type: 'box',
            label: 'F-002 Camping kit',
            props: { code: 'F-002', name: 'Camping kit' },
          },
        ],
      });
    },
  });
  await new Promise((r) => app.listen(0, '127.0.0.1', r));
  t.after(() => app.close());
  const get = (q, headers) => fetch(`http://127.0.0.1:${app.address().port}/api/items${q}`, { headers }),
    mine = { authorization: `Bearer ${'d'.repeat(32)}` };
  assert.equal((await get('', {})).status, 401);
  assert.equal((await get('', { ...mine, 'x-forwarded-for': '1.2.3.4' })).status, 401);
  assert.deepEqual(await (await get('', mine)).json(), { ok: false, at: null, boxes: [], items: [] });
  const r = await (await get('?fresh=1', mine)).json();
  await get('?fresh=1', mine);
  assert.deepEqual(asked, ['invento'], 'only Invento, and not again within the minute');
  assert.equal(r.ok, true);
  assert.deepEqual(r.boxes, [{ id: '3', code: 'F-002', name: 'Camping kit' }]);
  assert.deepEqual(r.items, [
    {
      id: '1',
      name: 'Lantern',
      qty: 2,
      tags: ['light'],
      notes: '',
      url: '',
      box: '3',
      box_name: 'Camping kit',
      photo: 'x.jpg',
    },
  ]);
  store.syncFailed('invento', 'connect ECONNREFUSED');
  const late = await (await get('', mine)).json();
  assert.deepEqual(
    [late.ok, late.items.length, late.at],
    [false, 1, r.at],
    'while Invento is down: what it said last, and when',
  );
});

test('/api/tasks: the to-do app’s sync, for the desk on this server only', async (t) => {
  const seen = [],
    todo = http.createServer(async (q, r) => {
      let b = '';
      for await (const c of q) b += c;
      seen.push([q.method, q.url, q.headers.authorization, b]);
      r.writeHead(200, { 'content-type': 'application/json' });
      r.end('{"docs":[]}');
    });
  await new Promise((r) => todo.listen(0, '127.0.0.1', r));
  t.after(() => todo.close());
  const tasks = makeTasks({ TODO_URL: `http://127.0.0.1:${todo.address().port}/`, TODO_RELAY_TOKEN: 'r'.repeat(32) }),
    start = async (more) => {
      const app = createApp(openStore(':memory:'), { token: 'g'.repeat(32), deskToken: 'd'.repeat(32), ...more });
      await new Promise((r) => app.listen(0, '127.0.0.1', r));
      t.after(() => app.close());
      return (q, o) => fetch(`http://127.0.0.1:${app.address().port}/api/tasks${q}`, o);
    };
  const get = await start({ tasks }),
    headers = { authorization: `Bearer ${'d'.repeat(32)}`, 'content-type': 'application/json' };
  for (const bad of [
    {},
    { headers: { ...headers, 'x-forwarded-for': '1.2.3.4' } },
    { headers: { authorization: `Bearer ${'g'.repeat(32)}` } },
  ])
    assert.equal((await get('', bad)).status, 401);
  assert.equal(seen.length, 0);
  assert.equal((await get('?since=7', { headers })).status, 200);
  assert.deepEqual(seen.pop(), ['GET', '/export/sync?since=7', `Bearer ${'r'.repeat(32)}`, '']);
  assert.equal((await get('', { method: 'POST', headers, body: '{"docs":[{"id":"a"}]}' })).status, 200);
  assert.equal(seen.pop()[3], '{"docs":[{"id":"a"}]}');
  assert.equal((await get('', { method: 'POST', headers, body: '{}' })).status, 400);
  todo.close();
  todo.closeAllConnections();
  assert.equal((await get('', { headers })).status, 502);
  assert.equal((await (await start({}))('', { headers })).status, 404);
  assert.equal(makeTasks({ TODO_URL: 'http://x' }), null);
});
test('/api/garden: the garden’s sync, the same way, and never the to-do app’s', async (t) => {
  const seen = [],
    syncs = [],
    garden = http.createServer((q, r) => {
      seen.push([q.method, q.url, q.headers.authorization]);
      r.writeHead(200, { 'content-type': 'application/json' });
      r.end('{"docs":[]}');
    });
  await new Promise((r) => garden.listen(0, '127.0.0.1', r));
  t.after(() => garden.close());
  const app = createApp(openStore(':memory:'), {
    token: 'g'.repeat(32),
    deskToken: 'd'.repeat(32),
    syncNow: async (n) => syncs.push(n),
    thoughts: makeThoughts({
      GARDEN_URL: `http://127.0.0.1:${garden.address().port}`,
      GARDEN_RELAY_TOKEN: 'r'.repeat(32),
    }),
  });
  await new Promise((r) => app.listen(0, '127.0.0.1', r));
  t.after(() => app.close());
  const get = (p, token, more) =>
    fetch(`http://127.0.0.1:${app.address().port}${p}`, {
      headers: { authorization: `Bearer ${token.repeat(32)}` },
      ...more,
    });
  assert.equal((await get('/api/garden', 'g')).status, 401);
  assert.equal((await get('/api/tasks', 'd')).status, 404);
  assert.equal(seen.length, 0);
  assert.equal((await get('/api/garden?since=7', 'd')).status, 200);
  assert.deepEqual(seen, [['GET', '/export/sync?since=7', `Bearer ${'r'.repeat(32)}`]]);
});

test('/api/words and /api/thing: names for the desk’s notes, on this server only, and what mentions a thing', async (t) => {
  const store = openStore(':memory:');
  store.replaceSource('invento', {
    nodes: [
      { id: 'invento:item:45', type: 'item', label: 'Hot glue gun, orange', props: { named: true, box_name: 'Parts' } },
    ],
  });
  store.replaceSource('pieces', {
    nodes: [{ id: 'pieces:note:n1', type: 'note', label: 'Shelf', text: 'The hot glue gun is empty.' }],
  });
  store.finishSync(link(store.snapshot().nodes));
  const app = createApp(store, { token: 'g'.repeat(32), deskToken: 'd'.repeat(32) });
  await new Promise((r) => app.listen(0, '127.0.0.1', r));
  t.after(() => app.close());
  const get = (q, headers = { authorization: `Bearer ${'d'.repeat(32)}` }) =>
    fetch(`http://127.0.0.1:${app.address().port}/api/${q}`, { headers });
  for (const q of ['words', 'thing?id=invento:item:45']) {
    assert.equal((await get(q, {})).status, 401);
    assert.equal(
      (await get(q, { authorization: `Bearer ${'d'.repeat(32)}`, 'x-forwarded-for': '1.2.3.4' })).status,
      401,
    );
  }
  assert.deepEqual(
    (await (await get('words')).json()).things.find((x) => x.type === 'item'),
    {
      id: 'invento:item:45',
      type: 'item',
      label: 'Hot glue gun, orange',
      about: 'Parts',
      names: ['Hot glue gun, orange', 'Hot glue gun'],
    },
  );
  const r = await (await get('thing?id=invento:item:45')).json();
  assert.equal(r.thing.label, 'Hot glue gun, orange');
  assert.deepEqual(
    r.mentions.map((m) => [m.id, m.says.word]),
    [['pieces:note:n1', 'hot glue gun']],
  );
  assert.equal((await get('thing?id=invento:item:9')).status, 404);
});

test('/api/around: what cards and notes are linked to, both ways, on this server only, without how cards stand on boards', async (t) => {
  const store = openStore(':memory:');
  store.replaceSource('invento', {
    nodes: [
      {
        id: 'invento:box:1',
        type: 'box',
        label: 'Parts',
        url: 'https://invento.example/b/F-001',
        props: { code: 'F-001' },
      },
    ],
  });
  store.replaceSource('pieces', {
    nodes: [{ id: 'pieces:note:n1', type: 'note', label: 'Plan', text: 'SECRETTEXT is in F-001.' }],
  });
  store.replaceSource('desk', {
    nodes: [{ id: 'desk:board:b', type: 'board', label: 'B' }],
    edges: [{ src: 'pieces:note:n1', rel: 'ON_BOARD', dst: 'desk:board:b' }],
  });
  store.finishSync(link(store.snapshot().nodes));
  const app = createApp(store, { token: 'g'.repeat(32), deskToken: 'd'.repeat(32) });
  await new Promise((r) => app.listen(0, '127.0.0.1', r));
  t.after(() => app.close());
  const get = (q, headers = { authorization: `Bearer ${'d'.repeat(32)}` }) =>
    fetch(`http://127.0.0.1:${app.address().port}/api/around${q}`, { headers });
  assert.equal((await get('?id=pieces:note:n1', {})).status, 401);
  assert.equal(
    (await get('?id=pieces:note:n1', { authorization: `Bearer ${'d'.repeat(32)}`, 'x-forwarded-for': '1.2.3.4' }))
      .status,
    401,
  );
  assert.equal((await get('')).status, 400);
  assert.equal((await get(`?${'id=x&'.repeat(25)}`)).status, 400);
  const { around } = await (await get('?id=pieces:note:n1&id=invento:box:1&id=gone')).json();
  assert.deepEqual(around['pieces:note:n1'], [
    { rel: 'MENTIONS', thing: { id: 'invento:box:1', type: 'box', label: 'Parts', code: 'F-001' } },
  ]);
  assert.deepEqual(around['invento:box:1'], [
    { rel: 'MENTIONS', back: true, thing: { id: 'pieces:note:n1', type: 'note', label: 'Plan' } },
  ]);
  assert.equal(around.gone, undefined);
  assert.doesNotMatch(JSON.stringify(around), /SECRET|https:/);
});
