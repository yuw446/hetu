import { MADE_SCRIPTS } from '../../src/basics/basics.js';
import { MAX_BOARDS } from '../../desk/boards/layout.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { deskAt, deskScripts, deskText, wholeDesk } from '../source.js';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { RUN_PATH } from '../../src/custom/code-run.js';
const FILTER = 'basics/card-filter.js',
  BUTTON = 'basics/card-button.js';
import { bootAuth, ERB, GRAPH, OPEN_ENV } from '../helpers.js';
import { makeDesk, migrate, LAYOUT_VERSION } from '../../src/boards/desk.js';
import { menuScale, pinched, screenToWorld, MIN_SCALE, MAX_SCALE } from '../../desk/boards/camera.js';

const signIn = async (call) => {
  await call('/login?rd=/');
};
const put = (w, id, body, origin = w.base) =>
  w.call(`/desk/api/boards/${id}`, { method: 'PUT', body, headers: { origin } });

test('signed out, / is still the sign-in page and the desk API refuses', async (t) => {
  const w = await bootAuth(t);
  assert.match(await (await w.call('/')).text(), /Sign in with Google/);
  assert.equal((await w.call('/desk/api/state')).status, 401);
});

test('signed in, / is the desk; it may frame only the apps this person has', async (t) => {
  const w = await bootAuth(t, { env: OPEN_ENV, dev: 'stranger@example.com' });
  await signIn(w.call);
  const r = await w.call('/');
  assert.equal(r.status, 200);
  const page = await r.text();
  assert.match(page, /<script type="module" src="\/desk\/v\/[0-9a-f]{12}\/desk\.js">/);
  const csp = r.headers.get('content-security-policy');
  assert.ok(
    csp.includes(
      `frame-src ${w.base}/desk/viewers/3/ ${w.base}/desk/made/ ${w.base}/desk/site/preview/ ${w.base}/desk/page ${w.base}${RUN_PATH} https://erb.home.test;`,
    ),
    'erb is open to everyone who signs in; of this address, only the sealed pages',
  );
  assert.doesNotMatch(csp, /invento|graph\.home\.test|hetu\.home\.test/, 'not Invento, and never Hetu itself');
  assert.match(csp, /frame-ancestors 'none'/);
  assert.doesNotMatch(csp, /unsafe-inline/);
  assert.equal(r.headers.get('x-frame-options'), 'DENY');
  for (const f of [
    '/desk/desk.js',
    '/desk/boards/camera.js',
    '/desk/settings/google-way.js',
    '/desk/boards/pinch.js',
    '/desk/boards/still.js',
    '/desk/boards/rest.js',
    '/desk/boards/wheel.js',
    '/desk/boards/far.js',
    '/desk/cards/edge.js',
    '/desk/boards/beside.js',
    '/desk/shared/menu.js',
    '/desk/boards/switches.js',
    '/desk/cords/patch.js',
    '/desk/boards/stack.js',
    '/desk/cords/route.js',
    '/desk/boards/steady.js',
    '/desk/sound/midi.js',
    '/desk/shared/icons.js',
    '/desk/video/video.js',
    '/desk/video/filters.js',
    '/desk/cards/numbers.js',
    '/desk/custom/made.js',
    '/desk/boards/merge.js',
    '/desk/boards/space.js',
    '/desk/settings/connect.js',
    '/desk/desk.css',
  ])
    assert.equal((await w.call(f)).status, 200, f);
  assert.equal((await w.call('/desk/../src/core.js')).status, 404);
  const account = await (await w.call('/account')).text();
  assert.match(account, /Signed in as <b>stranger@example\.com<\/b>/);
  assert.match(account, /<a class="btn small" href="\/">Open your desk<\/a>/);
});

test('the page starts with a loading screen, and its files come as one kept set', async (t) => {
  const w = await bootAuth(t, { env: OPEN_ENV });
  await signIn(w.call);
  const r = await w.call('/'),
    page = await r.text();
  assert.ok(
    page.indexOf('id="loading"') < page.indexOf('rel="stylesheet"'),
    'it shows before anything else has to arrive',
  );
  assert.match(page, /<a href="\/">Try again<\/a>/);
  const css = /<style>([\s\S]*?)<\/style>/.exec(page)[1],
    hash = crypto.createHash('sha256').update(css).digest('base64');
  assert.ok(r.headers.get('content-security-policy').includes(`'sha256-${hash}'`), 'the policy lets its styles in');
  const [, version] = /\/desk\/v\/([0-9a-f]{12})\/desk\.js/.exec(page);
  // Follow the imports the way a browser does: each has to be served, kept, and fetched early.
  const seen = ['desk.js'];
  for (const f of seen) {
    const got = await w.call(`/desk/v/${version}/${f}`);
    assert.equal(got.status, 200, f);
    assert.match(got.headers.get('cache-control'), /immutable/, f);
    assert.ok(page.includes(`<link rel="modulepreload" href="/desk/v/${version}/${f}">`), `${f} is fetched early`);
    for (const [, name] of (await got.text()).matchAll(
      /^(?:import|export)\b[^;]*?\bfrom\s*['"](\.{1,2}\/[^'"]+)['"]/gm,
    )) {
      const at = path.posix.join(path.posix.dirname(f), name);
      if (!seen.includes(at)) seen.push(at);
    }
  }
  assert.ok(seen.length > 5);
  assert.ok(!seen.some((f) => f.includes('/pd')) && !page.includes('/pd'), 'Pd comes only with a Pd card');
  assert.equal((await w.call(`/desk/v/${version}/sound/pd.js`)).status, 200);
  assert.equal((await w.call(`/desk/v/${version}/desk.css`)).status, 200);
  const old = await w.call('/desk/v/000000000000/desk.js');
  assert.equal(old.headers.get('cache-control'), 'no-store', 'another release’s address never keeps this one’s file');
  assert.equal((await w.call(`/desk/v/${version}/server.js`)).status, 404);
});

