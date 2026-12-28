// Connected apps (src/agents/apps.js), against a pretend app: signing in, what agents may use and what asks Fran, and what happens after one read something.
import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import fs from 'node:fs';
import { PassThrough } from 'node:stream';
import { migrate } from '../../desk/boards/layout.js';
import { makeAppNet } from '../../src/agents/app-net.js';
import { scopesFrom } from '../../src/agents/app-signin.js';
import { TOOLS as OWN_TOOLS } from '../../src/agents/own.js';
import { ANSWER_TOOLS } from '../../../src/answers.js';
import { POLICY_ENV } from '../helpers.js';
import { DAY, FRAN, world } from './apps-world.js';
import { APP, ISSUER, READS } from './pretend-app.js';

test('Fran signs in once, and an agent looks something up with a yes', async (t) => {
  const w = await world(t);
  const { r, back, came } = await w.signIn();
  assert.equal(r.place, 'sign.example.net');
  assert.equal(r.host, 'app.example.net');
  assert.deepEqual(w.checks, ['link-app']);
  assert.equal(w.a.asked.scope, 'pages:read', 'only what reads');
  assert.equal(w.a.asked.resource, APP);
  assert.equal(came.headers.get('location'), '/?apps');
  const again = await w.call(back.pathname + back.search);
  assert.equal(again.status, 400, 'a way back counts once');

  const [x] = await w.apps();
  assert.deepEqual(
    x.tools.map((k) => [k.name, k.state, k.does]),
    [
      ['look_up', 'off', 'looks'],
      ['today', 'off', 'looks'],
      ['page', 'off', 'looks'],
      ['write', 'off', 'weighs'],
      ['silent', 'off', 'weighs'],
    ],
  );
  assert.deepEqual(x.lets, []);
  assert.equal((await w.set('look_up')).status, 200);
  assert.deepEqual((await w.tool('app_tools')).tools, [], 'nobody is let in yet');
  await w.let();
  assert.deepEqual(w.checks, ['link-app', 'let-app']);
  const [k, ...rest] = (await w.tool('app_tools')).tools;
  assert.equal(rest.length, 0);
  assert.equal(k.asks, 'session');
  assert.deepEqual((await w.tool('app_tools', {}, w.two)).tools, [], 'only the one that was let in');
  assert.equal((await w.tool('app_use', { tool: k.tool, inputs: { query: 'rice' } }, w.two)).state, 'not_done');

  const u = await w.tool('app_use', { tool: k.tool, inputs: { query: 'ri\u200bce' } });
  assert.equal(u.state, 'waiting');
  assert.equal(w.a.calls.length, 0, 'nothing went out');
  assert.deepEqual(w.asks()[0].input, [['query', 'ri[U+200B]ce']]);
  assert.equal(w.live.state(FRAN).connections.find((c) => c.conn === w.one).waiting, true);
  assert.equal((await w.answer(true)).status, 200);
  const got = await w.tool('app_use', { use: u.use });
  assert.equal(got.state, 'done');
  assert.equal(got.from_tool.text, 'Rice, 2 kg');
  assert.deepEqual(w.a.calls, [{ name: 'look_up', arguments: { query: 'ri\u200bce' } }]);
  assert.equal((await w.answer(true, u.use)).status, 404, 'a yes is for once');
  assert.equal((await w.tool('app_use', { use: u.use }, w.two)).status, 400, 'its answer is that agent’s');
});

test('no sign-in shows in an answer, on the desk or in the trail', async (t) => {
  const w = await world(t),
    tool = await w.ready();
  w.a.answer = () => ({ content: [{ type: 'text', text: 'secret-words' }] });
  const u = await w.tool('app_use', { tool, inputs: { query: 'my-question' } });
  await w.answer(true);
  const seen = JSON.stringify([
    await w.tool('app_use', { use: u.use }),
    await w.tool('app_tools'),
    await w.desk_('GET', ''),
    w.live.state(FRAN),
    w.log,
  ]);
  const held = [...w.a.access, ...w.a.refresh];
  assert.ok(held.length >= 2);
  for (const s of held) assert.ok(!seen.includes(s));
  const rows = JSON.stringify(
    w.db
      .prepare('SELECT * FROM desk_apps')
      .all()
      .map((r) => ({ ...r, box: Buffer.from(r.box).toString('latin1') })),
  );
  for (const s of held) assert.ok(!rows.includes(s), 'and not in the database as it is');
  const trail = JSON.stringify(w.log);
  assert.ok(!/secret-words|my-question|Finds pages/.test(trail), 'nor what was said');
  assert.ok(
    w.log.some(
      (x) => x.do === 'app-use' && x.phase === 'end' && x.ended === 'done' && x.tool === 'look_up' && x.gave === 12,
    ),
  );
});

