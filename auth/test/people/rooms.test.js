// The pass of a program that shows the desk outside a browser (src/people/rooms.js): how one is got, all it reaches, and how it ends.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { POLICY_ENV, bootAuth, device } from '../helpers.js';
import { makeRooms } from '../../src/people/rooms.js';
import { makeTrail } from '../../src/system/trail.js';
import os from 'node:os';
import path from 'node:path';

const FRAN = 'fran@example.com',
  FRIEND = 'friend@example.com',
  DAY = 24 * 3600_000;
const env = { ...POLICY_ENV, OWNER_EMAILS: FRAN };
const rand = () => crypto.randomBytes(32).toString('base64url'),
  sha = (s) => crypto.createHash('sha256').update(s).digest('base64url');
const asks = (secret = rand(), more = {}) => ({
  secret,
  q: { port: '50123', state: rand(), hash: sha(secret), ...more },
});
const line = (r) => r.headers.get('location');

/** Someone with a passkey, signed in in their browser: { w, d, pass(step, of) }. */
async function withKey(t, more = {}) {
  const w = await bootAuth(t, { env, ...more }),
    d = device(w.base);
  await w.call('/login?check=add&rd=/');
  const post = async (p, body) => {
    const r = await w.call(`/desk/api/passkeys${p}`, { method: 'POST', body, headers: { origin: w.base } });
    return { status: r.status, ...(await r.json()) };
  };
  const o = await post('/new', {});
  assert.equal(o.status, 200, o.error);
  assert.equal((await post('', d.make(o.options))).status, 200);
  const pass = async (step, of = '') => {
    const a = await post('/ask', { step, of });
    assert.equal((await post('/check', d.sign(a.options))).status, 200);
  };
  return { w, d, pass, post };
}
/** As far as the page with Allow on it: { ask, id }. */
async function toAllow({ w, pass }, ask = asks()) {
  let r = await w.call(`/app/allow?${new URLSearchParams(ask.q)}`),
    page = await r.text();
  assert.equal(r.status, 403, page);
  assert.match(page, /Confirm it’s you/);
  const kept = page.match(/\/confirm\/([\w-]{24})/)[1];
  await pass('app', kept);
  r = await w.call(`/confirm/${kept}`, { method: 'POST', form: {}, headers: { origin: w.base } });
  page = await r.text();
  assert.equal(r.status, 200, page);
  return { ask, page, id: page.match(/name="id" value="([\w-]{43})"/)[1] };
}
const allow = (w, id, yes = '1', headers = { origin: w.base }) =>
  w.call('/app/allow', { method: 'POST', form: { id, allow: yes }, headers });
