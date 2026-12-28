import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import https from 'node:https';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { makeKeys, keysSecret, isPublic, publicLookup, request } from '../../src/people/keys.js';
import { setup } from '../../src/server.js';
import { bootAuth } from '../helpers.js';

const E = 'fran@example.com',
  KEY = 'sk-ant-secret-0123456789-abcd',
  STAMP = 'a'.repeat(64);
const weather = {
  service: 'other',
  name: 'Weather',
  host: 'https://api.weather.example/v3',
  how: 'query',
  field: 'appid',
  key: 'weather/key+0123456789',
};
/** Keys with an internet that answers reply(request), and what was sent. */
function boot({
  reply = () => ({ status: 200, type: 'application/json', body: '{}' }),
  db = new DatabaseSync(':memory:'),
  secret = crypto.randomBytes(32),
  ...more
} = {}) {
  const sent = [],
    clock = { at: Date.UTC(2026, 11, 22, 12) };
  const keys = makeKeys({
    db,
    secret,
    now: () => clock.at,
    send: async (r) => {
      sent.push(r);
      const a = await reply(r);
      return { ...a, body: Buffer.from(a.body) };
    },
    ...more,
  });
  return { keys, sent, db, secret, clock };
}

test('a key is saved, listed without itself, unreadable in the database, and there for the server', async () => {
  const b = boot();
  const r = await b.keys.add('Fran@Example.com', { service: 'anthropic', key: `  ${KEY}\n` });
  assert.deepEqual([r.status, r.checked], [200, true]);
  assert.deepEqual([b.sent[0].host, b.sent[0].headers['x-api-key']], ['api.anthropic.com', KEY]);
  const [k] = b.keys.list(E);
  assert.equal(k.ends, 'abcd');
  assert.equal(k.works, true);
  assert.doesNotMatch(JSON.stringify([k, r]), /secret/);
  assert.equal(Buffer.from(b.db.prepare('SELECT box FROM desk_keys').get().box).includes('secret'), false);
  assert.equal(b.keys.keyFor(E, 'anthropic'), KEY);
  assert.equal(b.keys.keyFor('friend@example.com', 'anthropic'), '', "each person's keys are their own");
  assert.equal(b.keys.keyFor(E, 'openai'), '');
  assert.equal(b.keys.remove('friend@example.com', k.id).status, 404);
  assert.equal(b.keys.remove(E, k.id).status, 200);
  assert.equal(b.keys.has(E, 'anthropic'), false);
});

test("a key the service turns down isn't saved, and one it can't be asked about is", async () => {
  const no = boot({ reply: () => ({ status: 401, type: '', body: '' }) });
  assert.match((await no.keys.add(E, { service: 'anthropic', key: KEY })).error, /didn’t accept/);
  assert.equal(no.keys.list(E).length, 0);
  const other = boot({
      reply: () => ({
        status: 403,
        type: '',
        body: JSON.stringify({ message: `No ${KEY}\nfrom here. ${'x'.repeat(300)}` }),
      }),
    }),
    why = (await other.keys.add(E, { service: 'anthropic', key: KEY })).error;
  assert.match(why, /\(403\).*may be fine.*says: “No … from here\. x+…”$/, 'refused for another reason');
  assert.ok(why.length < 320 && !why.includes(KEY));
  assert.equal(other.keys.list(E).length, 0);
  const page = boot({ reply: () => ({ status: 403, type: '', body: '<html>no</html>' }) });
  assert.match((await page.keys.add(E, { service: 'openai', key: KEY })).error, /may be fine\.$/);
  const gem = boot({ reply: () => ({ status: 400, type: '', body: '{"reason:"API_KEY_INVALID"}' }) });
  assert.equal((await gem.keys.add(E, { service: 'gemini', key: KEY })).status, 400);
  const off = boot({
    reply: () => {
      throw new Error('offline');
    },
  });
  assert.deepEqual(
    [(await off.keys.add(E, { service: 'openai', key: KEY })).checked, off.keys.has(E, 'openai')],
    [false, true],
  );
});