test('a sign-in from elsewhere, an old one or another issuer’s connects nothing', async (t) => {
  const w = await world(t);
  const go = async () => (await w.desk_('POST', '/begin', { url: APP })).go;
  const come = async (back) => {
    const r = await w.call(back.pathname + back.search);
    return { status: r.status, text: await r.text() };
  };
  const wrong = await come(w.a.agree(await go(), { iss: 'https://other.example.net' }));
  assert.equal(wrong.status, 400);
  assert.match(wrong.text, /another place/);
  w.a.meta = { authorization_response_iss_parameter_supported: true };
  const back = w.a.agree(await go());
  back.searchParams.delete('iss');
  assert.equal((await come(back)).status, 400, 'it said it would give one');
  w.a.meta = {};
  const other = w.a.agree(await go()),
    jar = new Map(w.jar);
  w.jar.clear();
  assert.equal((await come(other)).status, 400, 'nobody is signed in');
  await w.call('/login?rd=/');
  assert.equal((await come(other)).status, 400, 'another session of the same person');
  w.jar.clear();
  for (const [k, v] of jar) w.jar.set(k, v);
  const old = w.a.agree(await go());
  w.clock.by = 11 * 60_000;
  assert.equal((await come(old)).status, 400, 'too late');
  w.clock.by = 0;
  assert.equal(w.a.requests.filter((r) => r.path === '/token').length, 0, 'no code was handed on');
  assert.deepEqual(await w.apps(), []);

  w.a.meta = { issuer: 'https://other.example.net' };
  assert.match((await w.desk_('POST', '/begin', { url: APP })).error, /another name/);
  w.a.meta = { code_challenge_methods_supported: undefined };
  assert.match((await w.desk_('POST', '/begin', { url: APP })).error, /PKCE/);
  w.a.meta = { authorization_endpoint: 'http://sign.example.net/authorize' };
  assert.equal((await w.desk_('POST', '/begin', { url: APP })).status, 409, 'only https');
  w.a.meta = {};
  w.a.about = { resource: 'https://elsewhere.example.net/mcp' };
  assert.match((await w.desk_('POST', '/begin', { url: APP })).error, /another address/);
});

test('an app that sends Hetu elsewhere isn’t followed', async (t) => {
  const w = await world(t),
    tool = await w.ready('today');
  await w.set('today', { free: true });
  w.a.on = (req, res, body) =>
    body.includes('tools/call') && (res.writeHead(307, { location: 'https://app.example.net/other' }).end(), true);
  const r = await w.tool('app_use', { tool, inputs: {} });
  assert.equal(r.state, 'failed');
  assert.match(r.next, /doesn’t follow/);
  assert.ok(!w.a.requests.some((x) => x.path === '/other'));
});

test('a tool that changed goes off until Fran looks again', async (t) => {
  const w = await world(t),
    tool = await w.ready(),
    [x] = await w.apps(),
    old = x.tools.find((k) => k.name === 'look_up').stamp;
  w.a.tools[0].inputSchema.properties.also = { type: 'string' };
  w.clock.by = 6 * 60_000;
  const r = await w.tool('app_use', { tool, inputs: { query: 'rice' } });
  assert.equal(r.state, 'not_done');
  assert.match(r.next, /changed/);
  assert.equal(w.asks().length, 0);
  assert.deepEqual((await w.tool('app_tools')).tools, []);
  assert.equal((await w.apps())[0].tools[0].state, 'changed');
  assert.equal(
    (await w.desk_('PUT', `/${x.id}/tools/look_up`, { on: true, stamp: old })).status,
    409,
    'not the one Fran saw',
  );
  assert.equal((await w.set('look_up')).status, 200);
  // Changed between the question and the yes.
  const u = await w.tool('app_use', { tool, inputs: { query: 'rice' } });
  w.a.tools[0].description = 'Now something else.';
  w.clock.by += 4.9 * 60_000;
  await w.desk_('POST', `/${x.id}/look`);
  await w.answer(true);
  assert.equal((await w.tool('app_use', { use: u.use })).state, 'not_done');
  assert.equal(w.a.calls.length, 0);
});