test('the board comes first: what is inside the cards is asked for after it, with all the files it needs', async (t) => {
  const read = deskText;
  const { WITH } = await import('../../desk/shared/part-files.js');
  const importsOf = (f) =>
    [...read(f).matchAll(/^import\b[^'"]*['"](\.{1,2}\/[\w/-]+\.js)['"]/gm)].map((m) =>
      path.posix.join(path.posix.dirname(f), m[1]),
    );
  const all = (from) => {
    for (const f of from) for (const x of importsOf(f)) if (!from.includes(x)) from.push(x);
    return from;
  };
  const first = all(['desk.js']),
    later = [
      ...new Set(
        [...wholeDesk().matchAll(/\bget\('([\w/-]+\.js)'\)|openPart\('([\w/-]+\.js)'/g)].map((m) => m[1] || m[2]),
      ),
    ];
  for (const f of ['agents/ai.js', 'video/video.js', 'notes/notes.js', 'custom/made.js', 'settings/settings.js'])
    assert.ok(later.includes(f) && !first.includes(f), `${f} doesn’t hold up the board`);
  for (const f of later)
    assert.deepEqual(
      all([f])
        .slice(1)
        .filter((x) => !first.includes(x))
        // the open cards' code, which these ask for by themselves
        .concat(
          {
            'cards/numbers.js': Object.keys(MADE_SCRIPTS).filter((x) => ![FILTER, BUTTON].includes(x)),
            'video/video.js': [FILTER],
            'agents/ai.js': [BUTTON],
          }[f] || [],
        )
        .sort(),
      [...(WITH[f] || [])].sort(),
      `what ${f} brings along`,
    );
  const w = await bootAuth(t, { env: OPEN_ENV }),
    r = await w.call('/desk/video/video.js', { headers: { 'accept-encoding': 'br' } });
  for (const f of new Set([...first, ...later.flatMap((x) => all([x]))]))
    assert.equal((await w.call(`/desk/${f}`)).status, 200, `${f} is served`);
  assert.equal(r.headers.get('content-encoding'), 'br');
  assert.equal(await r.text(), read('video.js'));
  assert.equal(
    (await w.call('/desk/video/video.js', { headers: { 'accept-encoding': 'identity' } })).headers.get(
      'content-encoding',
    ),
    null,
  );
});

test('every file that comes along with a part is there', async (t) => {
  const { WITH } = await import('../../desk/shared/part-files.js'),
    w = await bootAuth(t, { env: OPEN_ENV });
  for (const [part, files] of Object.entries(WITH))
    for (const f of [part, ...files])
      assert.equal((await w.call(`/desk/${f}`)).status, 200, `${f}, which comes with ${part}`);
});

test('the page watches its own start: the script is allowed, comes first, and nothing else inline is', async (t) => {
  const w = await bootAuth(t, { env: OPEN_ENV });
  const check = async (what) => {
    const r = await w.call('/'),
      page = await r.text(),
      csp = r.headers.get('content-security-policy');
    const inline = [...page.matchAll(/<script>([\s\S]*?)<\/script>/g)];
    assert.equal(inline.length, 1, what);
    assert.ok(
      csp.includes(`script-src 'self' 'sha256-${crypto.createHash('sha256').update(inline[0][1]).digest('base64')}'`),
      what,
    );
    assert.doesNotMatch(csp, /unsafe-inline/);
    assert.ok(inline[0].index < page.indexOf('/desk/v/'), `${what}: before the files it watches`);
  };
  await check('signed out');
  await signIn(w.call);
  await check('signed in');
});

test('state lists the apps and starts everyone with one board', async (t) => {
  const w = await bootAuth(t, { env: OPEN_ENV, dev: 'fran@example.com' });
  await signIn(w.call);
  const s = await (await w.call('/desk/api/state')).json();
  assert.equal(s.email, 'fran@example.com');
  assert.deepEqual(s.apps.map((a) => a.name).sort(), ['erb', 'invento']);
  assert.ok(!s.apps.some((a) => a.name === 'hetu'), 'Hetu is the desk, not a pane on it');
  assert.equal(s.apps.find((a) => a.name === 'invento').url, 'https://invento.home.test/');
  assert.equal(s.boards.length, 1);
  assert.equal(s.boards[0].name, 'Desk');
  assert.equal(s.boards[0].layout.v, LAYOUT_VERSION);
});

test('state gives the MCP addresses this person can connect: Hetu alone when they have it, else their own apps', async (t) => {
  const connectors = async (dev) => {
    const w = await bootAuth(t, { env: OPEN_ENV, dev });
    await signIn(w.call);
    return (await (await w.call('/desk/api/state')).json()).connectors;
  };
  assert.deepEqual(
    await connectors('fran@example.com'),
    [{ name: 'hetu', url: GRAPH }],
    'Hetu passes the other apps through',
  );
  assert.deepEqual(
    await connectors('stranger@example.com'),
    [{ name: 'erb', url: ERB }],
    'never an address that would refuse them',
  );
});

test('boards save, conflict on a stale version, and stay with their owner', async (t) => {
  const w = await bootAuth(t, { env: OPEN_ENV, dev: 'fran@example.com' });
  await signIn(w.call);
  const [desk] = (await (await w.call('/desk/api/state')).json()).boards;
  const layout = {
    v: 1,
    camera: { x: 10, y: 20, scale: 0.8 },
    panes: [{ id: 'p-1', app: 'invento', x: 24, y: 48, w: 480, h: 360 }],
    deck: ['p-1'],
  };
  let r = await put(w, 'desk', { name: 'Desk', position: 0, layout, version: desk.version });
  assert.equal(r.status, 200);
  const saved = (await r.json()).board;
  assert.equal(saved.version, desk.version + 1);
  assert.deepEqual(saved.layout.panes[0], layout.panes[0]);

  r = await put(w, 'desk', { name: 'Desk', position: 0, layout, version: desk.version });
  assert.equal(r.status, 409, 'saved from a version that is no longer the latest');
  assert.equal((await r.json()).board.version, saved.version);

  r = await put(w, 'b-work', { name: 'Workbench', position: 1, layout: { panes: [] } });
  assert.equal(r.status, 200, 'a new board');
  assert.equal((await (await w.call('/desk/api/state')).json()).boards.length, 2);
  assert.equal(
    (await w.call('/desk/api/boards/b-work', { method: 'DELETE', headers: { origin: w.base } })).status,
    200,
  );
  assert.equal(
    (await w.call('/desk/api/boards/desk', { method: 'DELETE', headers: { origin: w.base } })).status,
    400,
    'the last board stays',
  );

  const other = await bootAuth(t, { env: OPEN_ENV, dev: 'stranger@example.com' });
  await signIn(other.call);
  const theirs = (await (await other.call('/desk/api/state')).json()).boards;
  assert.equal(theirs.length, 1);
  assert.deepEqual(theirs[0].layout.panes, [], 'each person has their own boards');
});

test('changes must come from the desk page itself', async (t) => {
  const w = await bootAuth(t, { env: OPEN_ENV, dev: 'fran@example.com' });
  await signIn(w.call);
  assert.equal(
    (await put(w, 'desk', { layout: {} }, 'https://invento.home.test')).status,
    403,
    'another home.test site',
  );
  assert.equal(
    (await w.call('/desk/api/boards/desk', { method: 'PUT', body: { layout: {} } })).status,
    403,
    'no Origin at all',
  );
  assert.equal(
    (await w.call('/desk/api/boards/desk', { method: 'DELETE', headers: { origin: 'https://evil.example' } })).status,
    403,
  );
  assert.equal((await put(w, 'Bad Id!', { layout: {} })).status, 400);
});

test('migrate keeps only what it knows and every pane in the deck', () => {
  const m = migrate({
    camera: { x: 'nope', scale: 9 },
    panes: [
      { id: 'p-1', app: 'invento', x: 1, y: 2, w: 10, h: 10000, extra: 1 },
      { id: 'BAD', app: 'x' },
      { id: 'p-2', app: '<script>' },
    ],
    deck: ['ghost'],
    other: true,
  });
  assert.deepEqual(m, {
    v: LAYOUT_VERSION,
    camera: { x: 0, y: 0, scale: 1.5 },
    panes: [{ id: 'p-1', app: 'invento', x: 1, y: 2, w: 240, h: 4000 }],
    deck: ['p-1'],
    cables: [],
  });
});

test('a board that is too big or one board too many is refused', () => {
  const desk = makeDesk({ db: new DatabaseSync(':memory:') });
  desk.list('a@example.com');
  for (let i = 1; i < MAX_BOARDS; i++) assert.equal(desk.put('a@example.com', `b-${i}`, { name: `B${i}` }).status, 200);
  assert.equal(desk.put('a@example.com', 'b-last', { name: 'one more' }).status, 400);
  const panes = Array.from({ length: 40 }, (_, i) => ({ id: `p-${i}`, app: 'invento', x: 0, y: 0, w: 480, h: 360 }));
  assert.equal(
    desk.put('a@example.com', 'b-1', { layout: { panes }, version: 1 }).board.layout.panes.length,
    40,
    'forty panes fit',
  );
});

test('a staging copy can use its own cookie name, and ignores the live one', async (t) => {
  const w = await bootAuth(t, { cookieName: 'hetu_staging_session' });
  const r = await w.call('/login?rd=/');
  assert.match(r.headers.getSetCookie().join('\n'), /^hetu_staging_session=/m);
  assert.ok(!w.jar.has('fran_session'));
  assert.match(await (await w.call('/account')).text(), /Signed in as/);
  const live = await fetch(w.base + '/account', {
    headers: { cookie: `fran_session=${w.jar.get('hetu_staging_session')}` },
  });
  assert.match(await live.text(), /Sign in with Google/, 'a cookie under the live name is not read');
});

test('setup refuses a cookie name with odd characters', async () => {
  const { setup } = await import('../../src/server.js');
  const out = setup({ SESSION_COOKIE: 'bad name;', DEV_LOGIN_EMAIL: 'a@example.com', DATA_DIR: '/tmp/never-used' });
  assert.match(out.problem, /SESSION_COOKIE/);
});

test('developer mode for an owner lists staging copies, and lets the page frame them', async (t) => {
  const env = {
    ...OPEN_ENV,
    OWNER_EMAILS: 'fran@example.com',
    APP_GARDEN_EMAILS: 'fran@example.com',
    APP_GARDEN_STAGING_HOSTS: 'garden-staging.home.test',
  };
  const w = await bootAuth(t, { env, dev: 'fran@example.com' });
  await signIn(w.call);
  let s = await (await w.call('/desk/api/state')).json();
  assert.deepEqual(s.settings, { dev: false, marks: true, quick: null, canDev: true });
  assert.ok(!s.apps.some((a) => a.staging), 'off by default');
  assert.doesNotMatch((await w.call('/')).headers.get('content-security-policy'), /garden-staging/);

  const set = (dev, origin = w.base) =>
    w.call('/desk/api/settings', { method: 'PUT', body: { dev }, headers: { origin } });
  assert.equal((await set(true, 'https://evil.example')).status, 403, 'only from the desk page');
  assert.equal(
    (await w.call('/desk/api/settings', { method: 'PUT', body: { dev: 'yes' }, headers: { origin: w.base } })).status,
    400,
  );
  assert.deepEqual((await (await set(true)).json()).settings, { dev: true, marks: true, quick: null, canDev: true });

  s = await (await w.call('/desk/api/state')).json();
  const names = s.apps.map((a) => a.name);
  assert.deepEqual(
    names.slice(names.indexOf('garden'), names.indexOf('garden') + 2),
    ['garden', 'garden_staging'],
    'right after its app',
  );
  assert.deepEqual(
    s.apps.find((a) => a.name === 'garden_staging'),
    {
      name: 'garden_staging',
      of: 'garden',
      staging: true,
      host: 'garden-staging.home.test',
      url: 'https://garden-staging.home.test/',
    },
  );
  assert.match(
    (await w.call('/')).headers.get('content-security-policy'),
    /frame-src [^;]*https:\/\/garden-staging\.home\.test/,
  );
  // Sign-in may send them back to the staging copy.
  assert.match(
    (await w.call('/login?rd=https://garden-staging.home.test/x')).headers.get('location'),
    /^https:\/\/garden-staging\.home\.test\/x$/,
  );

  assert.deepEqual((await (await set(false)).json()).settings, { dev: false, marks: true, quick: null, canDev: true });
  assert.ok(!(await (await w.call('/desk/api/state')).json()).apps.some((a) => a.staging));
});

test('anyone signed in has a developer mode of their own, which opens nothing that’s only an owner’s', async (t) => {
  const env = {
    ...OPEN_ENV,
    OWNER_EMAILS: 'fran@example.com',
    APP_GARDEN_EMAILS: 'fran@example.com,stranger@example.com',
    APP_GARDEN_STAGING_HOSTS: 'garden-staging.home.test',
  };
  const w = await bootAuth(t, { env, dev: 'stranger@example.com' }),
    set = (dev, origin = w.base) => w.call('/desk/api/settings', { method: 'PUT', body: { dev }, headers: { origin } });
  assert.equal((await set(true)).status, 401, 'not without a sign-in');
  await signIn(w.call);
  const state = async () => (await w.call('/desk/api/state')).json(),
    before = await state();
  assert.equal((await set(true, 'https://evil.example')).status, 403, 'only from the desk page');
  assert.equal((await set(true, 'null')).status, 403, 'nor from a custom card');
  assert.equal((await set('yes')).status, 400);
  assert.equal((await state()).settings.dev, false);
  assert.deepEqual((await (await set(true)).json()).settings, { dev: true, marks: true, quick: null, canDev: false });
  const now = await state();
  assert.ok(now.apps.some((a) => a.name === 'garden'));
  assert.deepEqual({ ...now, settings: 0 }, { ...before, settings: 0 }, 'the same as before, but for the switch');
  assert.doesNotMatch((await w.call('/')).headers.get('content-security-policy'), /garden-staging/);
  assert.equal(
    (
      await (
        await w.call('/desk/api/settings', { method: 'PUT', body: { marks: false }, headers: { origin: w.base } })
      ).json()
    ).settings.dev,
    true,
    'other settings leave it',
  );
  assert.equal((await (await set(false)).json()).settings.dev, false);
});

test('anyone can hide the marks in sockets, for themselves', async (t) => {
  const w = await bootAuth(t, { env: { ...OPEN_ENV, OWNER_EMAILS: 'fran@example.com' }, dev: 'stranger@example.com' });
  await signIn(w.call);
  const put = (body) => w.call('/desk/api/settings', { method: 'PUT', body, headers: { origin: w.base } });
  assert.deepEqual((await (await put({ marks: false })).json()).settings, {
    dev: false,
    marks: false,
    quick: null,
    canDev: false,
  });
  assert.equal((await (await w.call('/desk/api/state')).json()).settings.marks, false);
  assert.equal((await put({ marks: true, dev: true })).status, 200);
  assert.equal((await (await put({ strongBorders: true })).json()).settings.strongBorders, true);
  assert.ok(
    !('strongBorders' in (await (await put({ strongBorders: false })).json()).settings),
    'borders are dimmed again',
  );
  assert.equal((await (await put({ lessMotion: true })).json()).settings.lessMotion, true);
  assert.equal((await (await w.call('/desk/api/state')).json()).settings.lessMotion, true, 'on every device');
  assert.ok(
    !('lessMotion' in (await (await put({ lessMotion: false })).json()).settings),
    'Dynamic, as for everyone who never chose',
  );
  assert.equal((await (await put({ boardLoad: true })).json()).settings.boardLoad, true);
  assert.equal((await (await w.call('/desk/api/state')).json()).settings.boardLoad, true, 'on every device');
  assert.ok(
    !('boardLoad' in (await (await put({ boardLoad: false })).json()).settings),
    'off, as for everyone who never chose',
  );
  const page = async (cookie) =>
    (await (await w.call('/', cookie ? { headers: { cookie } } : {})).text()).match(/<html[^>]*>/)[0];
  assert.equal(await page(), '<html lang="en">', 'what the device is set to');
  const dark = await put({ scheme: 'dark' });
  assert.equal((await dark.json()).settings.scheme, 'dark');
  assert.match(dark.headers.get('set-cookie'), /^hetu_theme=dark; Path=\/; HttpOnly; SameSite=Lax; Max-Age=\d+$/);
  assert.equal(await page(), '<html lang="en" data-scheme="dark">', 'the page starts in it');
  for (const odd of ['blue', '', 1, {}]) assert.equal((await put({ scheme: odd })).status, 400);
  assert.ok(!('scheme' in (await (await put({ scheme: null })).json()).settings));
  assert.equal(await page(), '<html lang="en">');
  assert.equal((await (await put({ stableLayout: false })).json()).settings.stableLayout, false);
  assert.equal((await (await w.call('/desk/api/state')).json()).settings.stableLayout, false, 'on every device');
  assert.equal((await (await put({ noteLinks: 'all' })).json()).settings.noteLinks, 'all');
  assert.equal((await (await w.call('/desk/api/state')).json()).settings.noteLinks, 'all', 'on every device');
  for (const odd of ['some', '', null, true]) assert.equal((await put({ noteLinks: odd })).status, 400);
  assert.ok(!('noteLinks' in (await (await put({ noteLinks: 'away' })).json()).settings), 'as it starts');
  assert.equal((await (await put({ edge: false })).json()).settings.edge, false);
  assert.ok(
    !('edge' in (await (await put({ edge: true })).json()).settings),
    'the line round the board is on for who never chose',
  );
  assert.ok(
    !('stableLayout' in (await (await put({ stableLayout: true })).json()).settings),
    'on, as for everyone who never chose',
  );
  assert.deepEqual(
    (await (await w.call('/desk/api/state')).json()).settings,
    { dev: false, marks: true, quick: null, canDev: false },
    'no way round to developer mode',
  );
});

test('each person chooses the cards in their double-click menu', async (t) => {
  const w = await bootAuth(t, { env: { ...OPEN_ENV, OWNER_EMAILS: 'fran@example.com' }, dev: 'stranger@example.com' });
  await signIn(w.call);
  const put = (quick) => w.call('/desk/api/settings', { method: 'PUT', body: { quick }, headers: { origin: w.base } });
  const now = async () => (await (await w.call('/desk/api/state')).json()).settings.quick;
  const mine = ['note', 'app:erb', 'made:ab12cd34'];
  assert.deepEqual((await (await put(mine)).json()).settings, { dev: false, marks: true, quick: mine, canDev: false });
  for (const bad of [[], 'note', ['note', 'note'], [1], ['<b>'], ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'], {}])
    assert.equal((await put(bad)).status, 400, JSON.stringify(bad));
  assert.deepEqual(await now(), mine, 'what was there stays');
  await w.call('/desk/api/settings', { method: 'PUT', body: { marks: false }, headers: { origin: w.base } });
  assert.deepEqual(await now(), mine, 'another setting leaves it be');
  assert.equal((await put(null)).status, 200);
  assert.equal(await now(), null);
});

test('each person can turn the double-click menu on, and its cards stay chosen', async (t) => {
  const w = await bootAuth(t, { env: { ...OPEN_ENV, OWNER_EMAILS: 'fran@example.com' }, dev: 'stranger@example.com' });
  await signIn(w.call);
  const put = async (body) => {
    const r = await w.call('/desk/api/settings', { method: 'PUT', body, headers: { origin: w.base } });
    assert.equal(r.status, 200);
    return (await r.json()).settings;
  };
  await put({ quick: ['note', 'mic'] });
  assert.ok(!('quickMenu' in (await put({ marks: true }))), 'it’s off at first, also with other settings kept');
  assert.equal((await put({ quickMenu: true })).quickMenu, true);
  const { settings } = await (await w.call('/desk/api/state')).json();
  assert.equal(settings.quickMenu, true, 'it’s kept');
  assert.deepEqual(settings.quick, ['note', 'mic']);
  assert.ok(!('quickMenu' in (await put({ quickMenu: false }))), 'off is the usual');
});

test('staging copies are only ever an owner’s, also for someone else with the app and developer mode on', async (t) => {
  const env = { ...OPEN_ENV, OWNER_EMAILS: 'fran@example.com', APP_ERB_STAGING_HOSTS: 'erb-staging.home.test' };
  const w = await bootAuth(t, { env, dev: 'stranger@example.com' });
  await signIn(w.call);
  const s = await (await w.call('/desk/api/state')).json();
  assert.deepEqual(s.settings, { dev: false, marks: true, quick: null, canDev: false });
  assert.equal(
    (await w.call('/desk/api/settings', { method: 'PUT', body: { dev: true }, headers: { origin: w.base } })).status,
    200,
  );
  const now = await (await w.call('/desk/api/state')).json();
  assert.equal(now.settings.dev, true);
  assert.ok(now.apps.some((a) => a.name === 'erb'));
  assert.ok(!now.apps.some((a) => a.staging));
  assert.doesNotMatch((await w.call('/')).headers.get('content-security-policy'), /erb-staging/);
});

test('notes: passed on to the pieces service for owners only, with who is asking and the desk token', async (t) => {
  const env = { ...OPEN_ENV, OWNER_EMAILS: 'fran@example.com' };
  const PIECES = { url: 'http://127.0.0.1:8797', token: 't'.repeat(40) };
  const seen = [];
  const piecesFetch = async (url, opts) => {
    seen.push({ url, opts });
    return new Response(JSON.stringify({ notes: [] }), { status: 200 });
  };
  const w = await bootAuth(t, { env, dev: 'fran@example.com', pieces: PIECES, piecesFetch });
  await signIn(w.call);
  assert.equal((await (await w.call('/desk/api/state')).json()).notes, true);
  assert.equal((await w.call('/desk/notes/notes.js')).status, 200);
  assert.equal((await w.call('/desk/notes/markdown.js')).status, 200);
  assert.equal((await w.call('/desk/api/notes?q=light%20bars')).status, 200);
  assert.equal(seen[0].url, 'http://127.0.0.1:8797/desk/notes?q=light%20bars');
  assert.equal(seen[0].opts.headers.authorization, `Bearer ${PIECES.token}`);
  assert.equal(seen[0].opts.headers['x-pieces-email'], 'fran@example.com');
  // A change only from the desk page; the path is checked before anything is passed on.
  assert.equal(
    (
      await w.call('/desk/api/notes', {
        method: 'POST',
        body: { title: 'x' },
        headers: { origin: 'https://evil.example' },
      })
    ).status,
    403,
  );
  assert.equal((await w.call('/desk/api/notes/abcd/../../export', { headers: {} })).status, 404);
  assert.equal(
    (await w.call('/desk/api/notes/abcd/wipe', { method: 'POST', body: {}, headers: { origin: w.base } })).status,
    404,
  );
  const r = await w.call('/desk/api/notes/abcd1234', {
    method: 'PUT',
    body: { title: 'T', body: 'B', version: 1 },
    headers: { origin: w.base },
  });
  assert.equal(r.status, 200);
  assert.equal(seen.at(-1).opts.method, 'PUT');
  assert.deepEqual(JSON.parse(Buffer.from(seen.at(-1).opts.body).toString()), { title: 'T', body: 'B', version: 1 });
  assert.equal(seen.length, 2, 'refused calls never reached the pieces service');
});

test("notes: not for someone who isn't an owner, and off when pieces isn't set up", async (t) => {
  const PIECES = { url: 'http://127.0.0.1:8797', token: 't'.repeat(40) };
  const piecesFetch = async () => {
    throw new Error('must not be called');
  };
  const w = await bootAuth(t, {
    env: { ...OPEN_ENV, OWNER_EMAILS: 'fran@example.com' },
    dev: 'stranger@example.com',
    pieces: PIECES,
    piecesFetch,
  });
  await signIn(w.call);
  assert.equal((await (await w.call('/desk/api/state')).json()).notes, false);
  assert.equal((await w.call('/desk/api/notes')).status, 404);
  const v = await bootAuth(t, { env: { ...OPEN_ENV, OWNER_EMAILS: 'fran@example.com' }, dev: 'fran@example.com' });
  await signIn(v.call);
  assert.equal((await (await v.call('/desk/api/state')).json()).notes, false);
  assert.equal((await v.call('/desk/api/notes')).status, 404);
});

test('migrate keeps the note a card holds, and only a valid one', () => {
  const m = migrate({
    panes: [
      { id: 'p1', app: 'note', piece: 'abcd1234' },
      { id: 'p2', app: 'note', piece: '../x' },
      { id: 'p3', app: 'invento', piece: 'abcd1234' },
    ],
  });
  assert.equal(m.panes[0].piece, 'abcd1234');
  assert.equal(m.panes[1].piece, undefined);
  assert.equal(m.panes[2].piece, undefined);
});

test("migrate keeps a note card's last title, trimmed and capped, and on note cards only", () => {
  const m = migrate({
    panes: [
      { id: 'p1', app: 'note', piece: 'abcd1234', title: '  Light bars  ' },
      { id: 'p2', app: 'note', piece: 'abcd1235', title: 'x'.repeat(400) },
      { id: 'p3', app: 'invento', title: 'no' },
      { id: 'p4', app: 'note', piece: 'abcd1236', title: 7 },
    ],
  });
  assert.equal(m.panes[0].title, 'Light bars');
  assert.equal(m.panes[1].title.length, 300);
  assert.equal(m.panes[2].title, undefined);
  assert.equal(m.panes[3].title, undefined);
});

test('migrate keeps cords between panes that are there, once each, and a v1 board has none', () => {
  const panes = ['a1', 'b1', 'c1'].map((id) => ({ id, app: 'note', piece: 'abcd1234' })),
    cord = { from: 'a1', out: 'text', to: 'b1', in: 'text' };
  const m = migrate({
    v: 2,
    panes,
    cables: [
      { ...cord, extra: 1 },
      cord,
      { ...cord, to: 'gone' },
      { ...cord, to: 'a1' },
      { ...cord, out: '<b>' },
      null,
      { ...cord, to: 'c1' },
    ],
  });
  assert.deepEqual(m.cables, [cord, { ...cord, to: 'c1' }]);
  assert.deepEqual(migrate({ v: 1, panes }).cables, []);
});

test('cords save with the board and come back', async (t) => {
  const w = await bootAuth(t, { env: OPEN_ENV, dev: 'fran@example.com' });
  await signIn(w.call);
  const [desk] = (await (await w.call('/desk/api/state')).json()).boards;
  const cables = [{ from: 'p-1', out: 'text', to: 'p-2', in: 'text' }];
  const layout = {
    v: 2,
    panes: [
      { id: 'p-1', app: 'note', piece: 'abcd1234' },
      { id: 'p-2', app: 'note', piece: 'abcd1235' },
    ],
    cables,
  };
  assert.equal((await put(w, 'desk', { name: 'Desk', position: 0, layout, version: desk.version })).status, 200);
  assert.deepEqual((await (await w.call('/desk/api/state')).json()).boards[0].layout.cables, cables);
});

test('a full board of cords and long titles still fits', () => {
  const desk = makeDesk({ db: new DatabaseSync(':memory:') });
  const id = (i) => `p-mabcdefgh${String(i).padStart(2, '0')}xy`;
  const panes = Array.from({ length: 40 }, (_, i) => ({
    id: id(i),
    app: 'note',
    piece: 'a'.repeat(16),
    title: 'x'.repeat(300),
    x: -100000,
    y: -100000,
    w: 480,
    h: 360,
  }));
  const cables = Array.from({ length: 200 }, (_, i) => ({
    from: id(i % 40),
    out: 'text',
    to: id((i + 1 + Math.floor(i / 40)) % 40),
    in: 'text',
  }));
  const out = desk.put('a@example.com', 'full', { layout: { panes, cables } });
  assert.equal(out.status, 200);
  assert.equal(out.board.layout.cables.length, 120);
});

test("migrate keeps a filter card's filter, within bounds, and on filter cards only", () => {
  const m = migrate({
    panes: [
      { id: 'f1', app: 'filter', filter: { kind: 'trails', amount: 7, x: 1 } },
      { id: 'f2', app: 'filter', filter: { kind: '<b>', amount: 0.5 } },
      { id: 'c1', app: 'camera', filter: { kind: 'trails' } },
    ],
  });
  assert.deepEqual(m.panes[0].filter, { kind: 'trails', amount: 1 });
  assert.equal(m.panes[1].filter, undefined);
  assert.equal(m.panes[2].filter, undefined);
});

test('migrate keeps a collapsed card and the size it opens to', () => {
  const m = migrate({
    v: 4,
    panes: [
      { id: 'f1', app: 'filter', w: 480, h: 360, collapsed: true },
      { id: 'f2', app: 'filter', collapsed: 'yes' },
    ],
  });
  assert.deepEqual(m.panes[0], { id: 'f1', app: 'filter', x: 0, y: 0, w: 480, h: 360, collapsed: true });
  assert.equal('collapsed' in m.panes[1], false);
});

test('migrate keeps where a slider is, within bounds, and on cards that have one', () => {
  const m = migrate({
    panes: [
      { id: 's1', app: 'slider', value: 3 },
      { id: 'w1', app: 'wave', value: 0.2 },
      { id: 'i1', app: 'invento', value: 0.2 },
      { id: 'm1', app: 'mic', value: 'loud' },
    ],
  });
  assert.deepEqual(
    m.panes.map((p) => p.value),
    [1, 0.2, undefined, undefined],
  );
});

test('every filter has a name the board can save, and an unknown one becomes the first', async () => {
  const { FILTERS, FIRST, filterOf } = await import('../../desk/video/filters.js');
  for (const kind of Object.keys(FILTERS))
    assert.equal(
      migrate({ panes: [{ id: 'f1', app: 'filter', filter: { kind, amount: 0.25 } }] }).panes[0].filter.kind,
      kind,
    );
  assert.deepEqual(filterOf({ filter: { kind: 'constructor', amount: 0.1 } }), {
    kind: FIRST,
    amount: FILTERS[FIRST].start,
  });
  assert.deepEqual(filterOf({ filter: { kind: 'pixels', amount: 0.1 } }), { kind: 'pixels', amount: 0.1 });
});

test('a menu about something on the board shrinks as the board is zoomed out, and stays readable', () => {
  assert.equal(menuScale(1), 1);
  assert.equal(menuScale(MAX_SCALE), 1);
  assert.ok(menuScale(0.7) < 1 && menuScale(MIN_SCALE) < menuScale(0.7));
  assert.ok(menuScale(MIN_SCALE) * 12.8 >= 10, 'its smallest words are 10px or more');
});

test('a pinch keeps what was between the fingers between them, up to the zoom’s limits', () => {
  const cam = { x: 30, y: -20, scale: 0.8 },
    from = { x: 400, y: 300, spread: 100 };
  for (const spread of [60, 100, 150, 5000, 1]) {
    const to = { x: 460, y: 250, spread },
      now = pinched(cam, from, to),
      was = screenToWorld(from.x, from.y, cam),
      is = screenToWorld(to.x, to.y, now);
    assert.ok(Math.abs(was.x - is.x) < 1e-9 && Math.abs(was.y - is.y) < 1e-9, `at ${spread}`);
    assert.ok(now.scale >= MIN_SCALE && now.scale <= MAX_SCALE);
  }
  assert.ok(Math.abs(pinched(cam, from, { ...from, spread: 150 }).scale - 1.2) < 1e-9);
});

test('each of the desk’s files that asks the server has what it asks with', () => {
  for (const f of deskScripts) {
    const code = deskText(f).replace(/^\s*(\/\/|\*|\/\*).*$/gm, '');
    if (/(?<![.\w])api\(/.test(code))
      assert.match(
        code,
        /import \{[^}]*\bapi\b[^}]*\}|const api =|function \w+\([^)]*\{[^}]*\bapi\b[^}]*\}/,
        `${f} calls api() without it`,
      );
  }
});

// A name declared twice stops the whole desk from starting, and no other test loads desk.js: it needs a page.
test('the desk’s own scripts can be read', () => {
  for (const f of ['desk.js', 'made.js', 'synth.js', 'ai.js'])
    execFileSync(process.execPath, ['--check', fileURLToPath(deskAt(f))], {
      stdio: 'pipe',
    });
});