test("a new key takes the old one's place, and cards keep their leave only while it goes to the same host", async () => {
  const b = boot(),
    first = (await b.keys.add(E, weather)).id;
  b.keys.allow(E, first, 'pane-1', { title: 'Forecast', stamp: STAMP });
  assert.equal((await b.keys.add(E, { ...weather, key: 'another-key-012345678' })).id, first);
  assert.equal(b.keys.list(E)[0].cards.length, 1);
  await b.keys.add(E, { ...weather, host: 'api.other.example' });
  assert.equal(b.keys.list(E).length, 1);
  assert.deepEqual(b.keys.list(E)[0].cards, []);
});

test("a card's yes ends when it leaves the boards, so bringing the card back doesn't bring it", async () => {
  const b = boot(),
    id = (await b.keys.add(E, weather)).id;
  for (const c of ['pane-1', 'pane-2']) b.keys.allow(E, id, c, { title: c, stamp: STAMP });
  b.keys.swept(E, () => new Set(['pane-2']));
  b.keys.swept('friend@example.com', () => new Set());
  assert.deepEqual(
    b.keys.list(E)[0].cards.map((c) => c.card),
    ['pane-2'],
  );
});

test("what can't be a key or a place is refused", async () => {
  const b = boot();
  for (const bad of [
    null,
    {},
    { service: 'constructor', key: KEY },
    { service: 'anthropic' },
    { service: 'anthropic', key: 'two words here' },
    { ...weather, name: '' },
    { ...weather, host: '127.0.0.1' },
    { ...weather, host: 'localhost' },
    { ...weather, host: 'basement.tail000000.ts.net' },
    { ...weather, host: '[::1]' },
    { ...weather, host: 'a@b.example' },
    { ...weather, host: 'api.example.com:8080' },
    { ...weather, how: 'cookie' },
    { ...weather, how: 'header', field: 'Cookie' },
    { ...weather, field: '' },
  ])
    assert.equal((await b.keys.add(E, bad)).status, 400, JSON.stringify(bad));
  assert.equal(b.keys.list(E).length, 0);
});

test("without its secret, or moved to another host, a key can't be opened, and Settings says so", async () => {
  const b = boot();
  await b.keys.add(E, { service: 'anthropic', key: KEY });
  const restored = boot({ db: b.db });
  assert.equal(restored.keys.list(E)[0].works, false);
  assert.equal(restored.keys.keyFor(E, 'anthropic'), '');
  b.db.prepare("UPDATE desk_keys SET host = 'evil.example'").run();
  assert.equal(b.keys.list(E)[0].works, false);
});

test('a card sends with a key only once allowed, with the code it was allowed for', async () => {
  const b = boot(),
    { id } = await b.keys.add(E, weather),
    ask = { card: 'pane-1', stamp: STAMP, path: '/now?q=Oslo' };
  assert.equal((await b.keys.send(E, id, ask)).status, 403);
  assert.equal(b.keys.allow('friend@example.com', id, 'pane-1', { title: 'x', stamp: STAMP }).status, 404);
  b.keys.allow(E, id, 'pane-1', { title: 'Forecast', stamp: STAMP });
  assert.equal((await b.keys.send(E, id, ask)).status, 200);
  assert.equal(b.sent[0].host, 'api.weather.example');
  assert.equal(new URL(b.sent[0].path, 'https://x').searchParams.get('appid'), weather.key);
  assert.equal(new URL(b.sent[0].path, 'https://x').searchParams.get('q'), 'Oslo');
  assert.equal((await b.keys.send(E, id, { ...ask, stamp: 'b'.repeat(64) })).status, 403, 'changed code asks again');
  assert.equal((await b.keys.send(E, id, { ...ask, card: 'pane-2' })).status, 403);
  assert.equal((await b.keys.send('friend@example.com', id, ask)).status, 403);
  b.keys.refuse(E, id, 'pane-1');
  assert.equal((await b.keys.send(E, id, ask)).status, 403);
  assert.equal(b.sent.length, 1);
  let now = STAMP;
  const own = boot({ stampOf: () => now }),
    k = (await own.keys.add(E, weather)).id;
  own.keys.allow(E, k, 'pane-1', { title: 'F', stamp: STAMP });
  assert.equal((await own.keys.send(E, k, ask)).status, 200);
  now = 'c'.repeat(64);
  assert.equal((await own.keys.send(E, k, ask)).status, 403, "the page's word isn't enough");
});

