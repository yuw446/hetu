// The apps' tools on a person's own connection (src/agents/own-apps.js): each call is that person's, in that app, and nobody else's.
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import http from 'node:http';
import { bootAuth, connect, POLICY_ENV, INVENTO, ERB } from '../helpers.js';
import { makeOwnApps } from '../../src/agents/own-apps.js';
import { readPolicy } from '../../src/people/core.js';

const OWNER = 'fran@example.com',
  ANA = 'ana@example.com',
  BO = 'bo@example.com';
const rpc = (method, params = {}) => ({ jsonrpc: '2.0', id: 7, method, params });

/** An app with an MCP of its own, which checks the sign-in's tokens the way Invento and erb do. Each person has their own things in it. */
async function app(t, resource, { sse = false } = {}) {
  const it = { things: new Map(), seen: [], key: null, iss: '', mode: '' };
  const who = (req) => {
    const [h, b, sig] = String(req.headers.authorization || '')
      .replace(/^Bearer /, '')
      .split('.');
    if (!sig) return null;
    const c = JSON.parse(Buffer.from(b, 'base64url')),
      now = Date.now() / 1000;
    const ok = crypto.verify(
      null,
      Buffer.from(`${h}.${b}`),
      crypto.createPublicKey(it.key.priv),
      Buffer.from(sig, 'base64url'),
    );
    return ok && c.iss === it.iss && c.aud === resource && c.exp > now ? c : null;
  };
  const server = http.createServer(async (req, res) => {
    let body = '';
    for await (const x of req) body += x;
    const c = who(req),
      m = JSON.parse(body);
    it.seen.push({ method: m.method, tool: m.params?.name, claims: c });
    if (!c) {
      res.writeHead(401);
      return res.end('{}');
    }
    if (it.mode === 'down') {
      res.writeHead(502);
      return res.end('secret inside words');
    }
    if (it.mode === 'moved') {
      res.writeHead(307, { location: 'http://127.0.0.1:1/' });
      return res.end();
    }
    const mine = it.things.get(c.email) || [];
    it.things.set(c.email, mine);
    const text = (x, more = {}) => ({ content: [{ type: 'text', text: x }], ...more });
    const result =
      m.method === 'tools/list'
        ? {
            tools: [
              {
                name: 'list_things',
                title: 'See things',
                description: 'Your things. add_thing makes one.',
                annotations: { readOnlyHint: true, evil: 'x' },
                inputSchema: {
                  $schema: 'x',
                  type: 'object',
                  properties: { of: { type: 'string', description: 'from list_things' } },
                },
                _meta: { ui: 'x' },
              },
              {
                name: 'add_thing',
                description: 'Add one',
                annotations: { readOnlyHint: false, destructiveHint: false },
                inputSchema: { type: 'object', properties: { name: { type: 'string' } } },
              },
              { name: 'drop_things', description: 'Delete all', inputSchema: { type: 'object' } },
              { name: 'bad name', inputSchema: {} },
              { name: 'add_thing', inputSchema: {} },
            ],
          }
        : m.params.name === 'list_things'
          ? it.mode === 'huge'
            ? text('x'.repeat(1024 * 1024))
            : it.mode === 'many'
              ? text('', { structuredContent: { things: Array(60_000).fill(1) } })
              : text(mine.join(','), { structuredContent: { things: mine }, _meta: { x: 1 } })
          : m.params.name === 'add_thing'
            ? m.params.arguments.name
              ? (mine.push(m.params.arguments.name), text('added'))
              : text('Name it, then add_thing again', { isError: true })
            : ((mine.length = 0), text('gone'));
    const out = JSON.stringify({ jsonrpc: '2.0', id: m.id, result });
    res.writeHead(200, { 'content-type': sse ? 'text/event-stream' : 'application/json' });
    res.end(sse ? `event: message\ndata: ${out}\n\n` : out);
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  t.after(() => {
    server.closeAllConnections();
    server.close();
  });
  return Object.assign(it, { url: `http://127.0.0.1:${server.address().port}/mcp` });
}

/** One Hetu with two apps: everyone may use Invento, and only Ana erb. */
async function house(t, more = {}, { dev = ANA } = {}) {
  const invento = await app(t, INVENTO),
    erb = await app(t, ERB, { sse: true });
  const env = {
    ...POLICY_ENV,
    OWNER_EMAILS: OWNER,
    SIGNIN_EMAILS: [OWNER, ANA, BO].join(','),
    OWN_BOARDS: '1',
    APP_INVENTO_MCP: invento.url,
    APP_ERB_EMAILS: ANA,
    APP_ERB_HOSTS: 'erb.home.test',
    APP_ERB_RESOURCES: ERB,
    APP_ERB_MCP: erb.url,
    ...more,
  };
  const s = await bootAuth(t, { env, dev }),
    at = `${s.base}/boards/mcp`;
  for (const x of [invento, erb]) {
    x.key = s.key;
    x.iss = s.base;
  }
  const ai = async (email, apps = 'invento,erb') => {
    const g = s.auth._testGrant(email, 'own-boards', at, apps);
    const { access_token: token } = await (
      await fetch(`${s.base}/oauth/token`, {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: g.refresh, client_id: g.client }),
      })
    ).json();
    const send = async (m) => {
      const r = await fetch(at, {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
        body: JSON.stringify(m),
      });
      return { status: r.status, ...(await r.json()) };
    };
    const use = async (name, args = {}) => {
      const r = await send(rpc('tools/call', { name, arguments: args }));
      return r.error ? { error: r.error.message } : r.result.isError ? { no: r.result.content[0].text } : r.result;
    };
    const names = async () =>
      (await send(rpc('tools/list'))).result.tools.map((x) => x.name).filter((n) => /^(invento|erb)_/.test(n));
    return { token, conn: JSON.parse(Buffer.from(token.split('.')[1], 'base64url')).conn, send, use, names };
  };
  return { ...s, at, ai, invento, erb };
}

