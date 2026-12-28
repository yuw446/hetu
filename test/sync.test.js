import test from 'node:test';
import assert from 'node:assert/strict';
import { scheduleSync, syncAll } from '../src/sync.js';
import { tempStore, fakeFetch, fixture, CFG } from './helpers.js';
import { openStore } from '../src/store.js';

const quiet = { warn() {}, error() {} };
const rels = (store, src) => store.getNode(src).out.map((o) => `${o.rel} ${o.node.id}`);

test('one sync joins the apps: shared tags, ABOUT, box codes, [[links]] and name mentions', async (t) => {
  const { store, cleanup } = tempStore();
  t.after(cleanup);
  const r = await syncAll(store, CFG, { fetchImpl: fakeFetch(), log: quiet });
  assert.equal(r.invento.ok, true);
  assert.equal(r.garden.ok, true);

  const tag = store.getNode('tag:light bars');
  const users = tag.in.map((i) => i.node.id).sort();
  assert.deepEqual(
    users,
    ['garden:thought:aaaa1111', 'garden:thought:bbbb2222', 'invento:item:1', 'invento:item:2'],
    'one tag across both apps, plus the thought named after it',
  );
  assert.ok(rels(store, 'garden:thought:aaaa1111').includes('ABOUT tag:light bars'));
  assert.ok(
    rels(store, 'garden:thought:aaaa1111').includes('MENTIONS invento:box:10'),
    'P-001 in the text links to the box',
  );
  assert.ok(rels(store, 'invento:item:1').includes('MENTIONS garden:thought:bbbb2222'), '[[Lamplight]] in item notes');
  const inferred = store.getNode('garden:thought:aaaa1111').out.find((o) => o.node.id === 'invento:item:1');
  assert.deepEqual(inferred.edge, { inferred: true }, 'an item named in a growth ring is a guessed mention');
  assert.ok(
    !rels(store, 'garden:thought:aaaa1111').includes('MENTIONS invento:item:3'),
    'unnamed items are never matched by their tags',
  );
});

test('how two things connect: from a thought to the box its parts are in', async (t) => {
  const { store, cleanup } = tempStore();
  t.after(cleanup);
  await syncAll(store, CFG, { fetchImpl: fakeFetch(), log: quiet });
  const p = store.findPath('garden:thought:cccc3333', 'place:closet shelf');
  assert.ok(p, 'there is a path');
  assert.equal(p.nodes[0].id, 'garden:thought:cccc3333');
  assert.equal(p.nodes.at(-1).id, 'place:closet shelf');
  assert.equal(p.steps.length, p.nodes.length - 1);
  assert.equal(store.findPath('garden:thought:cccc3333', 'nope'), null);
});

test('search matches word prefixes, across apps, and can be limited to one kind', async (t) => {
  const { store, cleanup } = tempStore();
  t.after(cleanup);
  await syncAll(store, CFG, { fetchImpl: fakeFetch(), log: quiet });
  const hits = store.search('matrix').map((h) => h.id);
  assert.ok(hits.includes('invento:item:1') && hits.includes('garden:thought:aaaa1111'));
  assert.deepEqual(
    store.search('matr', { type: 'item' }).map((h) => h.id),
    ['invento:item:1'],
  );
  assert.deepEqual(store.search('"); DROP TABLE nodes; --'), [], 'odd input is just words');
  assert.deepEqual(store.search(''), []);
});

test('an app that fails keeps its last good data, and the error shows in stats until it recovers', async (t) => {
  const { store, cleanup } = tempStore();
  t.after(cleanup);
  const f = fakeFetch();
  await syncAll(store, CFG, { fetchImpl: f, log: quiet });
  f.state.fail.add('garden');
  const r = await syncAll(store, CFG, { fetchImpl: f, log: quiet });
  assert.equal(r.garden.ok, false);
  assert.ok(store.getNode('garden:thought:aaaa1111'), 'garden thoughts are still there');
  assert.ok(
    rels(store, 'invento:item:1').includes('MENTIONS garden:thought:bbbb2222'),
    'links between apps are rebuilt from kept data',
  );
  assert.match(store.stats().sources.find((s) => s.source === 'garden').error, /ECONNREFUSED/);
  f.state.fail.clear();
  await syncAll(store, CFG, { fetchImpl: f, log: quiet });
  assert.equal(store.stats().sources.find((s) => s.source === 'garden').error, null);
});