const trade = async (w, body) => {
  const r = await fetch(`${w.base}/app/pass`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  return { status: r.status, ...(await r.json()) };
};
/** The whole way: a pass, and at(path, how), which asks with it and nothing else. */
async function let1(x) {
  const { ask, id } = await toAllow(x),
    code = new URL(line(await allow(x.w, id))).searchParams.get('code'),
    r = await trade(x.w, { code, secret: ask.secret, system: 'macOS 26', version: '0.1' });
  assert.equal(r.status, 200, r.error);
  return {
    ...r,
    at: (p, { method = 'GET', body, headers = {} } = {}) =>
      fetch(x.w.base + p, {
        method,
        redirect: 'manual',
        headers: {
          cookie: `${r.cookie}=${r.pass}`,
          ...(method === 'GET' ? {} : { origin: x.w.base, 'content-type': 'application/json' }),
          ...headers,
        },
        ...(body ? { body: JSON.stringify(body) } : {}),
      }),
  };
}

test('the whole way: a passkey, Allow, back to this computer, and a pass that opens the desk', async (t) => {
  const x = await withKey(t),
    { w } = x,
    { ask, page, id } = await toAllow(x);
  assert.match(page, /calls itself Hetu Room/);
  assert.ok(!page.includes(ask.q.state) && !page.includes(ask.q.hash), 'what is allowed waits on the server');
  const r = await allow(w, id),
    to = new URL(line(r));
  assert.equal(r.status, 302);
  assert.equal(to.origin + to.pathname, 'http://127.0.0.1:50123/back');
  assert.equal(to.searchParams.get('state'), ask.q.state);
  const got = await trade(w, { code: to.searchParams.get('code'), secret: ask.secret, system: 'macOS 26' });
  assert.equal(got.status, 200);
  assert.ok(!JSON.stringify(w.db.prepare('SELECT * FROM app_passes').all()).includes(got.pass), 'kept as a hash');
  const desk = await fetch(`${w.base}/desk/api/state`, { headers: { cookie: `${got.cookie}=${got.pass}` } });
  assert.equal(desk.status, 200);
  assert.equal((await desk.json()).email, FRAN);
  assert.equal((await trade(w, { code: to.searchParams.get('code'), secret: ask.secret })).status, 403, 'a code twice');
  assert.equal((await allow(w, id)).status, 400, 'Allow twice');
});

test('without a passkey, signing in with Google for this very request comes first', async (t) => {
  const w = await bootAuth(t, { env }),
    ask = asks();
  await w.call('/login?rd=/');
  let r = await w.call(`/app/allow?${new URLSearchParams(ask.q)}`);
  assert.equal(r.status, 302); // in a test, that sign-in answers at once
  r = await w.call(new URL(line(r), w.base).pathname + new URL(line(r), w.base).search);
  assert.match(await r.text(), /open your desk/);
  const other = await w.call(`/app/allow?${new URLSearchParams(asks().q)}`);
  assert.equal(other.status, 302, 'it doesn’t count for another');
});

test('a request that isn’t whole, or that asks to go elsewhere, is refused', async (t) => {
  const { w } = await withKey(t);
  for (const bad of [
    { port: '80' },
    { port: '1023' },
    { port: '65536' },
    { port: '5000a' },
    { port: '05000' },
    { port: '5000.5' },
    { port: '50123@evil.example' },
    { port: '' },
    { state: 'short' },
    { state: `${rand()}x` },
    { hash: rand().slice(1) },
    { hash: `${rand().slice(1)}&` },
  ]) {
    const r = await w.call(`/app/allow?${new URLSearchParams(asks(undefined, bad).q)}`);
    assert.equal(r.status, 400, JSON.stringify(bad));
    assert.equal(line(r), null);
  }
  const page = await (
    await w.call(
      `/app/allow?${new URLSearchParams({ ...asks().q, name: 'Nicer Name', path: '/x', host: 'evil.example' })}`,
    )
  ).text();
  assert.ok(!/Nicer|evil/.test(page), 'the page says only Hetu’s own words');
});

test('Allow is pressed on Hetu’s own page, by who passed the check there', async (t) => {
  const x = await withKey(t),
    { w } = x,
    { id } = await toAllow(x);
  for (const headers of [{ origin: 'https://evil.example' }, { origin: 'null' }, { 'sec-fetch-site': 'cross-site' }])
    assert.equal((await allow(w, id, '1', headers)).status, 403);
  assert.equal(
    (
      await fetch(`${w.base}/app/allow`, {
        method: 'POST',
        headers: { origin: w.base, 'content-type': 'application/x-www-form-urlencoded' },
        body: `id=${id}&allow=1`,
        redirect: 'manual',
      })
    ).status,
    400,
    'nobody signed in',
  );
  const kept = [...w.jar];
  await w.call('/login?rd=/');
  assert.equal((await allow(w, id)).status, 400, 'another session of the same person');
  w.jar.clear();
  for (const [k, v] of kept) w.jar.set(k, v);
  const no = new URL(line(await allow(w, id, '0')));
  assert.equal(no.searchParams.get('no'), '1');
  assert.equal(no.searchParams.get('code'), null);
  const csp = (await w.call(`/app/allow?${new URLSearchParams(asks().q)}`)).headers.get('content-security-policy');
  assert.match(csp, /frame-ancestors 'none'/);
});

test('a code works for a minute, with its secret, and a wrong secret uses it up; guessing is slowed down', async () => {
  let t = 1_900_000_000_000;
  const refused = [],
    rooms = makeRooms({
      db: new DatabaseSync(':memory:'),
      base: 'https://hetu.home.test',
      may: (e) => e === FRAN,
      now: () => t,
      trail: { act() {}, tell() {}, refused: (...a) => refused.push(a) },
    });
  const s = { email: FRAN, id: 's1' },
    code = (ask) => new URL(rooms.answer(s, rooms.offer(s, rooms.read(ask.q), 'c'), true)).searchParams.get('code');
  let ask = asks(),
    c = code(ask);
  assert.equal(rooms.trade({ code: c, secret: rand() }, '1.1.1.1').status, 403);
  assert.equal(rooms.trade({ code: c, secret: ask.secret }, '1.1.1.1').status, 403, 'used up');
  c = code(ask);
  t += 60_000;
  assert.equal(rooms.trade({ code: c, secret: ask.secret }, '1.1.1.1').status, 403, 'too late');
  assert.equal(refused.length, 3);
  assert.deepEqual(refused[0], ['app', { ip: '1.1.1.1' }]);
  for (let i = 0; i < 9; i++) rooms.trade({ code: rand(), secret: rand() }, '1.1.1.1');
  ask = asks();
  c = code(ask);
  assert.equal(rooms.trade({ code: c, secret: ask.secret }, '1.1.1.1').status, 429);
  assert.equal(rooms.trade({ code: c, secret: ask.secret }, '2.2.2.2').status, 200, 'another address isn’t held up');
  const id = rooms.offer(s, ask.q, 'c');
  t += 10 * 60_000;
  assert.equal(rooms.answer(s, id, true), null, 'the button waits ten minutes');
  assert.equal(rooms.COOKIE, '__Host-hetu_app');
});

test('a pass ends after 30 days, or 14 without use, and there are at most five', () => {
  let t = 1_900_000_000_000;
  const rooms = makeRooms({
    db: new DatabaseSync(':memory:'),
    base: 'https://hetu.home.test',
    may: () => true,
    now: () => t,
  });
  const s = { email: FRAN, id: 's1' },
    make = () => {
      const ask = asks(),
        to = new URL(rooms.answer(s, rooms.offer(s, rooms.read(ask.q), 'c'), true));
      return rooms.trade({ code: to.searchParams.get('code'), secret: ask.secret }, '1.1.1.1').pass;
    },
    req = (pass) => ({ headers: { cookie: `a=b; __Host-hetu_app=${pass}` } });
  let p = make();
  t += 14 * DAY - 1;
  assert.ok(rooms.of(req(p)));
  t += 14 * DAY - 1;
  assert.ok(rooms.of(req(p)), 'using it keeps it');
  t += 2 * DAY + 2;
  assert.ok(!rooms.of(req(p)), 'but for 30 days at most');
  p = make();
  t += 14 * DAY;
  assert.ok(!rooms.of(req(p)), 'unused');
  const all = Array.from({ length: 6 }, () => {
    t += 1000;
    return make();
  });
  assert.deepEqual(
    all.map((x) => !!rooms.of(req(x))),
    [false, true, true, true, true, true],
  );
  assert.equal(rooms.list(FRAN).length, 5);
});

test('only an owner gets one, and it counts no longer than they may sign in', async (t) => {
  const w = await bootAuth(t, { env, dev: FRIEND });
  await w.call('/login?rd=/');
  let r = await w.call(`/app/allow?${new URLSearchParams(asks().q)}`);
  for (let i = 0; i < 3 && r.status === 302; i++)
    r = await w.call(new URL(line(r), w.base).pathname + new URL(line(r), w.base).search);
  assert.equal(r.status, 403);
  assert.match(await r.text(), /only for Hetu’s owner/);
  let may = true;
  const rooms = makeRooms({ db: new DatabaseSync(':memory:'), base: 'https://x', may: () => may }),
    s = { email: FRAN, id: 's' },
    ask = asks(),
    code = new URL(rooms.answer(s, rooms.offer(s, ask.q, 'c'), true)).searchParams.get('code'),
    { pass } = rooms.trade({ code, secret: ask.secret }, '');
  const req = { headers: { cookie: `__Host-hetu_app=${pass}` } };
  assert.ok(rooms.of(req));
  may = false;
  assert.equal(rooms.of(req), null);
});

test('every address: the pass opens the desk’s page and what is under /desk/, and nothing else', async (t) => {
  const x = await withKey(t),
    app = await let1(x),
    at = new URL('../../src/', import.meta.url),
    src = fs.readFileSync(new URL('server.js', at), 'utf8'),
    routes = fs.readdirSync(new URL('routes/', at), { recursive: true }).filter((f) => f.endsWith('.js')),
    answers = routes.map((f) => fs.readFileSync(new URL(`routes/${f}`, at), 'utf8')).join('\n'),
    body = src.slice(src.indexOf('  async function handle(req, res, url) {')) + answers;
  // Each address that the server's text names, and one that fits each pattern in it.
  const named = [...body.matchAll(/'((?:GET |POST )?\/[a-z.][\w./-]*)'/g)].map((m) => m[1].replace(/^(GET|POST) /, '')),
    hex = (n) => 'a'.repeat(n);
  const all = new Set([
    '/',
    ...named,
    '/auth/google/callback',
    '/auth/gmail/callback',
    `/confirm/${hex(24)}`,
    `/mail/stop/${hex(24)}`,
    `/hook/${hex(48)}`,
    `/i/${hex(32)}`,
    `/shot-pictures/${hex(48)}/0`,
    `/shot-clips/${hex(48)}`,
    '/verify?app=hetu',
    '/verify?app=invento',
    '/account',
    `/oauth/authorize?${new URLSearchParams({ client_id: 'x' })}`,
    `/app/allow?${new URLSearchParams(asks().q)}`,
  ]);
  assert.ok(all.size > 60, `${all.size}`);
  const say = async (r) =>
      `${r.status} ${line(r)?.replace(/state=\w+/, '')} ${(await r.text()).replace(/[\w-]{24,}/g, '~')}`,
    opened = [];
  for (const p of all)
    for (const method of ['GET', 'POST']) {
      if (/^\/desk\/api\/.*(watch|changes)|^\/desk\/api\/ais$/.test(p)) continue; // held open, tried below
      const how = {
        method,
        redirect: 'manual',
        headers: method === 'POST' ? { origin: x.w.base, 'content-type': 'application/json' } : {},
        ...(method === 'POST' ? { body: '{}' } : {}),
        signal: AbortSignal.timeout(4000),
      };
      const [bare, held] = await Promise.all([
        fetch(x.w.base + p, how).then(say),
        app.at(p, how.body ? { method, body: {} } : { method }).then(say),
      ]).catch(() => ['', '']);
      if (bare !== held) opened.push(p);
    }
  const wrong = [...new Set(opened)].filter((p) => p !== '/' && !p.startsWith('/desk/'));
  assert.deepEqual(wrong, [], 'an address outside the desk knows the pass');
  assert.ok(opened.includes('/') && opened.includes('/desk/api/state'), 'and the desk does open');
  // Whoever asks for a session in the server's text: a new line here is looked at by a person first.
  assert.equal(
    ((src + answers).match(/atDesk\(req\)/g) || []).length,
    11, // the tenth is the desk's own stream of friends' pointers (routes/api/friends.js), the eleventh asks whether a Browser card's sign-in still counts (routes/api/outlets.js)
    'atDesk is for the desk’s page, its API and its cards’ pages only. Is the new one of those?',
  );
  // A session's cookie isn't one, and a pass in the session's cookie isn't either.
  const as = await fetch(`${x.w.base}/desk/api/state`, { headers: { cookie: `fran_session=${app.pass}` } });
  assert.equal(as.status, 401);
  assert.equal(
    (await app.at('/desk/api/settings', { method: 'PUT', body: {}, headers: { origin: 'https://evil.example' } }))
      .status,
    403,
    'only from Hetu’s own page',
  );
});

test('a step that needs a fresh check is refused plainly, also when the browser has just passed it', async (t) => {
  const x = await withKey(t, { keyed: true }),
    app = await let1(x);
  await x.pass('key');
  const add = { service: 'openai', key: 'sk-test-0123456789abcdef0123456789abcdef' },
    checks = [...x.w.jar]
      .map(([k, v]) => `${k}=${v}`)
      .filter((c) => !/session/.test(c))
      .join('; ');
  for (const cookie of [
    `${app.cookie}=${app.pass}`,
    `${app.cookie}=${app.pass}; ${checks}`,
    `${app.cookie}=${app.pass}; ${[...x.w.jar].map(([k, v]) => `${k}=${v}`).join('; ')}`,
  ]) {
    const r = await app.at('/desk/api/keys', { method: 'POST', body: add, headers: { cookie } }),
      j = await r.json();
    assert.equal(r.status, 403, JSON.stringify(j));
    assert.equal(j.check, undefined);
    assert.match(j.error, /in your browser/);
  }
  for (const p of ['/new', '/ask', '/check', ''])
    assert.equal((await app.at(`/desk/api/passkeys${p}`, { method: 'POST', body: {} })).status, 403, p);
});

test('a sensitive card that is open in the browser stays shut in the program', async (t) => {
  const x = await withKey(t),
    app = await let1(x),
    { w } = x,
    id = w.desk.list(FRAN)[0].id,
    stored = () => structuredClone(w.desk.list(FRAN).find((b) => b.id === id));
  const b = stored();
  b.layout = {
    ...b.layout,
    panes: [{ id: 'b', app: 'filter', x: 0, y: 0, w: 480, h: 360, filter: { kind: 'blur', amount: 0.5 } }],
    cables: [],
  };
  assert.equal(w.desk.put(FRAN, id, b).status, 200);
  w.desk.locks.set(FRAN, ['b'], true);
  await x.pass('unlock', id);
  const save = (at, amount) => {
    const n = stored();
    n.layout.panes[0].filter.amount = amount;
    return at(`/desk/api/boards/${id}`, { method: 'PUT', headers: { origin: w.base }, body: n });
  };
  assert.equal((await save(w.call, 0.6)).status, 200, 'the browser may');
  const r = await save(app.at, 0.9);
  assert.equal(r.status, 403);
  assert.match((await r.json()).error, /in your browser/);
  assert.equal(stored().layout.panes[0].filter.amount, 0.6);
});

test('it ends in Settings, on signing out there, on signing out everywhere, and when they’re cut off, and lines held open go too', async (t) => {
  const x = await withKey(t),
    { w } = x,
    on = async (a) => (await a.at('/desk/api/state')).status;
  let a = await let1(x),
    b = await let1(x);
  const held = await a.at('/desk/api/ais'),
    gone =
      held.status === 200
        ? (async () => {
            try {
              for await (const _ of held.body);
            } catch {}
            return true;
          })()
        : null;
  assert.equal(held.status, 200);
  const { apps } = await (await w.call('/desk/api/apps')).json();
  assert.equal(apps.length, 2);
  assert.equal(apps[0].system, 'macOS 26');
  assert.ok(apps[0].ip && apps[0].at && !JSON.stringify(apps).includes('hash'));
  const mine = w.db.prepare('SELECT id FROM app_passes WHERE hash = ?').get(sha(a.pass)).id;
  assert.equal((await w.call(`/desk/api/apps/${mine}`, { method: 'DELETE', headers: { origin: w.base } })).status, 200);
  assert.equal(await on(a), 401);
  assert.equal(await on(b), 200);
  assert.equal(
    await Promise.race([gone, new Promise((r) => setTimeout(r, 3000, false))]),
    true,
    'the line that was held open',
  );
  const out = (pass) =>
    fetch(`${w.base}/app/out`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ pass }),
    });
  assert.equal((await out('hetu_app_nothing')).status, 200);
  assert.equal(await on(b), 200);
  await out(b.pass);
  assert.equal(await on(b), 401);
  a = await let1(x);
  await w.call('/logout', { method: 'POST', form: {}, headers: { origin: w.base } });
  assert.equal(await on(a), 200, 'signing out in one browser leaves it');
  await w.call('/login?rd=/');
  await w.call('/logout', { method: 'POST', form: { everywhere: '1' }, headers: { origin: w.base } });
  assert.equal(await on(a), 401, 'everywhere means here too');
});