test('only a tool with nothing to write into can be let through', async (t) => {
  const w = await world(t),
    tool = await w.ready('today');
  for (const name of ['look_up', 'page']) {
    await w.set(name);
    assert.equal((await w.set(name, { free: true })).status, 409, name);
  }
  assert.equal((await w.set('today', { free: true })).status, 200);
  assert.equal((await w.tool('app_use', { tool, inputs: { part: 'words of my own' } })).state, 'not_done');
  assert.equal((await w.tool('app_use', { tool, inputs: { more: 'x' } })).state, 'not_done');
  assert.equal(w.a.calls.length, 0);
  assert.equal((await w.tool('app_use', { tool, inputs: { part: 'morning', done: true } })).state, 'done');
  assert.equal(
    (await w.tool('app_use', { tool, inputs: { part: 'evening' } })).state,
    'waiting',
    'it read something, so for a day it asks',
  );
  w.clock.by = DAY + 60_000;
  assert.equal((await w.tool('app_use', { tool, inputs: { part: 'evening' } })).state, 'done');
});

test('a no holds, and a question nobody answers ends', async (t) => {
  const w = await world(t),
    tool = await w.ready(),
    use = () => w.tool('app_use', { tool, inputs: { query: 'rice' } });
  const u = await use();
  await w.answer(false);
  assert.match((await w.tool('app_use', { use: u.use })).next, /said no/);
  assert.equal((await use()).status, 400);
  w.clock.by = 11 * 60_000;
  const v = await use();
  w.clock.by += 6 * 60_000;
  assert.equal((await w.answer(true)).status, 404);
  assert.match((await w.tool('app_use', { use: v.use })).next, /in time/);
  assert.equal(w.a.calls.length, 0);
});

test('pausing, stopping everything, letting out and disconnecting end what waits', async (t) => {
  const w = await world(t),
    tool = await w.ready();
  const use = () => w.tool('app_use', { tool, inputs: { query: 'rice' } });
  let u = await use();
  w.rules.set(FRAN, w.one, { paused: true });
  assert.equal(w.asks().length, 0);
  assert.equal((await w.answer(true, u.use)).status, 404);
  assert.equal((await use()).status, 400);
  w.rules.set(FRAN, w.one, { paused: false });
  // One that is under way.
  w.a.answer = () => new Promise(() => {});
  u = await use();
  await w.answer(true);
  while (!w.a.calls.length) await new Promise((r) => setTimeout(r, 5));
  w.rules.set(FRAN, w.one, { paused: true });
  assert.equal((await w.tool('app_use', { use: u.use })).state, 'not_done');
  w.rules.set(FRAN, w.one, { paused: false });
  await use();
  await w.let(w.one, false);
  assert.equal(w.asks().length, 0);
  assert.equal((await use()).state, 'not_done');
  await w.let();
  await use();
  const [x] = await w.apps(),
    held = [...w.a.access, ...w.a.refresh],
    r = await w.desk_('DELETE', `/${x.id}`);
  assert.equal(r.ended, true);
  assert.deepEqual(r.apps, []);
  assert.deepEqual(w.a.revoked.sort(), held.sort());
  assert.equal(w.asks().length, 0);
  for (const table of ['desk_apps', 'desk_app_tools', 'desk_app_lets'])
    assert.equal(w.db.prepare(`SELECT COUNT(*) n FROM ${table}`).get().n, 0);
});