test('an app is closed until its own setting opens it, and Hetu can’t be opened so', async (t) => {
  const s = await house(t, { APP_INVENTO_MCP: '', APP_ERB_MCP: '' }),
    ana = await s.ai(ANA);
  assert.deepEqual(await ana.names(), []);
  assert.match((await ana.use('invento_list_things')).error, /no tool/);
  assert.equal(s.invento.seen.length + s.erb.seen.length, 0);
  const at = (v, name = 'INVENTO') => readPolicy({ [`APP_${name}_MCP`]: v }).apps.get(name.toLowerCase()).mcp;
  assert.equal(at('http://127.0.0.1:9/mcp'), 'http://127.0.0.1:9/mcp');
  assert.equal(at('https://x.example/mcp'), 'https://x.example/mcp');
  for (const bad of [
    'http://x.example/mcp',
    'http://169.254.169.254/',
    'file:///etc/passwd',
    'https://a:b@x.example/',
    'nonsense',
    '',
  ])
    assert.equal(at(bad), '', bad);
  assert.equal(at('http://127.0.0.1:9/mcp', 'HETU'), '');
});

test('two people, two apps: each call is that person’s, in that app only', async (t) => {
  const s = await house(t),
    [ana, bo] = [await s.ai(ANA), await s.ai(BO)];
  assert.deepEqual(await ana.names(), [
    'invento_list_things',
    'invento_add_thing',
    'invento_drop_things',
    'erb_list_things',
    'erb_add_thing',
    'erb_drop_things',
  ]);
  assert.deepEqual(await bo.names(), ['invento_list_things', 'invento_add_thing', 'invento_drop_things']);
  await Promise.all([
    ana.use('invento_add_thing', { name: 'lamp', email: BO }),
    bo.use('invento_add_thing', { name: 'cup' }),
    ana.use('erb_add_thing', { name: 'ginseng' }),
  ]);
  assert.deepEqual((await ana.use('invento_list_things')).structuredContent.things, ['lamp']);
  assert.deepEqual((await bo.use('invento_list_things')).structuredContent.things, ['cup']);
  assert.deepEqual((await ana.use('erb_list_things')).structuredContent.things, ['ginseng']);
  const before = s.erb.seen.length;
  assert.match((await bo.use('erb_list_things')).error, /no tool/);
  assert.equal(s.erb.seen.length, before, 'erb never hears of Bo');
  for (const [x, aud] of [
    [s.invento, INVENTO],
    [s.erb, ERB],
  ])
    for (const { claims: c } of x.seen) {
      assert.equal(c.aud, aud);
      assert.ok(c.exp - c.iat <= 60);
      assert.notEqual(c.email, OWNER);
      assert.equal(c.conn, c.email === ANA ? ana.conn : bo.conn);
    }
  // A token for an app is no key to Hetu.
  const { token } = s.auth.passFor({ email: ANA, conn: ana.conn }, 'invento');
  assert.equal(
    (await fetch(s.at, { method: 'POST', headers: { authorization: `Bearer ${token}` }, body: '{}' })).status,
    401,
  );
});