test('someone who is cut off loses it too', async (t) => {
  const x = await withKey(t),
    a = await let1(x);
  assert.equal((await a.at('/desk/api/state')).status, 200);
  x.w.auth.rooms.endAll(FRAN, 'cut-off');
  assert.equal((await a.at('/desk/api/state')).status, 401);
  assert.match(
    fs.readFileSync(new URL('../../src/people/core.js', import.meta.url), 'utf8'),
    /sharing\.blocked\(p\.email\)\) \{[^}]*rooms\.endAll\(p\.email, 'cut-off'\)/,
  );
});

test('the log says who let it in, and marks what was done from there', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rooms-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const trail = makeTrail({ dir }),
    x = await withKey(t, { trail }),
    a = await let1(x),
    read = () =>
      fs
        .readdirSync(dir)
        .filter((f) => !f.startsWith('place'))
        .flatMap((f) =>
          fs
            .readFileSync(path.join(dir, f), 'utf8')
            .trim()
            .split('\n')
            .map((l) => JSON.parse(l)),
        );
  const on = read().find((e) => e.do === 'app-on');
  assert.equal(on.who, FRAN);
  assert.ok(on.checked);
  assert.equal(on.via, undefined);
  const mine = (await (await a.at('/desk/api/apps')).json()).apps[0].id;
  await a.at(`/desk/api/apps/${mine}`, { method: 'DELETE' });
  assert.equal(read().find((e) => e.do === 'app-off').via, 'room');
});

