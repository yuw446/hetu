import test from 'node:test';
import assert from 'node:assert/strict';
import { syncAll } from '../src/sync.js';
import { link } from '../src/linker.js';
import { makeRelay } from '../src/relay.js';
import { makeMcp } from '../src/mcp.js';
import { tempStore, fixture } from './helpers.js';

const quiet = { warn() {}, error() {} };
const CFG = { GARDEN_URL: 'http://garden.local', GARDEN_TOKEN: 'g', ERB_URL: 'http://erb.local', ERB_TOKEN: 'e' };
const garden = {
  app: 'garden',
  base_url: 'https://garden.example.test',
  thoughts: [
    {
      id: 'tea00001',
      title: 'Ginseng',
      body: 'Bought a root at the market.',
      tags: [],
      links: [],
      sources: [],
      growth: [],
      updated: 1766300000000,
    },
    {
      id: 'tea00002',
      title: 'Winter cold',
      body: 'Tried 小柴胡汤 when the chills came and went.',
      tags: ['ma huang'],
      links: [],
      sources: [],
      growth: [],
      updated: 1766300000000,
    },
  ],
};
const fetchBoth = async (url, opts) => {
  if (url === 'http://garden.local/export/graph' && opts.headers.authorization === 'Bearer g')
    return Response.json(garden);
  if (url === 'http://erb.local/export/graph' && opts.headers.authorization === 'Bearer e')
    return Response.json(fixture('erb'));
  return new Response('no', { status: 404 });
};

test('erb joins the graph: a thought named after an herb is ABOUT it, a formula written in a thought is MENTIONED, a tag named after an herb is ABOUT it', async (t) => {
  const { store, cleanup } = tempStore();
  t.after(cleanup);
  const r = await syncAll(store, CFG, { fetchImpl: fetchBoth, log: quiet });
  assert.equal(r.erb.ok, true, JSON.stringify(r));
  const out = (id) => store.getNode(id).out.map((o) => `${o.rel} ${o.node.id}`);
  assert.ok(out('garden:thought:tea00001').includes('ABOUT erb:herb:ren-shen'));
  assert.ok(!out('garden:thought:tea00001').includes('MENTIONS erb:herb:ren-shen'), 'no mention on top of ABOUT');
  const m = store.getNode('garden:thought:tea00002').out.find((o) => o.node.id === 'erb:formula:xiao-chai-hu-tang');
  assert.deepEqual([m.rel, m.edge], ['MENTIONS', { inferred: true }]);
  assert.ok(out('tag:ma huang').includes('ABOUT erb:herb:ma-huang'), 'toneless pinyin names match a tag');
  // From the thought to the herbs in the formula it mentions.
  const p = store.findPath('garden:thought:tea00002', 'erb:herb:huang-qin');
  assert.deepEqual(
    p.steps.map((s) => s.rel),
    ['MENTIONS', 'CONTAINS'],
  );
});

test('search finds erb nodes by hanzi, pinyin or English, with the id erb_… tools take', async (t) => {
  const { store, cleanup } = tempStore();
  t.after(cleanup);
  await syncAll(store, CFG, { fetchImpl: fetchBoth, log: quiet });
  for (const q of ['人参', 'ren shen', 'ginseng'])
    assert.equal(store.search(q, { type: 'herb' })[0]?.id, 'erb:herb:ren-shen', q);
  const hit = store.search('小柴胡汤', { type: 'formula' })[0];
  assert.equal(hit.app_id, 'xiao-chai-hu-tang');
  assert.equal(hit.pinyin, 'xiǎo chái hú tāng');
});

test("erb's tools pass through as erb_…, with graph ids turned into erb's own", async () => {
  const calls = [];
  const fetchImpl = async (url, opts) => {
    const m = JSON.parse(opts.body);
    calls.push([url, m]);
    const result =
      m.method === 'tools/list'
        ? {
            tools: [
              { name: 'get_herb', inputSchema: { type: 'object' }, annotations: { readOnlyHint: true } },
              { name: 'board_update', inputSchema: { type: 'object' } },
            ],
          }
        : { content: [{ type: 'text', text: 'ok' }] };
    return Response.json({ jsonrpc: '2.0', id: m.id, result });
  };
  const relay = makeRelay([{ prefix: 'erb', label: 'erb', url: 'http://erb.local/mcp', token: 'r' }], { fetchImpl });
  assert.deepEqual(
    (await relay.list()).tools.map((x) => x.name),
    ['erb_get_herb', 'erb_board_update'],
  );
  await relay.call('erb_get_herb', { herb: 'erb:herb:ren-shen' });
  assert.deepEqual(calls.at(-1)[1].params, { name: 'get_herb', arguments: { herb: 'ren-shen' } });
  assert.equal(await relay.readOnly('erb_get_herb'), true);
  assert.equal(await relay.readOnly('erb_board_update'), false);
});

test("linker: short or common words don't link by chance; one-letter hanzi never match", () => {
  const nodes = [
    { id: 'erb:herb:x', type: 'herb', label: '参 X', props: { names: ['参', 'Xy'] } },
    { id: 'garden:thought:1', type: 'thought', label: 'Notes', text: '参加 Xy test', props: {} },
  ];
  assert.deepEqual(link(nodes), []);
});

test("the graph's own search tool offers the erb kinds", () => {
  const mcp = makeMcp({ search() {}, syncedAt() {} });
  const kinds = mcp.tools.find((x) => x.name === 'search').inputSchema.properties.type.enum;
  for (const k of ['herb', 'formula', 'pattern', 'symptom']) assert.ok(kinds.includes(k), k);
});