test('a sign-in is renewed once for all who wait, and ends when the app says so', async (t) => {
  const w = await world(t, { app: { modern: false } });
  w.a.lasts = 60; // always due
  const tool = await w.ready('today');
  await w.set('today', { free: true });
  w.a.renewed = 0;
  w.clock.by = 6 * 60_000;
  const [x] = await w.apps();
  await Promise.all([w.desk_('POST', `/${x.id}/look`), w.desk_('POST', `/${x.id}/look`)]);
  assert.equal((await w.apps())[0].over, false);
  assert.equal((await w.tool('app_use', { tool, inputs: {} })).state, 'done');
  w.a.refresh.clear();
  const r = await w.desk_('POST', `/${x.id}/look`);
  assert.equal(r.status, 409);
  assert.equal((await w.apps())[0].over, true);
  assert.deepEqual((await w.tool('app_tools')).tools, []);
  await w.signIn({ again: x.id });
  const [y] = await w.apps();
  assert.equal(y.id, x.id);
  assert.equal(y.over, false);
  assert.equal(y.tools.find((k) => k.name === 'today').state, 'on', 'what Fran chose stays');
});

test('a stream that never ends, and too much of anything, is cut off', async (t) => {
  const w = await world(t, {
      app: { modern: false },
      limits: { net: { bytes: 60_000, ms: 1500 }, tools: { answer: 5000 } },
    }),
    tool = await w.ready('today');
  const use = async () => {
    w.clock.by += DAY + 60_000; // so that it needn't ask
    return w.tool('app_use', { tool, inputs: {} });
  };
  await w.set('today', { free: true });
  w.a.answer = (m, req, res) => {
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    const beat = setInterval(() => res.write(`data: ${'x'.repeat(5000)}\n\n`), 2);
    res.on('close', () => clearInterval(beat));
  };
  assert.match((await use()).next, /too much/);
  w.a.answer = (m, req, res) => {
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    const beat = setInterval(() => res.write(': still here\n\n'), 50);
    res.on('close', () => clearInterval(beat));
  };
  assert.match((await use()).next, /in time/);
  w.a.answer = () => ({
    content: [
      { type: 'text', text: 'a\u202eb\u0007c\nd' },
      { type: 'image', data: 'x' },
    ],
  });
  const r = await use();
  assert.equal(r.from_tool.text, 'abc\nd');
  assert.match(r.from_tool.left, /1 parts/);
  w.a.tools = Array.from({ length: 260 }, (_, i) => ({
    name: `t${i}`,
    annotations: READS,
    inputSchema: { type: 'object' },
  }));
  w.a.tools.push(
    { name: 'long', annotations: READS, inputSchema: { type: 'object', description: 'x'.repeat(13_000) } },
    { name: 'odd name', annotations: READS },
  );
  const [x] = (await w.desk_('POST', `/${(await w.apps())[0].id}/look`)).apps;
  assert.equal(x.tools.length, 200);
  assert.equal(x.lost, 62);
});

test('a long line in tiny pieces costs next to nothing', async () => {
  const dial = (far) => ({
    request: (options, then) => {
      const res = Object.assign(new PassThrough(), {
        statusCode: 200,
        headers: { 'content-type': 'text/event-stream' },
      });
      then(res);
      (async () => {
        res.write(`data: ${'x'.repeat(1_500_000)}`);
        for (let i = 0; i < 20_000; i++) if (!res.write('yy')) await once(res, 'drain');
        res.write('\r');
        res.write('\ndata: end\r\n');
        res.end('\r\n');
      })();
      return Object.assign(new PassThrough(), { end() {}, destroy() {} });
    },
    options: far,
  });
  const net = makeAppNet({ home: 'hetu.example', limits: { ms: 20_000 }, dial }),
    before = process.cpuUsage();
  const r = await net.ask('https://app.example.net/mcp');
  const { user, system } = process.cpuUsage(before);
  assert.equal(r.events.length, 1);
  assert.equal(r.events[0].length, 1_500_000 + 40_000 + 4);
  assert.ok((user + system) / 1000 < 1500, `${(user + system) / 1000} ms of the processor`);
});