test('the program’s half (client-room/signin.js) goes the whole way, and only the right request ends its wait', async (t) => {
  const { signIn, listen } = await import('../../client-room/signin.js'),
    x = await withKey(t),
    post = async (url, body) => {
      const r = await fetch(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      });
      return { status: r.status, body: await r.json() };
    };
  let said = '';
  const open = async (url) => {
    const q = Object.fromEntries(new URL(url).searchParams);
    assert.deepEqual(Object.keys(q), ['port', 'state', 'hash']);
    const { id } = await toAllow(x, { q });
    void fetch(line(await allow(x.w, id))).then(async (r) => {
      said = await r.text();
      assert.match(r.headers.get('content-security-policy'), /default-src 'none'/);
    });
  };
  const got = await signIn({ base: x.w.base, open, post, system: 'macOS 26' });
  assert.match(got.pass, /^hetu_app_/);
  assert.equal(
    (await fetch(`${x.w.base}/desk/api/state`, { headers: { cookie: `${got.cookie}=${got.pass}` } })).status,
    200,
  );
  const state = rand(),
    code = rand(),
    d = await listen(state),
    at = `http://127.0.0.1:${d.port}`,
    dead = (p, o) => assert.rejects(fetch(at + p, o), p);
  await dead(`/back?code=${code}&state=${rand()}`);
  await dead(`/back?code=${code}`);
  await dead(`/back?state=${state}`);
  await dead(`/back/?code=${code}&state=${state}`);
  await dead(`/back?code=${code}&state=${state}`, { method: 'POST' });
  await assert.rejects(
    fetch(`http://localhost:${d.port}/back?code=${code}&state=${state}`),
    'another name for this computer',
  );
  await fetch(`${at}/back?code=${code}&state=${state}`);
  assert.deepEqual(await d.back, { code });
  assert.match(said, /You can go back to Hetu Room/);
  assert.deepEqual(await (await listen(state, { wait: 20 })).back, { late: true });
});

test('Hetu Room starts with no argument at all', async () => {
  const { unknown, SWITCHES } = await import('../../client-room/args.js'),
    here = '/Applications/x';
  assert.equal(unknown(['/x/Hetu Room'], { packaged: true, here }), '');
  assert.equal(unknown(['/x/electron', here], { packaged: false, here }), '');
  assert.equal(unknown(['/x/electron', here], { packaged: true, here }), here);
  for (const s of SWITCHES) {
    assert.equal(unknown(['/x', `--${s}=1`], { packaged: true, here }), `--${s}=1`);
    assert.equal(unknown(['/x'], { packaged: true, here, has: (q) => q === s }), s);
  }
  assert.equal(unknown(['/x', 'https://evil.example'], { packaged: true, here }), 'https://evil.example');
});