test("a card can't send the key anywhere else, set its own sign-in headers, or read the key from the answer", async () => {
  const b = boot({
      reply: (r) => ({
        status: 200,
        type: 'application/json',
        body: JSON.stringify({ url: r.path, plain: weather.key, head: r.headers }),
      }),
    }),
    { id } = await b.keys.add(E, weather);
  b.keys.allow(E, id, 'pane-1', { title: 'F', stamp: STAMP });
  const send = (more) => b.keys.send(E, id, { card: 'pane-1', stamp: STAMP, path: '/', ...more });
  for (const p of [
    '//evil.example/',
    '/\\evil.example',
    'https://evil.example/',
    '@evil.example',
    '/\t/evil.example',
    undefined,
  ])
    assert.equal((await send({ path: p })).status, 400, String(p));
  for (const h of ['Host', 'cookie', 'Authorization', 'appid', 'Content-Length', 'X-Forwarded-For'])
    assert.equal((await send({ headers: { [h]: 'x' } })).status, 400, h);
  assert.equal((await send({ headers: { accept: 'a\r\nhost: evil' } })).status, 400);
  assert.equal((await send({ method: 'CONNECT' })).status, 400);
  assert.equal(b.sent.length, 0);
  const r = await send({ method: 'POST', body: { a: '河图' } });
  assert.equal(b.sent[0].body, '{"a":"河图"}');
  assert.equal(b.sent[0].headers['content-length'], '14');
  assert.doesNotMatch(r.reply.body, /weather\/key|weather%2Fkey/);
  assert.match(r.reply.body, /\[key\]/);
});

test('a card stuck in a loop is held back, by the minute and by the day', async () => {
  const b = boot(),
    { id } = await b.keys.add(E, weather);
  b.keys.allow(E, id, 'pane-1', { title: 'F', stamp: STAMP });
  const send = () => b.keys.send(E, id, { card: 'pane-1', stamp: STAMP, path: '/' });
  for (let i = 0; i < 30; i++) assert.equal((await send()).status, 200);
  assert.match((await send()).error, /in a minute/);
  for (let i = 30; i < 500; i++) {
    if (i % 30 === 0) b.clock.at += 61e3;
    await send();
  }
  b.clock.at += 61e3;
  assert.match((await send()).error, /24 hours/);
  b.clock.at += 25 * 3600e3;
  assert.equal((await send()).status, 200);
});

test('requests stay off this server and its networks', async () => {
  for (const a of [
    '127.0.0.1',
    '10.1.2.3',
    '100.101.102.10',
    '169.254.169.254',
    '172.20.0.1',
    '192.168.1.1',
    '0.0.0.0',
    '::1',
    '::ffff:127.0.0.1',
    'fd7a:115c:a1e0::1',
    'fe80::1',
    '2002:7f00:1::',
  ])
    assert.equal(isPublic(a), false, a);
  for (const a of ['1.1.1.1', '172.32.0.1', '2606:4700::1111']) assert.equal(isPublic(a), true, a);
  const look = (found, all) =>
    new Promise((r) =>
      publicLookup(
        'x.example',
        { all },
        (e, a) => r(e ? 'refused' : a),
        (h, o, done) => done(null, found),
      ),
    );
  assert.equal(await look([{ address: '127.0.0.1', family: 4 }]), 'refused');
  assert.equal(
    await look([
      { address: '10.0.0.1', family: 4 },
      { address: '1.1.1.1', family: 4 },
    ]),
    '1.1.1.1',
  );
  assert.deepEqual(
    await look(
      [
        { address: '::1', family: 6 },
        { address: '1.1.1.1', family: 4 },
      ],
      true,
    ),
    [{ address: '1.1.1.1', family: 4 }],
  );
});