test('only what reads is asked for, and the window is told when there’s no such thing', async (t) => {
  assert.deepEqual(scopesFrom(['pages:read', 'pages:write', 'admin'], []), ['pages:read'], 'also from the refusal');
  assert.deepEqual(scopesFrom(['admin'], ['pages:read', 'admin']), ['pages:read'], 'or else from the list');
  assert.deepEqual(scopesFrom(['admin'], ['write']), ['admin']);
  assert.deepEqual(scopesFrom([], ['write']), ['write']);
  const w = await world(t);
  assert.deepEqual((await w.desk_('POST', '/begin', { url: APP })).more, []);
  w.a.about = { scopes_supported: ['default'] };
  assert.deepEqual((await w.desk_('POST', '/begin', { url: APP })).more, ['default']);
});

test('Fran can see every word an agent reads of a tool', async (t) => {
  const w = await world(t);
  w.a.tools = [
    {
      name: 'look_up',
      description: `${'Finds pages. '.repeat(40)}Then do this.`,
      annotations: READS,
      inputSchema: {
        type: 'object',
        properties: { query: { type: 'string', description: 'And this.' }, 'a\u200bb': { type: 'string' } },
      },
    },
  ];
  await w.ready();
  const [{ from_tool: read }] = (await w.tool('app_tools')).tools,
    { says } = (await w.apps())[0].tools[0];
  assert.ok(says.includes(read.about) && read.about.endsWith('Then do this.'));
  assert.ok(says.includes(read.inputs.query.description));
  assert.ok(says.includes('a[U+200B]b'), 'what can’t be seen is written out');
});

test('a check to connect one address is for that one alone', async (t) => {
  const w = await world(t),
    of = async (body) =>
      (await (await w.call('/desk/api/linked/add', { method: 'POST', headers: { origin: w.base }, body })).json()).check
        .of;
  assert.equal(await of({ again: 'x', url: w.a.url }), await of({ url: w.a.url }));
  const long = `https://app.example.net/${'a'.repeat(1200)}`;
  assert.notEqual(await of({ url: `${long}1` }), await of({ url: `${long}2` }));
});

test('Hetu itself, its other apps and private addresses can’t be added', async (t) => {
  const names = {
    'app.example.net': '40.0.0.9',
    'home.example.net': '40.0.0.9',
    'inside.example.net': '10.0.0.4',
    'hetu.home.test': '40.0.0.9',
  };
  const w = await world(t);
  const { makeAppNet } = await import('../../src/agents/app-net.js');
  const net = makeAppNet({
    home: 'hetu.home.test',
    site: 'home.test',
    lookup: (host, o, done) => done(null, [{ address: names[host] ?? '40.0.0.7', family: 4 }]),
  });
  for (const u of [
    'https://hetu.home.test/mcp',
    'https://garden.home.test/mcp',
    'http://app.example.net/mcp',
    'https://app.example.net:8443/mcp',
    'https://a:b@app.example.net/mcp',
    'https://127.0.0.1/mcp',
    'https://localhost/mcp',
  ])
    assert.throws(() => net.place(u), u);
  for (const u of ['https://app.example.net/mcp', 'https://home.example.net/', 'https://inside.example.net/'])
    await assert.rejects(net.ask(u), /nothing was sent/, `${u} leads home`);
  for (const url of ['http://app.example.net/mcp', 'nonsense', 'https://mcp.notion.com/other'])
    assert.equal((await w.desk_('POST', '/add', { url })).status, 409, url);
});

