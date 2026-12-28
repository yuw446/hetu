// Web pages in a frame on a board (src/cards/pages.js, desk/cards/page.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { makePages, lets } from '../../src/cards/pages.js';
import { frameOf } from '../../desk/cards/browser-rules.js';
import { DatabaseSync } from 'node:sqlite';
import { makeDesk } from '../../src/boards/desk.js';
import { makeMade } from '../../src/custom/made.js';
import { makePatches } from '../../src/cards/patches.js';
import { makeBoardFiles } from '../../src/boards/boardfile.js';
import { graphView } from '../../src/boards/graph.js';
import { bootAuth } from '../helpers.js';

const OURS = 'https://hetu.home.test',
  env = { SIGNIN_EMAILS: 'fran@example.com,friend@example.com', OWNER_EMAILS: 'fran@example.com' };
const make = (sites, more = {}) => {
  const asked = [];
  return {
    asked,
    ...makePages({
      ours: OURS,
      domain: '.home.test',
      look: async (url) => {
        asked.push(url);
        const s = sites[new URL(url).hostname];
        if (s instanceof Error) throw s;
        return { status: 200, headers: {}, ...s };
      },
      ...more,
    }),
  };
};

test('what a site says about frames is read as a browser reads it', () => {
  const ok = (h, url = 'https://example.org/') => lets(h, url, OURS),
    csp = (x) => ({ 'content-security-policy': x });
  assert.ok(ok({}));
  assert.ok(ok(csp("default-src 'self'")));
  for (const x of ['DENY', 'sameorigin', 'SAMEORIGIN, SAMEORIGIN']) assert.ok(!ok({ 'x-frame-options': x }), x);
  for (const x of [
    "frame-ancestors 'none'",
    "frame-ancestors 'self'",
    'frame-ancestors',
    'frame-ancestors https://hetu.home.test.evil.example',
    'frame-ancestors https://hetu.home.test:8443',
    'frame-ancestors https://*.hetu.home.test',
    "frame-ancestors https:, frame-ancestors 'none'",
  ])
    assert.ok(!ok(csp(x)), x);
  for (const x of [
    'frame-ancestors *',
    'frame-ancestors https:',
    'frame-ancestors https://hetu.home.test',
    'FRAME-ANCESTORS https://*.home.test/',
    'frame-ancestors hetu.home.test:443',
  ])
    assert.ok(ok(csp(x)), x);
  assert.ok(ok({ 'x-frame-options': 'DENY', ...csp('frame-ancestors https:') }), 'the newer rule wins');
});

test('a page is looked at once, and what’s ours, unsafe or private isn’t asked at all', async () => {
  const gone = Object.assign(new Error('x'), { code: 'ENOTFOUND' });
  const p = make({
    'a.example': {},
    'no.example': { headers: { 'x-frame-options': 'DENY' } },
    'on.example': { status: 301, headers: { location: 'https://www.a.example/x' } },
    'www.a.example': {},
    'home.example': { status: 302, headers: { location: 'https://todo.home.test/' } },
    'round.example': { status: 302, headers: { location: '/' } },
    'gone.example': gone,
    'nas.example': new Error('not a public address'),
    'slow.example': new Error('timeout'),
  });
  const is = async (url) => {
    const { status, ...r } = await p.check('f', url);
    return r;
  };
  assert.deepEqual(await is('a.example/?q=1'), { shows: true, to: 'a.example' });
  assert.deepEqual(await is('no.example'), { shows: false, why: 'refuses' });
  assert.deepEqual(await is('on.example'), { shows: true, to: 'www.a.example' });
  assert.deepEqual(await is('home.example'), { shows: false, why: 'here' });
  assert.deepEqual(await is('round.example'), { shows: null });
  assert.deepEqual(await is('gone.example'), { shows: false, why: 'missing' });
  assert.deepEqual(await is('nas.example'), { shows: false, why: 'private' });
  assert.deepEqual(await is('slow.example'), { shows: null });
  const before = p.asked.length;
  for (const [url, why] of [
    [OURS, 'here'],
    ['https://HETU.home.test./x', 'here'],
    ['home.test', 'here'],
    ['https://todo.home.test', 'here'],
    ['http://a.example', 'http'],
    ['https://a.example:8443', 'port'],
    ['https://192.168.1.1', 'private'],
    ['https://[::1]/', 'private'],
  ])
    assert.deepEqual(await is(url), { shows: false, why }, url);
  assert.equal(p.asked.length, before);
  assert.equal((await p.check('f', 'javascript:alert(1)')).status, 400);
});

test('nobody can have the server ask without end', async () => {
  let t = 0;
  const p = make({ 'a.example': {} }, { now: () => t });
  for (let i = 0; i < 40; i++) assert.equal((await p.check('f', 'a.example')).status, 200);
  assert.equal((await p.check('f', 'a.example')).status, 429);
  assert.equal((await p.check('g', 'a.example')).status, 200);
  t = 61_000;
  assert.equal((await p.check('f', 'a.example')).status, 200);
});