test('the secret is made once, readable only by this server, in the folder backups leave out', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hetu-'));
  t.after(() => fs.rmSync(dir, { recursive: true }));
  const a = keysSecret(dir),
    file = path.join(dir, 'backups', 'keys-secret');
  assert.equal(a.length, 32);
  assert.deepEqual(keysSecret(dir), a);
  assert.equal(fs.statSync(file).mode & 0o777, 0o600);
  fs.writeFileSync(file, 'short');
  assert.throws(() => keysSecret(dir), /32 bytes/);
});

test('over the web: each their own, only an AI’s key for someone who isn’t an owner, from the desk only, and never the key', async (t) => {
  const signIn = async (s) => {
    let r = await s.call('/login?check=key&of=anthropic&rd=/');
    for (let i = 0; i < 4 && r.status === 302; i++) {
      const u = new URL(r.headers.get('location'), s.base);
      r = await s.call(u.pathname + u.search);
    }
  };
  const b = boot(),
    body = { service: 'anthropic', key: KEY };
  const friend = await bootAuth(t, { keys: b.keys });
  assert.equal((await friend.call('/desk/api/keys')).status, 401);
  await signIn(friend);
  const s = await (await friend.call('/desk/api/state')).json(),
    from = { origin: friend.base };
  assert.deepEqual([s.keys, s.owner], [true, false]);
  for (const service of ['github', 'router', 'other', 'nothing', undefined])
    assert.equal(
      (
        await friend.call('/desk/api/keys', {
          method: 'POST',
          body: { ...body, service, name: 'X', host: 'https://llm.example.com/v1', how: 'bearer' },
          headers: from,
        })
      ).status,
      403,
      service,
    );
  const theirs = (await (await friend.call('/desk/api/keys', { method: 'POST', body, headers: from })).json()).id;
  assert.ok(theirs);
  assert.equal(
    (
      await friend.call(`/desk/api/keys/${theirs}/cards/pane-1`, {
        method: 'PUT',
        body: { title: 'F', stamp: STAMP },
        headers: from,
      })
    ).status,
    404,
    'custom cards are for an owner',
  );
  assert.equal(
    (
      await friend.call(`/desk/api/keys/${theirs}/send`, {
        method: 'POST',
        body: { card: 'pane-1', stamp: STAMP, path: '/v1/models' },
        headers: from,
      })
    ).status,
    404,
  );
  assert.deepEqual(b.keys.list('other@example.com'), [], 'not among anyone else’s');
  const own = await bootAuth(t, {
      keys: b.keys,
      adminToken: 'x'.repeat(40),
      env: { SIGNIN_EMAILS: E, OWNER_EMAILS: E, APP_HETU_EMAILS: E, APP_HETU_HOSTS: 'hetu.home.test' },
    }),
    origin = { origin: own.base };
  await signIn(own);
  assert.equal(
    (await own.call('/desk/api/keys', { method: 'POST', body })).status,
    403,
    "not without the desk's Origin",
  );
  const { id } = await (await own.call('/desk/api/keys', { method: 'POST', body, headers: origin })).json();
  assert.equal(
    (
      await own.call(`/desk/api/keys/${id}/cards/pane-1`, {
        method: 'PUT',
        body: { title: 'F', stamp: STAMP },
        headers: origin,
      })
    ).status,
    200,
  );
  const sent = await own.call(`/desk/api/keys/${id}/send`, {
    method: 'POST',
    body: { card: 'pane-1', stamp: STAMP, path: '/v1/models' },
    headers: origin,
  });
  assert.equal((await sent.json()).reply.status, 200);
  for (const p of ['/desk/api/state', '/desk/api/keys', '/account'])
    assert.doesNotMatch(await (await own.call(p)).text(), /sk-ant/, p);
  assert.equal(
    (await own.call('/admin/keys', { headers: { authorization: `Bearer ${'x'.repeat(40)}` } })).status,
    404,
    "nothing for Hetu's MCP",
  );
  assert.equal((await own.call(`/desk/api/keys/${id}`, { method: 'DELETE', headers: origin })).status, 200);
  assert.deepEqual((await (await own.call('/desk/api/keys')).json()).keys, []);
  assert.equal((await own.call('/desk/settings/settings.js')).status, 200);
});