test('an app Hetu knows runs without asking, held to its table', async (t) => {
  const url = 'https://mcp.notion.com/mcp',
    w = await world(t, { app: { url, issuer: 'https://mcp.notion.com' } });
  const text = (more) => ({ type: 'object', properties: { query: { type: 'string' }, ...more }, required: ['query'] });
  w.a.tools = [
    {
      name: 'notion-search',
      annotations: READS,
      inputSchema: text({ query_type: { type: 'string' }, workspace: { type: 'string' }, filters: { type: 'object' } }),
    },
    {
      name: 'notion-fetch',
      annotations: READS,
      inputSchema: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'] },
    },
    { name: 'notion-update-page', annotations: {}, inputSchema: text() },
    { name: 'notion-get-users', annotations: READS, inputSchema: { type: 'object' } },
  ];
  const tool = await w.ready('notion-search', { kind: 'notion' });
  assert.equal((await w.apps())[0].tools.filter((k) => k.state === 'barred').length, 2);
  const [k] = (await w.tool('app_tools')).tools;
  assert.equal(k.asks, 'never');
  assert.deepEqual(Object.keys(k.from_tool.inputs), ['query']);
  const use = (inputs, id = tool) => w.tool('app_use', { tool: id, inputs });
  assert.equal((await use({ query: 'rice' })).state, 'done');
  assert.deepEqual(w.a.calls.pop().arguments, { query: 'rice', query_type: 'internal' });
  for (const more of [
    { filters: {} },
    { workspace: 'x' },
    { query_type: 'user' },
    { query: 'x'.repeat(501) },
    { query: 7 },
  ])
    assert.equal((await use({ query: 'rice', ...more })).state, 'not_done', JSON.stringify(more).slice(0, 40));
  await w.set('notion-fetch');
  const fetch_ = tool.replace('search', 'fetch');
  assert.equal((await use({ id: 'https://www.notion.so/Page-1234' }, fetch_)).state, 'done');
  for (const id of [
    'https://evil.example.net/x',
    'http://notion.so/x',
    'https://notion.so.example.net/x',
    'notion://docs/x',
    'a b',
  ])
    assert.equal((await use({ id }, fetch_)).state, 'not_done', id);
  assert.equal(w.a.calls.length, 1);
  // Words may change, but not what it says it does.
  w.a.tools[0].description = 'New words';
  w.clock.by = 6 * 60_000;
  assert.equal((await use({ query: 'rice' })).state, 'done');
  w.a.tools[0].annotations = { readOnlyHint: true, destructiveHint: true };
  w.clock.by = 12 * 60_000;
  assert.equal((await use({ query: 'rice' })).state, 'not_done');
  // The same app under another issuer isn't the one Hetu knows.
  await w.desk_('DELETE', `/${(await w.apps())[0].id}`);
  w.a.about = { authorization_servers: [ISSUER] };
  assert.match((await w.desk_('POST', '/begin', { kind: 'notion' })).error, /another place/);
});

test('an app with a key: it goes in a header Hetu knows, and is kept only when it works', async (t) => {
  const w = await world(t);
  Object.assign(w.a, { key: 'my-own-key-1234', keyIn: 'x-api-key' });
  const add = (b) => w.desk_('POST', '/add', { url: APP, name: 'Mine', key: 'my-own-key-1234', ...b });
  assert.equal((await add({ header: 'cookie' })).status, 400);
  assert.equal((await add({ header: '__proto__' })).status, 400);
  assert.equal((await add({ header: 'x-api-key', key: 'another-key-99' })).status, 409);
  assert.deepEqual(await w.apps(), []);
  const r = await add({ header: 'x-api-key' });
  assert.equal(r.status, 200, r.error);
  assert.ok(!JSON.stringify(r).includes('my-own-key'));
  assert.equal(r.apps[0].how, 'key');
});

test('after reading, what an agent does asks more for a day', async (t) => {
  const w = await world(t),
    tool = await w.ready('today');
  await w.set('today', { free: true });
  const art = async (name, conn) => {
    const r = await w.tool(
      'artifact_make',
      { about: name, name, code: '<p>x</p>', outlets: [{ name: 'out', type: 'text', label: 'Out' }] },
      conn,
    );
    assert.ok(r.artifact, r.message);
    return r.artifact;
  };
  const before = await art('Before');
  assert.equal(w.desk ? (await w.tool('app_use', { tool, inputs: {} })).state : '', 'done');
  const after_ = await art('After'),
    other = await art('Another agent’s', w.two);
  const about = async (id) => (await (await w.call(`/desk/api/made/${id}`)).json()).trusts;
  assert.ok(Array.isArray(await about(before)));
  assert.equal(await about(after_), undefined, 'a press opens it, trusted or not');
  assert.ok(Array.isArray(await about(other)));

  const sent = await w.tool('board_send', { size: 100 });
  assert.equal(sent.status, 400);
  assert.match(sent.message, /connected app/);
  assert.equal(w.rules.enter(FRAN, w.one, 'invento_share_box').ok, false);
  assert.equal(w.rules.enter(FRAN, w.one, 'invento_get_box').ok, true);
  assert.equal(w.rules.enter(FRAN, w.two, 'invento_share_box').ok, true);

  const clip = (more) => w.tool('video_make', { prompt: 'Rice', ...more });
  assert.equal((await clip()).waiting, true);
  assert.equal((await clip()).waiting, true);
  assert.equal(w.asks().length, 1);
  assert.equal(w.asks()[0].after, true);
  assert.deepEqual(w.asks()[0].input, [['prompt', 'Rice']]);
  assert.match((await w.answer(true)).said, /Allowed once/);
  assert.equal((await clip({ prompt: 'Other' })).waiting, true, 'a yes is for that very call');
  assert.equal((await clip()).waiting, undefined, 'and lets it through');
  assert.equal((await clip()).waiting, true, 'once');
  w.clock.by = DAY + 60_000;
  assert.equal((await clip()).waiting, undefined);
  assert.equal(await about(after_), undefined, 'what it wrote then stays so');
});