test('an app that cannot be reached keeps its data, but one that refuses the token does not', async (t) => {
  const { store, cleanup } = tempStore();
  t.after(cleanup);
  await syncAll(store, CFG, { fetchImpl: fakeFetch(), log: quiet });
  const r = await syncAll(store, { ...CFG, INVENTO_TOKEN: 'wrong' }, { fetchImpl: fakeFetch(), log: quiet });
  assert.match(r.invento.error, /401/);
  assert.equal(store.getNode('invento:item:1'), null);
  assert.ok(store.getNode('garden:thought:aaaa1111'));
});

test('things removed in an app leave the graph, and tags nobody uses any more go with them', async (t) => {
  const { store, cleanup } = tempStore();
  t.after(cleanup);
  const data = { invento: fixture('invento'), garden: fixture('garden') };
  const f = fakeFetch(data);
  await syncAll(store, CFG, { fetchImpl: f, log: quiet });
  assert.ok(store.getNode('tag:jumpers'));
  data.invento.items = data.invento.items.filter((i) => i.id !== 3);
  data.garden.thoughts = data.garden.thoughts.filter((x) => x.id !== 'cccc3333');
  await syncAll(store, CFG, { fetchImpl: f, log: quiet });
  assert.equal(store.getNode('invento:item:3'), null);
  assert.equal(store.getNode('tag:jumpers'), null);
  assert.equal(store.getNode('garden:thought:cccc3333'), null);
  assert.ok(!store.getNode('garden:thought:bbbb2222').out.some((o) => o.node.id === 'garden:thought:cccc3333'));
  assert.deepEqual(store.search('mpr121'), []);
});

test('an app with no URL set is skipped', async (t) => {
  const { store, cleanup } = tempStore();
  t.after(cleanup);
  const r = await syncAll(
    store,
    { INVENTO_URL: CFG.INVENTO_URL, INVENTO_TOKEN: CFG.INVENTO_TOKEN },
    { fetchImpl: fakeFetch(), log: quiet },
  );
  assert.equal(r.garden, undefined);
  assert.equal(store.stats().nodes.thought, undefined);
});

test('an app that says the token or person may no longer read it is taken out of the graph', async (t) => {
  const { store, cleanup } = tempStore();
  t.after(cleanup);
  await syncAll(store, CFG, { fetchImpl: fakeFetch(), log: quiet });
  const r = await syncAll(store, { ...CFG, GARDEN_TOKEN: 'revoked' }, { fetchImpl: fakeFetch(), log: quiet });
  assert.equal(r.garden.dropped, true);
  assert.equal(store.getNode('garden:thought:aaaa1111'), null);
  assert.ok(store.getNode('invento:item:1'));
  assert.match(store.stats().sources.find((s) => s.source === 'garden').error, /401/);
});

test('an export that suddenly comes back empty keeps the last copy once, then is accepted', async (t) => {
  const { store, cleanup } = tempStore();
  t.after(cleanup);
  const data = { invento: fixture('invento'), garden: fixture('garden') };
  const f = fakeFetch(data);
  await syncAll(store, CFG, { fetchImpl: f, log: quiet });
  data.garden.thoughts = [];
  const r = await syncAll(store, CFG, { fetchImpl: f, log: quiet });
  assert.equal(r.garden.ok, false);
  assert.ok(store.getNode('garden:thought:aaaa1111'), 'kept');
  await syncAll(store, CFG, { fetchImpl: f, log: quiet });
  assert.equal(store.getNode('garden:thought:aaaa1111'), null, 'a second empty export is believed');
});

test('an app turned off (URL removed) leaves the graph', async (t) => {
  const { store, cleanup } = tempStore();
  t.after(cleanup);
  await syncAll(store, CFG, { fetchImpl: fakeFetch(), log: quiet });
  await syncAll(store, { ...CFG, GARDEN_URL: '' }, { fetchImpl: fakeFetch(), log: quiet });
  assert.equal(store.getNode('garden:thought:aaaa1111'), null);
  assert.ok(!store.stats().sources.some((s) => s.source === 'garden'));
});