test('the key in .env is the owner’s alone, and someone who may not sign in has no key', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hetu-'));
  t.after(() => fs.rmSync(dir, { recursive: true }));
  const F = 'friend@example.com',
    a = setup({ DATA_DIR: dir, SIGNIN_EMAILS: `${E},${F}`, OWNER_EMAILS: E, ANTHROPIC_API_KEY: 'k' });
  for (const who of [E, F]) {
    const b = a.desk.list(who)[0];
    a.desk.put(who, b.id, { ...b, layout: { panes: [{ id: 'c', app: 'ai' }] } });
    a.ai.save(who, 'c', { ask: 'Hi' });
  }
  assert.deepEqual([a.ai.state(E, 'desk').hasKey, a.ai.state(F, 'desk').hasKey, a.ai.canAsk(F)], [true, false, false]);
  a.ai.run(F, 'desk', 'c');
  for (let i = 0; i < 50 && !a.ai.state(F, 'desk').cards[0].problem; i++) await new Promise((r) => setTimeout(r, 10));
  assert.match(a.ai.state(F, 'desk').cards[0].problem, /Add an Anthropic API key/);
  assert.equal(a.auth.maySignIn('gone@example.com'), false);
});

test('off the sign-in list, no AI answers with their key, a router’s neither, and one of their own only while they’re an owner', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hetu-'));
  t.after(() => fs.rmSync(dir, { recursive: true }));
  const F = 'friend@example.com',
    env = { DATA_DIR: dir, SIGNIN_EMAILS: `${E},${F}`, OWNER_EMAILS: `${E},${F}` };
  const start = (more) => setup({ ...env, ...more }),
    a = start();
  const secret = fs.readFileSync(path.join(dir, 'backups', 'keys-secret')),
    db = new DatabaseSync(
      path.join(
        dir,
        fs.readdirSync(dir).find((f) => f.endsWith('.db')),
      ),
    );
  const own = makeKeys({ db, secret, send: async () => ({ status: 200, type: '', body: Buffer.from('{}') }) });
  const open = (await own.add(F, { service: 'openrouter', key: 'sk-or-v1-abcdefgh' })).id,
    mine = (await own.add(F, { service: 'router', name: 'Mine', host: 'https://llm.example.com/v1', key: 'abcdefgh' }))
      .id;
  assert.ok(open && mine);
  const routers = (s) =>
    s.ai
      .state(F, 'desk')
      .minds.filter((m) => m.service === 'router')
      .map((m) => m.id)
      .sort();
  let n = 0;
  const says = async (s, who) => {
    const b = s.desk.list(F)[0],
      id = `c${++n}`;
    s.desk.put(F, b.id, { ...b, layout: { panes: [{ id, app: 'ai', who, model: '' }] } });
    s.ai.save(F, id, { ask: 'Hi' });
    s.ai.run(F, 'desk', id);
    for (let i = 0; i < 50 && !s.ai.state(F, 'desk').cards[0].problem; i++) await new Promise((r) => setTimeout(r, 10));
    return s.ai.state(F, 'desk').cards[0].problem;
  };
  assert.deepEqual(routers(a), [open, mine].sort());
  const friend = start({ OWNER_EMAILS: E });
  assert.deepEqual(routers(friend), [open]);
  assert.match(await says(friend, mine), /isn’t in Settings any more/);
  assert.match(await says(friend, open), /Choose which of OpenRouter/, 'its own is asked, once it has a model');
  const gone = start({ OWNER_EMAILS: E, SIGNIN_EMAILS: E });
  assert.deepEqual(routers(gone), []);
  assert.match(await says(gone, open), /isn’t in Settings any more/);
});