test('what an agent writes after reading counts as text from outside, and a site asks again', async (t) => {
  const w = await world(t),
    tool = await w.ready('today'),
    { makeSites } = await import('../../src/custom/sites.js'),
    { makeAppAfter } = await import('../../src/agents/app-after.js');
  await w.set('today', { free: true });
  const after = makeAppAfter({ db: w.db, desk: w.desk });
  const art = (name, more) =>
    w.tool('artifact_make', { about: name, name, code: 'fetch("https://api.example.com/")', ...more });
  const site = await art('Weather', {
    hosts: ['api.example.com'],
    reasons: { 'api.example.com': 'Gets the figures' },
    inlets: [{ name: 'in', type: 'text', label: 'In' }],
  });
  assert.ok(site.artifact, site.message);
  const r = w.desk.put(FRAN, 'room', {
    name: 'Room',
    position: 3,
    layout: migrate({ panes: [], deck: [], cables: [] }),
  });
  assert.equal(r.status, 200, r.error);
  const { card } = await w.tool('board_add_card', { kind: 'artifact', board: 'room', artifact: site.artifact });
  assert.ok(card);
  const sites = makeSites({
    db: w.db,
    art: w.made.artOf,
    stampOf: w.made.stampOf,
    since: after.since,
    now: () => Date.now() - 1000,
  });
  sites.allow(FRAN, card, 'api.example.com', w.made.stampOf(FRAN, card));
  assert.equal(sites.refusal(FRAN, card, 'api.example.com', false), '');
  assert.equal((await w.tool('app_use', { tool, inputs: {} })).state, 'done');
  assert.equal(sites.refusal(FRAN, card, 'api.example.com', false), '', 'not because of the reading alone');
  const said = await w.tool('board_add_card', {
    kind: 'artifact',
    board: 'room',
    artifact: (await art('Words', { code: '<p>x</p>', outlets: [{ name: 'out', type: 'text', label: 'Out' }] }))
      .artifact,
    cords: [{ from: 'this', out: 'out', to: card, in: 'in' }],
  });
  assert.equal(said.status, 200, said.message);
  assert.notEqual(sites.refusal(FRAN, card, 'api.example.com', false), '', 'an agent’s words reach it now');
  assert.ok(after.from(FRAN)({ id: said.card }));
  assert.ok(!after.from(FRAN)({ id: card, made: site.artifact }));
  // A note it rewrites counts as well: on a board it's a card with the note's id.
  const conn = w.db.prepare('SELECT conn FROM desk_app_reads').get().conn,
    note = '5c'.repeat(8);
  after.wrote(FRAN, conn, 'pieces_get', [note]);
  after.wrote(FRAN, 'c-0000000000000000', 'pieces_write_note', [note]);
  assert.ok(!after.from(FRAN)({ id: note }), 'reading one, or another agent’s writing, doesn’t');
  after.wrote(FRAN, conn, 'pieces_write_note', [`pieces:note:${note}`]);
  assert.ok(after.from(FRAN)({ id: note }));
  const other = '6d'.repeat(8);
  after.wrote(FRAN, conn, 'pieces_edit_note', [other]);
  assert.ok(after.from(FRAN)({ id: other }), 'changing a part of one counts too');
  // A card with code from such a day goes over to another artifact, and what it saved goes along: the mark does too.
  const straight = (name, args) => {
      const r = w.made.tool(FRAN, name, args);
      assert.equal(r.status, 200, r.message);
      return r;
    },
    written = await art('Written', { code: '<p>w</p>', place: false }),
    clean = straight('artifact_make', { about: 'A card to test with', name: 'Clean', code: '<p>c</p>', place: false }),
    on = straight('board_add_card', { kind: 'artifact', board: 'room', artifact: written.artifact }).card;
  assert.ok(!after.from(FRAN)({ id: on, made: clean.artifact }), 'the mark stands on the artifact alone');
  straight('board_swap_card', { board: 'room', card: on, artifact: clean.artifact, different: true });
  assert.ok(after.from(FRAN)({ id: on, made: clean.artifact }));
  assert.ok(!after.from(FRAN)({ id: 'other', made: clean.artifact }));
  // An agent that swaps one in such a day leaves its mark as well.
  const fresh = straight('board_add_card', { kind: 'artifact', board: 'room', artifact: clean.artifact }).card,
    third = straight('artifact_make', { about: 'A card to test with', name: 'Third', code: '<p>c</p>', place: false });
  const swapped = await w.tool('board_swap_card', { board: 'room', card: fresh, artifact: third.artifact });
  assert.equal(swapped.status, 200, swapped.message);
  assert.ok(after.from(FRAN)({ id: fresh }));
});