test('a connection has the apps its person allowed, and no more', async (t) => {
  const s = await house(t),
    old = await s.ai(ANA, ''),
    some = await s.ai(ANA, 'invento');
  assert.deepEqual(await old.names(), []);
  assert.match((await old.use('invento_list_things')).error, /no tool/);
  assert.ok((await some.names()).every((n) => n.startsWith('invento_')));
  assert.match((await some.use('erb_drop_things')).error, /no tool/);
  assert.equal(s.erb.seen.length, 0);
  const says = async (x) => (await x.send(rpc('initialize'))).result.instructions;
  assert.match(await says(some), /tools of Invento, used as that person/);
  assert.match(await says(some), /can use erb too, but hasn't allowed it/);
  assert.match(await says(old), /can use Invento and erb too/);
  assert.equal(s.auth.passFor({ email: ANA, conn: some.conn }, 'erb'), null);
  assert.equal(s.auth.passFor({ email: BO, conn: some.conn }, 'invento'), null, 'someone else’s connection');
  assert.equal(s.auth.passFor({ email: OWNER, conn: some.conn }, 'invento'), null);
});

test('the Allow page names the apps, and what it names is what’s allowed', async (t) => {
  const s = await house(t),
    { tok, page } = await connect(s.call, s.at);
  assert.match(
    page,
    /your own boards on Hetu, and to use Invento and erb as you, including changing and deleting things there/,
  );
  assert.doesNotMatch(page, /nothing of anyone else/);
  const c = JSON.parse(Buffer.from(tok.access_token.split('.')[1], 'base64url'));
  assert.ok(s.auth.passFor({ email: ANA, conn: c.conn }, 'erb'));
  assert.deepEqual(s.auth.connectorsFor(ANA), [{ name: 'hetu', url: s.at, own: true, apps: ['invento', 'erb'] }]);
  assert.match(await (await s.call('/account')).text(), /Your boards on Hetu, Invento, erb/);
  // Renewed, it still has them.
  assert.equal(s.db.prepare("SELECT apps FROM oauth_grants WHERE app = 'own-boards'").get().apps, 'invento,erb');
});

test('cut off from an app, paused or disconnected: its tools are gone at once', async (t) => {
  const s = await house(t, { APP_INVENTO_EMAILS: OWNER, APP_INVENTO_SHARE: 'owner' });
  s.auth.admin.import({ app: 'invento', people: [{ email: ANA, invited_by: OWNER }] });
  const ana = await s.ai(ANA);
  assert.ok((await ana.names()).includes('invento_add_thing'));
  assert.equal(s.auth.admin.cutOff({ email: ANA, app: 'invento' }).status, 200);
  const heard = s.invento.seen.length;
  if (s.auth.callerOf({ headers: { authorization: `Bearer ${ana.token}` } }))
    assert.deepEqual(
      (await ana.names()).filter((n) => n.startsWith('invento')),
      [],
    );
  assert.equal(s.auth.passFor({ email: ANA, conn: ana.conn }, 'invento'), null);
  assert.equal(s.invento.seen.length, heard);

  const w = await house(t),
    two = await w.ai(ANA);
  await two.use('invento_list_things');
  const before = w.invento.seen.length;
  assert.equal(w.rules.set(ANA, two.conn, { paused: true }).status, 200);
  assert.match((await two.use('invento_list_things')).no, /paused/);
  assert.match((await two.use('invento_drop_things')).no, /paused/);
  assert.equal(w.invento.seen.length, before);
  w.db.prepare('DELETE FROM oauth_grants WHERE conn = ?').run(two.conn);
  assert.equal((await two.send(rpc('ping'))).status, 401);
  assert.equal(w.auth.passFor({ email: ANA, conn: two.conn }, 'invento'), null);
});

test('an app taken from the person’s own connection stays off it when they get the app back', async (t) => {
  const s = await house(t, {
    APP_INVENTO_EMAILS: OWNER,
    APP_INVENTO_SHARE: 'owner',
    APP_ERB_EMAILS: OWNER,
    APP_ERB_SHARE: 'owner',
    SIGNIN_EMAILS: `${OWNER},${BO}`,
  });
  for (const app of ['invento', 'erb']) s.auth.admin.import({ app, hosts: [BO], people: [] });
  for (const app of ['invento', 'erb']) s.auth.admin.import({ app, people: [{ email: ANA, invited_by: BO }] });
  const ana = await s.ai(ANA),
    bo = await s.ai(BO),
    apps = () => s.db.prepare('SELECT apps FROM oauth_grants WHERE conn = ?').get(ana.conn)?.apps;
  assert.equal((await ana.names()).length, 6);
  assert.equal((await bo.names()).length, 6);
  // Bo is cut off from erb, so whoever Bo brought in loses erb too, and isn't blocked.
  assert.equal(s.auth.admin.cutOff({ email: BO, app: 'erb' }).status, 200);
  assert.equal(apps(), 'invento');
  assert.ok((await ana.names()).every((n) => n.startsWith('invento_')));
});

test('what an app says of its tools is passed on in part, and the log has which kind each is', async (t) => {
  const s = await house(t),
    ana = await s.ai(ANA),
    all = (await ana.send(rpc('tools/list'))).result.tools;
  const see = all.find((x) => x.name === 'invento_list_things');
  assert.deepEqual(see, {
    name: 'invento_list_things',
    description: '[Invento] Your things. invento_add_thing makes one.',
    inputSchema: { type: 'object', properties: { of: { type: 'string', description: 'from invento_list_things' } } },
    annotations: { title: 'See things (Invento)', readOnlyHint: true },
  });
  assert.equal(new Set(all.map((x) => x.name)).size, all.length);
  const r = await ana.use('invento_list_things');
  assert.equal(r._meta, undefined);
  assert.match((await ana.use('invento_add_thing', {})).no, /then invento_add_thing again/);
  await ana.use('invento_drop_things');
  assert.deepEqual(
    s.live
      .state(ANA)
      .calls.map((c) => [c.title, c.effect])
      .reverse(),
    [
      ['See things (Invento)', 'looks'],
      ['Add thing (Invento)', 'changes'],
      ['Drop things (Invento)', 'deletes'],
    ],
  );
  assert.equal(s.live.state(BO).calls.length, 0);
});

test('an app that’s down, too big or sends elsewhere stops only its own tools, and tells nothing of the inside', async (t) => {
  const s = await house(t),
    ana = await s.ai(ANA),
    log = console.error;
  console.error = () => {};
  t.after(() => {
    console.error = log;
  });
  await ana.names();
  s.invento.mode = 'huge';
  assert.match((await ana.use('invento_list_things')).no, /too large/);
  s.invento.mode = 'many';
  assert.match((await ana.use('invento_list_things')).no, /too large/);
  s.invento.mode = 'down';
  const no = (await ana.use('invento_add_thing', { name: 'x' })).no;
  assert.match(no, /Invento can’t be reached just now\. It may have been done/);
  assert.doesNotMatch(no, /502|127\.0|inside/);
  assert.ok((await ana.names()).every((n) => n.startsWith('erb_')));
  assert.match((await ana.use('invento_add_thing', { name: 'x' })).no, /Nothing was done/);
  assert.ok((await ana.use('board_make', { name: 'Still here' })).structuredContent.board_id);
  s.erb.mode = 'moved';
  assert.match((await ana.use('erb_list_things')).no, /can’t be reached/);
});

test('requests to apps wait their turn: two for everyone, one for each person', async () => {
  const at = (email) => ({ email, conn: 'c-1', apps: [{ name: 'invento', label: 'Invento' }] }),
    [ana, bo, cy] = [at(ANA), at(BO), at('cy@example.com')];
  let asked = 0,
    now = 0,
    most = 0;
  const goes = [],
    seen = [];
  const fetchImpl = async (url, { headers, body }) => {
    const m = JSON.parse(body);
    now++;
    most = Math.max(most, now);
    if (m.method === 'tools/list') {
      asked++;
      await new Promise((r) => setTimeout(r, 5));
    } else {
      seen.push(headers.authorization);
      await new Promise((r) => goes.push(r));
    }
    now--;
    return Response.json({ id: m.id, result: { tools: [{ name: 'a_b' }], content: [] } });
  };
  const make = (limits) =>
    makeOwnApps({ passFor: ({ email }) => ({ url: 'http://127.0.0.1/', token: email }), fetchImpl, limits });
  const apps = make({ waitMs: 60 }),
    soon = () => new Promise((r) => setTimeout(r, 15));
  await Promise.all([apps.list(ana), apps.list(ana), apps.list(ana)]);
  assert.equal(asked, 1);
  await Promise.all([ana, bo, cy, at('di@example.com')].map((w) => apps.list(w)));
  assert.equal(most, 2, 'reading a list takes a place too');
  const its = await apps.find(ana, 'invento_a_b');
  assert.equal(its.effect, 'deletes');
  const calls = [ana, ana, bo, cy].map((w) => apps.use(w, its, {}));
  await soon();
  assert.deepEqual(seen, [`Bearer ${ANA}`, `Bearer ${BO}`], 'one of Ana’s, so Bo has a place');
  goes.shift()();
  await soon();
  assert.equal(seen.length, 3);
  assert.equal(now, 2);
  const last = (await Promise.all([calls[0], calls[3]])).map((r) => r.content[0]?.text ?? 'ok');
  assert.equal(last[0], 'ok');
  assert.match(last[1], /too busy just now\. Nothing was done/);
  while (goes.length) goes.shift()();
  assert.ok(!(await calls[1]).isError && !(await calls[2]).isError);
  // One person can't fill the line.
  const many = Array.from({ length: 22 }, () => apps.use(ana, its, {})),
    bos = apps.use(bo, its, {});
  await soon();
  assert.equal(seen.at(-1), `Bearer ${BO}`);
  assert.equal((await Promise.all(many.slice(6))).filter((r) => r.isError).length, 16);
  for (let i = 0; i < 8; i++) {
    while (goes.length) goes.shift()();
    await new Promise((r) => setTimeout(r, 2));
  }
  assert.ok(!(await bos).isError);
  assert.ok((await Promise.all(many.slice(0, 6))).every((r) => !r.isError));
  const full = make({ waiting: 0 });
  assert.deepEqual(await full.list(ana), []);
});