test('odd records do not stop a sync, and search finds labels typed as stored', async (t) => {
  const { store, cleanup } = tempStore();
  t.after(cleanup);
  const data = { invento: fixture('invento'), garden: fixture('garden') };
  data.garden.thoughts.push({
    id: 'eeee5555',
    title: 'Ｆｕｌｌ width ①',
    body: null,
    updated: 1e20,
    created: 'x',
    growth: [{ text: 5 }],
  });
  data.invento.items.push({ id: 9, name: 42, notes: null, tags: [7], inventory_id: 2 });
  const r = await syncAll(store, CFG, { fetchImpl: fakeFetch(data), log: quiet });
  assert.equal(r.garden.ok, true);
  assert.equal(r.invento.ok, true);
  assert.deepEqual(
    store.search('Ｆｕｌｌ').map((x) => x.id),
    ['garden:thought:eeee5555'],
  );
});

test('the linker stays quick with many items and long thoughts', async () => {
  const { link } = await import('../src/linker.js');
  const nodes = [];
  for (let i = 0; i < 3000; i++)
    nodes.push({
      id: `invento:item:${i}`,
      type: 'item',
      label: `Widget model ${i}`,
      text: '',
      props: { named: true, notes: 'some notes here' },
    });
  const filler = 'lorem ipsum dolor sit amet '.repeat(400);
  for (let i = 0; i < 500; i++)
    nodes.push({
      id: `garden:thought:${i}`,
      type: 'thought',
      label: `Thought number ${i}`,
      text: filler + (i === 7 ? ' Widget model 42 ' : ''),
    });
  const t0 = Date.now();
  const edges = link(nodes);
  assert.ok(Date.now() - t0 < 4000, `took ${Date.now() - t0} ms`);
  assert.ok(edges.some((e) => e.src === 'garden:thought:7' && e.dst === 'invento:item:42'));
});

test('what an app adds later is new; what was there at the start, or comes back after an outage, is not', () => {
  const store = openStore(':memory:');
  const node = (id) => ({ id, type: 'item', label: id }),
    since = '2000-01-01T00:00:00.000Z';
  store.replaceSource('invento', { nodes: [node('a')] });
  assert.deepEqual(store.newSince(since), []);
  store.replaceSource('invento', { nodes: [node('a'), node('b')] });
  assert.deepEqual(
    store.newSince(since).map((n) => n.id),
    ['b'],
  );
  assert.deepEqual(store.newSince(store.newSince(since)[0].first_at), []);
  store.replaceSource('invento', { nodes: [] });
  store.replaceSource('invento', { nodes: [node('a'), node('b')] });
  assert.deepEqual(
    store.newSince(since).map((n) => n.id),
    ['b'],
    'b once, a never',
  );
  store.replaceSource('garden', { nodes: [{ id: 't0', type: 'thought', label: 't' }] });
  store.replaceSource('garden', {
    nodes: Array.from({ length: 260 }, (_, i) => ({ id: `t${i}`, type: 'thought', label: 't' })),
  });
  store.replaceSource('invento', { nodes: [node('a'), node('b'), node('c')] });
  assert.deepEqual(
    store.newSince(since, 'item').map((n) => n.id),
    ['b', 'c'],
    'many thoughts don’t crowd out an item',
  );
  store.close();
});

test('one app can be read by itself, and a full sync asked for meanwhile is still a full one', async (t) => {
  const { store, cleanup } = tempStore();
  t.after(cleanup);
  const f = fakeFetch(),
    run = scheduleSync(store, CFG, 0, { fetchImpl: f, log: quiet });
  await run();
  const whole = store.syncedAt(),
    tried = store.triedAt();
  await new Promise((r) => setTimeout(r, 5));
  f.state.calls.length = 0;
  const [one, again, all] = [run('invento'), run('invento'), run()];
  assert.deepEqual(Object.keys(await one).sort(), ['invento', 'linker']);
  assert.equal(f.state.calls.filter((u) => u.startsWith(CFG.INVENTO_URL)).length, 1, 'two pages that ask share one');
  assert.equal(store.syncedAt(), whole, 'Invento by itself doesn’t say all the apps were read');
  assert.equal(store.triedAt(), tried);
  await again;
  assert.ok((await all).garden.ok);
  assert.ok(
    store.getNode('garden:thought:aaaa1111').out.some((o) => o.node.id === 'invento:box:10'),
    'the links between apps are still there',
  );
});