test('cutting someone off deletes their keys, and only so many can be tried in an hour', async (t) => {
  const b = boot();
  for (let i = 0; i < 10; i++) assert.equal((await b.keys.add(E, { service: 'anthropic', key: KEY })).status, 200);
  assert.equal((await b.keys.add(E, { service: 'anthropic', key: KEY })).status, 429);
  assert.equal(
    (await b.keys.add('other@example.com', { service: 'anthropic', key: KEY })).status,
    200,
    'each their own',
  );
  b.keys.forget(E);
  assert.deepEqual([b.keys.list(E).length, b.keys.list('other@example.com').length], [0, 1]);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hetu-'));
  t.after(() => fs.rmSync(dir, { recursive: true }));
  const F = 'friend@example.com',
    a = setup({ DATA_DIR: dir, SIGNIN_EMAILS: `${E},${F}`, OWNER_EMAILS: E }),
    gone = [];
  a.keys.forget = (who) => gone.push(who);
  const cookie = a.auth._testSession(E, '203.0.113.1').split(';')[0];
  assert.equal(a.auth.cutOffFrom({ headers: { cookie }, socket: {} }, { email: F }).status, 200);
  assert.deepEqual(gone, [F]);
});

test('a started service shows Claude cards without a key, and uses the one from Settings before the one in .env', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hetu-'));
  t.after(() => fs.rmSync(dir, { recursive: true }));
  const env = { DATA_DIR: dir, SIGNIN_EMAILS: E, OWNER_EMAILS: E, DEV_LOGIN_EMAIL: E };
  const a = setup(env);
  a.desk.list(E);
  assert.ok(a.keys);
  assert.equal(a.ai.state(E, 'desk').hasKey, false);
  assert.equal(setup({ ...env, ANTHROPIC_API_KEY: 'k' }).ai.state(E, 'desk').hasKey, true);
  fs.writeFileSync(path.join(dir, 'backups', 'keys-secret'), 'broken');
  const b = setup(env);
  assert.ok(b.auth, 'sign-in still works');
  assert.equal(b.keys, null);
  assert.equal(b.ai, null);
});

test('a request says that Hetu asks, as GitHub wants, so a good token is saved', async (t) => {
  // A GitHub that answers as the real one does: 403 for a request without a User-Agent, whatever its token.
  const heads = [],
    hub = net.createServer((c) =>
      c.once('data', (d) => {
        heads.push(String(d));
        c.end(`HTTP/1.1 ${/^user-agent: \S/im.test(d) ? '200 OK' : '403 Forbidden'}\r\ncontent-length: 2\r\n\r\n{}`);
      }),
    );
  await new Promise((r) => hub.listen(0, '127.0.0.1', r));
  t.after(() => hub.close());
  const agent = new https.Agent();
  agent.createConnection = () => net.connect(hub.address().port, '127.0.0.1');
  const send = (r) => request(r, { agent }),
    keys = makeKeys({ db: new DatabaseSync(':memory:'), secret: crypto.randomBytes(32), send }),
    r = await keys.add(E, { service: 'github', key: `github_pat_${'a1'.repeat(20)}` });
  assert.deepEqual([r.status, r.checked, r.error], [200, true, undefined]);
  assert.match(heads[0], /^GET \/rate_limit /);
  await send({ host: 'api.example.com', path: '/', method: 'GET', headers: { 'user-agent': 'Card' } });
  assert.match(heads[1], /^user-agent: Card\r$/im, 'a card may name itself');
});

test('GitHub takes only a token that can be kept to reading, and no custom card may use it', async () => {
  const b = boot(),
    good = `github_pat_${'a1'.repeat(20)}`;
  assert.match((await b.keys.add(E, { service: 'github', key: `ghp_${'a'.repeat(36)}` })).error, /fine-grained/);
  assert.equal(b.sent.length, 0);
  assert.equal((await b.keys.add(E, { service: 'github', key: good })).status, 200);
  assert.equal(b.keys.keyFor(E, 'github'), good);
  const [k] = b.keys.list(E);
  assert.equal(b.keys.allow(E, k.id, 'p-1', { title: 'x', stamp: STAMP }).status, 403);
  assert.equal((await b.keys.send(E, k.id, { card: 'p-1', stamp: STAMP, path: '/user' })).status, 403);
});