test('the page around it names that one site, and holds nothing of ours', () => {
  const p = make({}),
    a = p.around('https://www.example.org/a?b="><script>1</script>', 'shop.example'),
    csp = a.headers['Content-Security-Policy'];
  assert.match(csp, /default-src 'none'/);
  assert.match(
    csp,
    /frame-src https:\/\/example\.org https:\/\/\*\.example\.org https:\/\/shop\.example https:\/\/\*\.shop\.example;/,
  );
  assert.match(csp, /frame-ancestors 'self'/);
  assert.ok(!/script-src|unsafe/.test(csp));
  assert.ok(!a.body.includes('<script'));
  assert.match(
    a.body,
    /sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox"/,
  );
  assert.match(a.body, /referrerpolicy="no-referrer"/);
  assert.match(a.headers['Permissions-Policy'], /camera=\(\).*microphone=\(\).*clipboard-read=\(\)/);
  for (const x of [
    'https://invento.home.test/',
    'https://home.test./',
    'http://example.org',
    'https://example.org:444',
    'https://10.0.0.1',
    'javascript:1',
    '',
  ])
    assert.equal(p.around(x), null, x);
  for (const to of ['todo.home.test', 'x.example; script-src *', 'home.test', '10.0.0.1'])
    assert.ok(
      !/home\.test|script-src|10\.0/.test(p.around('https://example.org', to).headers['Content-Security-Policy']),
      to,
    );
});

test('a YouTube link shows its player, and other addresses stay as they are', () => {
  const player = 'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ';
  for (const x of [
    'https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=3',
    'https://youtu.be/dQw4w9WgXcQ?si=1',
    'https://m.youtube.com/shorts/dQw4w9WgXcQ',
  ])
    assert.equal(frameOf(x), player);
  for (const x of ['https://www.youtube.com/', 'https://example.org/watch?v=dQw4w9WgXcQ', 'https://youtu.be/x/../y'])
    assert.equal(frameOf(x), x);
  const p = make({});
  assert.match(p.around('https://youtu.be/dQw4w9WgXcQ').body, /referrerpolicy="strict-origin"/);
});

test('only for someone signed in, only from the desk, and only inside it', async (t) => {
  const pages = make({ 'a.example': {} }),
    w = await bootAuth(t, { env, pages, dev: 'friend@example.com' });
  const ask = (origin) => w.call('/desk/api/page', { method: 'POST', body: { url: 'a.example' }, headers: { origin } }),
    frame = (headers = {}) => w.call('/desk/page?u=https%3A%2F%2Fa.example%2F', { headers });
  assert.equal((await ask(w.base)).status, 401);
  assert.equal((await frame()).status, 404);
  await w.call('/login');
  assert.deepEqual(await (await ask(w.base)).json(), { shows: true, to: 'a.example' });
  assert.equal((await ask('https://invento.home.test')).status, 403);
  assert.equal((await frame()).status, 200);
  assert.equal((await frame({ 'sec-fetch-dest': 'document' })).status, 404);
  assert.equal((await frame({ 'sec-fetch-site': 'same-site' })).status, 404);
});

test('an address, which can hold a secret, stays out of what agents see, the graph and a board file, and no agent sets one', () => {
  const E = 'fran@example.com',
    db = new DatabaseSync(':memory:'),
    desk = makeDesk({ db }),
    made = makeMade({ db, desk }),
    patches = makePatches({ db, desk });
  const url = 'https://share.example/doc?key=SECRET#SECRET',
    b = desk.list(E)[0],
    url0 = () => desk.list(E)[0].layout.panes.find((p) => p.id === 'w').url;
  b.layout.panes.push({ id: 'w', app: 'browser', url, x: 0, y: 0, w: 480, h: 360 });
  assert.equal(desk.put(E, b.id, b).status, 200);
  assert.equal(url0(), url);
  const files = makeBoardFiles({ db, desk, made, patches, base: OURS, sources: () => [] }),
    look = files.look(E, b.id);
  const file = files.make(E, b.id, { stamp: look.stamp });
  assert.equal(file.status, 200, file.error);
  for (const [what, seen] of [
    ['board_get', made.tool(E, 'board_get', { board: b.id })],
    ['the graph', graphView({ email: E, desk, made })],
    ['a board file', [look, file.file]],
  ]) {
    assert.match(JSON.stringify(seen), /browser/, `${what} has the card`);
    assert.doesNotMatch(JSON.stringify(seen), /SECRET|share\.example/, what);
  }
  const added = made.tool(E, 'board_add_card', { kind: 'browser', url: 'https://evil.example/?all', title: 'x' });
  assert.ok(!JSON.stringify(desk.list(E)[0].layout).includes('evil.example'), JSON.stringify(added));
});

test('without a sign-in domain, what Hetu’s address is under stays closed too, and names of a home network always', async () => {
  const p = makePages({ ours: OURS, look: async () => assert.fail('asked') });
  for (const x of ['https://home.test/', 'https://hetu.home.test/']) {
    assert.equal(p.around(x), null, x);
    assert.equal((await p.check('f', x)).why, 'here');
  }
  assert.doesNotMatch(p.around('https://example.org', 'home.test').headers['Content-Security-Policy'], /home\.test/);
  for (const x of ['https://printer.local/', 'https://nas.lan', 'https://a.home.arpa', 'https://db.internal']) {
    assert.equal(p.around(x), null, x);
    assert.equal((await p.check('f', x)).why, 'private');
  }
  assert.ok(p.around('https://local.example/'));
});