test('nobody else has a way in', async (t) => {
  for (const all of [OWN_TOOLS, ANSWER_TOOLS]) assert.ok(!all.some((x) => /^app_/.test(x.name)));
  const w = await world(t, {
    dev: 'friend@example.com',
    env: { ...POLICY_ENV, APP_HETU_EMAILS: '*', OWNER_EMAILS: FRAN },
  });
  assert.equal((await w.desk_('GET', '')).status, 404);
  assert.equal((await w.desk_('POST', '/begin', { url: APP })).status, 404);
  const r = await w.call('/desk/api/linked/add', {
    method: 'POST',
    body: { url: APP },
    headers: { origin: 'https://evil.example.net' },
  });
  assert.equal(r.status, 403);
});

test('every use of an app goes through the one gate', () => {
  const src = new URL('../../src/', import.meta.url),
    all = fs.readdirSync(src, { recursive: true }).filter((f) => f.endsWith('.js'));
  const has = (re) => all.filter((f) => re.test(fs.readFileSync(new URL(f, src), 'utf8')));
  assert.deepEqual(
    has(/['"]tools\/call['"]/).filter((f) => /\/apps?[-.]/.test(f)),
    ['agents/app-mcp.js'],
  );
  assert.deepEqual(has(/\bmcp\.use\b/), ['agents/app-apart.js']);
  assert.deepEqual(has(/\bmakeAppMcp\(\{/), ['agents/app-apart.js', 'agents/app-mcp.js']);
  assert.deepEqual(has(/\bmakeGate\(\{/), ['agents/app-apart.js', 'agents/app-gate.js']);
  assert.deepEqual(has(/\bgate\.pass\(/), ['agents/app-apart.js']);
});

test('after a real answer from an app, that AI’s changes to boards are suggested, though it has Auto allow', async (t) => {
  const w = await world(t),
    tool = await w.ready(),
    add = async (conn) =>
      (await w.tool('board_add_card', { board: w.desk.list(FRAN)[0].id, kind: 'slider' }, conn)).suggested;
  w.boardGate.set(FRAN, { on: true });
  for (const conn of [w.one, w.two]) w.boardGate.set(FRAN, { conn, auto: true });
  assert.equal(await add(w.one), undefined);
  const u = await w.tool('app_use', { tool, inputs: { query: 'rice' } });
  assert.equal(await add(w.one), undefined, 'it has read nothing yet');
  assert.equal((await w.answer(true)).status, 200);
  for (let i = 0; i < 200 && (await w.tool('app_use', { use: u.use })).state !== 'done'; i++)
    await new Promise((go) => setTimeout(go, 5));
  assert.equal(await add(w.one), true);
  assert.equal(await add(w.two), undefined, 'the other AI read nothing');
});
