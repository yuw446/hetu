// The shelf (src/shelf/, src/routes/shelf.js), and opening a pack from it on a desk (desk/shelf/).
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import http from 'node:http';
import zlib from 'node:zlib';
import { DatabaseSync } from 'node:sqlite';
import { makeBoardFiles } from '../../src/boards/boardfile.js';
import { makeDesk } from '../../src/boards/desk.js';
import { OURS } from '../../src/boards/ours.js';
import { makeShown } from '../../src/boards/shown.js';
import { makePatches } from '../../src/cards/patches.js';
import { makeMade } from '../../src/custom/made.js';
import { FRANS, makePacks, shelfFrom } from '../../src/shelf/packs.js';
import { packPage, shelfPage } from '../../src/shelf/shelf-page.js';
import { makeLocal } from '../../desk/boards/local.js';
import { linkTo, readLink, keepLink, takeLink } from '../../desk/shared/links.js';
import { bytesAt, fetchPack, readList } from '../../desk/shelf/packs.js';
import { packLabels } from '../../desk/shelf/pack-labels.js';
import { ownHetu } from '../../desk/shelf/shelf-page.js';
import { bootAuth } from '../helpers.js';

const HERE = 'https://hetu.example.com',
  SHELF = 'https://shelf.example.com/shelf/';
const db = new DatabaseSync(':memory:'),
  desk = makeDesk({ db }),
  made = makeMade({ db, desk }),
  files = makeBoardFiles({ db, desk, made, patches: makePatches({ db, desk }) }),
  packs = makePacks({ files });
const starter = packs.one('starter');
const hashOf = (x) => crypto.hash('sha256', x);

test('the shelf is off until it’s turned on', async (t) => {
  const { call } = await bootAuth(t);
  for (const p of ['/shelf', '/shelf/starter', '/shelf/list.json', starter.now.path])
    assert.equal((await call(p)).status, 404, p);
});

test('on, anyone can open it, and it sends no cookie', async (t) => {
  const { call } = await bootAuth(t, { packs });
  for (const p of ['/shelf', '/shelf/starter']) {
    const r = await call(p),
      page = await r.text();
    assert.equal(r.status, 200);
    assert.equal(r.headers.get('set-cookie'), null);
    assert.equal(r.headers.get('cache-control'), 'no-store', 'it says whether someone is signed in');
    assert.match(
      r.headers.get('content-security-policy'),
      /default-src 'none'.*form-action 'none'.*frame-ancestors 'none'/,
    );
    assert.match(page, /Fran(’|&#8217;)s Hetu Starter pack/);
    assert.match(page, /It all runs in your browser/);
    assert.doesNotMatch(page, / style="|<script>/, 'its policy lets no inline style or script through');
  }
  assert.equal((await call('/shelf', { method: 'POST' })).status, 405);
  for (const p of [
    '/shelf/nothing',
    '/shelf/starter/code-99.txt',
    '/shelf/starter/code-0.txt',
    '/shelf/pictures/..%2fpacks.js',
    '/shelf/starter/0123456789abcdef.hetu.json',
  ])
    assert.equal((await call(p)).status, 404, p);
});

test('nothing in the page’s own address reaches the page', async (t) => {
  const { call } = await bootAuth(t, { packs }),
    plain = await (await call('/shelf')).text();
  assert.equal(await (await call('/shelf?own=evil.example&hetu=https://evil.example')).text(), plain);
});

test('a pack’s file is a download that any Hetu’s page may fetch, and never runs here', async (t) => {
  const { call } = await bootAuth(t, { packs }),
    r = await call(starter.now.path),
    text = await r.text();
  assert.equal(hashOf(text), starter.now.hash);
  assert.ok(starter.now.path.includes(starter.now.hash.slice(0, 16)));
  assert.equal(r.headers.get('access-control-allow-origin'), '*');
  assert.equal(r.headers.get('access-control-allow-credentials'), null);
  assert.equal(r.headers.get('x-content-type-options'), 'nosniff');
  assert.match(r.headers.get('content-disposition'), /^attachment; filename="starter-1\.hetu\.json"$/);
  assert.match(r.headers.get('content-security-policy'), /sandbox/);
  assert.equal(r.headers.get('cache-control'), 'public, max-age=3600', 'an hour at most');
  const list = await call('/shelf/list.json');
  assert.equal(list.headers.get('access-control-allow-origin'), '*');
  assert.deepEqual((await list.json()).packs[0].releases, [{ release: starter.now.hash, n: 1 }]);
  const code = await call('/shelf/starter/code-1.txt');
  assert.match(code.headers.get('content-type'), /^text\/plain/);
  assert.equal(code.headers.get('access-control-allow-origin'), null, 'only the files and the list');
  assert.equal((await call('/shelf')).headers.get('access-control-allow-origin'), null);
});

test('every pack’s key is its own, its pictures are there, and its labels come from its file', async (t) => {
  const { call } = await bootAuth(t, { packs }),
    keys = [...OURS, ...packs.all()].map((x) => x.key);
  assert.equal(new Set(keys).size, keys.length);
  for (const x of packs.all())
    for (const s of ['light', 'dark']) assert.equal((await call(`/shelf/pictures/${x.key}-${s}.webp`)).status, 200);
  assert.deepEqual(
    starter.now.labels.map((l) => [l.name, !!l.out]),
    [
      ['Camera', false],
      ['Microphone', false],
      ['9 cards with code', false],
    ],
  );
});

const cards = (...list) => ({ code: [], boards: [{ cords: [], cards: list.map((c, i) => ({ id: `c${i}`, ...c })) }] });
test('labels: what can leave comes first, nothing is said as such, and what reaches code in a browser that can’t seal it', () => {
  assert.deepEqual(
    packLabels(cards({ kind: 'slider' })).map((l) => l.name),
    ['Asks for nothing'],
  );
  assert.deepEqual(
    packLabels(cards({ kind: 'camera' }, { kind: 'ai', who: 'claude' }, { kind: 'source', app: 'note' })).map(
      (l) => l.key,
    ),
    ['ai', 'camera', 'yours'],
  );
  const code = { id: 'a1', services: ['api.example.com'], inlets: [{ name: 'v', type: 'video' }], outlets: [] },
    doc = {
      code: [code],
      boards: [
        {
          cards: [
            { id: 'c1', kind: 'camera' },
            { id: 'c2', kind: 'filter' },
            { id: 'c3', kind: 'made', code: 'a1' },
          ],
          cords: [
            { from: 'c1', out: 'video', to: 'c2', in: 'video' },
            { from: 'c2', out: 'video', to: 'c3', in: 'v' },
          ],
        },
      ],
    };
  assert.deepEqual(
    packLabels(doc, { sealed: true }).map((l) => l.name),
    ['Asks api.example.com', 'Camera', '1 card with code'],
  );
  const open = packLabels(doc, { sealed: false });
  assert.deepEqual([open[0].key, open[0].gets], ['leak', 'your camera']);
  assert.deepEqual(
    packLabels(doc, { without: { c3: 'Not for you' } }).map((l) => l.key),
    ['camera'],
  );
});

test('the page says that it all runs in the browser only of code that’s known, and of nothing that can send something out', () => {
  const o = { signed: false, base: '/desk/v/1/', links: false },
    page = (more) => packPage({ ...starter, now: { ...starter.now, ...more } }, o);
  assert.match(page({}), /It all runs in your browser/);
  const strange = page({ known: false, by: '<b>Mallory' });
  assert.doesNotMatch(strange, /It all runs in your browser|<b>Mallory/);
  assert.match(strange, /It has code by &#60;b&#62;Mallory/);
  assert.doesNotMatch(
    page({ labels: [{ icon: 'send', out: true, name: 'Sends', says: '' }] }),
    /It all runs in your browser/,
  );
  assert.match(shelfPage([], o), /Nothing is on the shelf now/);
  assert.match(shelfPage(packs.all(), { ...o, signed: true }), /href="\/\?pack=starter"/);
});

test('SHELF_FROM: Fran’s unless it says another plain https address, or off', () => {
  assert.equal(shelfFrom(undefined), FRANS);
  assert.equal(shelfFrom(' off '), '');
  assert.equal(shelfFrom('https://hetu.example.com/shelf'), 'https://hetu.example.com/shelf/');
  assert.equal(shelfFrom('http://localhost:8794/shelf/', { local: true }), 'http://localhost:8794/shelf/');
  for (const no of [
    'http://localhost:8794/shelf/',
    'http://a.example/',
    'javascript:1',
    'https://a:b@c.example/',
    'https://*.example/',
    'https://a.example/?x',
    'a.example',
    "https://a.example; script-src 'unsafe-inline'",
  ])
    assert.throws(() => shelfFrom(no), /SHELF_FROM/, no);
});

test('the desk’s page may ask that one address and no other', async (t) => {
  const { call } = await bootAuth(t, { shelf: SHELF }),
    csp = async () => (await call('/')).headers.get('content-security-policy');
  assert.doesNotMatch(await csp(), /shelf\.example/, 'signed out, nothing is fetched');
  await call('/login?rd=/');
  assert.match(await csp(), /connect-src 'self' https:\/\/shelf\.example\.com;/);
  assert.equal((await (await call('/desk/api/state')).json()).shelf, SHELF);
});

test('an address with a pack in it: only a short name and a whole hash count, and only they are carried through a sign-in', () => {
  const hash = 'ab'.repeat(32);
  assert.deepEqual(readLink('/?pack=starter', HERE), { pack: 'starter' });
  assert.deepEqual(readLink(`/?pack=starter&release=${hash}&from=https://evil.example`, HERE), {
    pack: 'starter',
    release: hash,
  });
  assert.deepEqual(readLink('/?play=starter', HERE), { play: 'starter' });
  for (const no of [
    '?pack=',
    '?pack=../x',
    '?pack=Starter',
    '?pack=a%2Fb',
    '?pack=%3Cb%3E',
    `?pack=${'a'.repeat(21)}`,
    '?pack=starter&release=abc',
    `?pack=starter&release=${hash.toUpperCase()}`,
    '?pack=starter&release=',
    '?play=a.b',
  ])
    assert.deepEqual(readLink(`/${no}`, HERE), { wrong: true }, no);
  const m = new Map(),
    store = () => ({
      getItem: (k) => m.get(k) ?? null,
      setItem: (k, v) => m.set(k, v),
      removeItem: (k) => m.delete(k),
    });
  keepLink(readLink(`/?pack=starter&release=${hash}&x=1`, HERE), HERE, { store });
  assert.equal(linkTo({ pack: 'starter', release: hash }, HERE), `${HERE}/?pack=starter&release=${hash}`);
  assert.deepEqual(takeLink(HERE, { store }), { pack: 'starter', release: hash });
});

test('a typed address: https, no name or password, and only its host', () => {
  for (const [typed, at] of [
    ['hetu.example.com', 'https://hetu.example.com'],
    [' https://hetu.example.com/some/path?x=1#y ', 'https://hetu.example.com'],
    ['hetu.example.com:8443', 'https://hetu.example.com:8443'],
    ['localhost:8794', 'http://localhost:8794'],
    ['http://localhost:8794', 'http://localhost:8794'],
    ['http://hetu.example.com', ''],
    ['https://me:pw@hetu.example.com', ''],
    ['hetu.example.com@evil.example', ''],
    ['https://hetu.home.test@evil.example/', ''],
    ['javascript:alert(1)', ''],
    ['data:text/html,x', ''],
    ['hetu', ''],
    ['a b.example', ''],
    ['', ''],
    [null, ''],
  ])
    assert.equal(ownHetu(typed), at, String(typed));
});

/** A shelf as a stranger might run it. */
function shelf(bytes = Buffer.from('a pack'), { releases = [{ release: hashOf(bytes), n: 1 }], sent = bytes } = {}) {
  const asked = [];
  const fetchImpl = async (address, how) => {
    asked.push([address, how]);
    return new Response(
      address.endsWith('list.json') ? JSON.stringify({ packs: [{ pack: 'starter', releases }] }) : sent,
    );
  };
  return { asked, fetchImpl };
}
test('a pack is fetched from the one shelf without cookies, redirects or a referrer, and its hash has to be on the list', async () => {
  const good = Buffer.from('a pack'),
    hash = hashOf(good),
    s = shelf(good),
    got = await fetchPack(SHELF, { pack: 'starter', release: hash }, s);
  assert.deepEqual(
    [Buffer.from(got.bytes).toString(), got.from],
    ['a pack', { shelf: 'shelf.example.com/shelf', n: 1, note: '' }],
  );
  assert.deepEqual(
    s.asked.map(([a]) => a),
    [`${SHELF}list.json`, `${SHELF}starter/${hash.slice(0, 16)}.hetu.json`],
  );
  for (const [, how] of s.asked)
    assert.deepEqual([how.credentials, how.redirect, how.referrerPolicy], ['omit', 'error', 'no-referrer']);
  assert.match(
    (await fetchPack(SHELF, { pack: 'starter' }, shelf(good, { sent: Buffer.from('a pacK') }))).error,
    /isn’t the pack/,
    'one byte changed',
  );
  const old = await fetchPack(SHELF, { pack: 'starter', release: 'c'.repeat(64) }, s);
  assert.equal(old.bytes.length, 6);
  assert.match(old.from.note, /isn’t on the shelf any more/, 'the newest instead, and it says so');
  const none = shelf(good, { releases: [] });
  assert.match((await fetchPack(SHELF, { pack: 'starter', release: hash }, none)).error, /isn’t on the shelf/);
  assert.equal(none.asked.length, 1, 'a file that isn’t on the list isn’t fetched');
});

test('what a list says counts only in the right form', () => {
  assert.equal(readList('<html>'), null);
  assert.equal(readList('{"packs":{}}'), null);
  const list = readList(
    JSON.stringify({
      packs: [
        null,
        { pack: '../x', releases: [] },
        {
          pack: 'ok',
          releases: [
            null,
            { release: '../../x', n: 1 },
            { release: 'a'.repeat(64), n: '<b>' },
            { release: 'b'.repeat(64), n: 2 },
          ],
        },
      ],
    }),
  );
  assert.deepEqual([...list], [['ok', [{ release: 'b'.repeat(64), n: 2 }]]]);
});

test('a redirect and an endless file, with a real server', async (t) => {
  let sent = 0;
  const server = http.createServer((req, res) => {
    if (req.url === '/away') return res.writeHead(302, { Location: '/small' }).end();
    if (req.url === '/small') return res.end('ok');
    res.writeHead(200); // it says no length
    const more = () => {
      sent += 65536;
      if (!res.destroyed) res.write(Buffer.alloc(65536), more);
    };
    more();
  });
  await new Promise((go) => server.listen(0, '127.0.0.1', go));
  t.after(() => (server.closeAllConnections(), server.close()));
  const at = `http://127.0.0.1:${server.address().port}`;
  assert.equal(Buffer.from(await bytesAt(`${at}/small`, 100)).toString(), 'ok');
  assert.equal(await bytesAt(`${at}/away`, 100), null);
  assert.equal(await bytesAt(`${at}/endless`, 1_000_000), null);
  assert.ok(sent < 20_000_000, 'it stopped listening');
});

test('without an account: only what’s known can be played, and it’s on the board only once it’s asked for', async () => {
  assert.deepEqual(
    packs.toPlay().map((x) => x.key),
    ['starter'],
  );
  const shown = await makeShown({ ours: packs.toPlay() }),
    hetu = await import(
      `data:text/javascript;base64,${zlib.gunzipSync(shown.files.get(shown.script).body).toString('base64')}`
    ),
    m = new Map(),
    local = makeLocal({ hetu, storage: { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v) } }),
    ask = async (path, method = 'GET', body) =>
      (await local(`/desk/api/${path}`, { method, body: body && JSON.stringify(body) })).json();
  const first = await ask('state');
  assert.deepEqual([first.boards.length, first.beside, first.given], [1, [], []]);
  const { board } = await ask('ours/starter', 'POST', {});
  assert.equal(board.layout.panes.length, 16);
  assert.equal((await ask('ours/starter', 'POST', {})).board.id, board.id, 'played again, it’s the same one');
  const next = await ask('state');
  assert.deepEqual([next.boards.length, next.given.map((x) => x.key)], [2, ['starter']]);
});

test('a pack whose code isn’t known has no Play, and isn’t sent to visitors', () => {
  const strange = makePacks({
    files,
    packs: [{ key: 'strange', about: '', releases: [{ n: 1, file: 'starter-1.hetu.json', says: '' }] }],
  });
  assert.equal(strange.all().length, 1);
  assert.deepEqual(strange.toPlay(), []);
  assert.doesNotMatch(shelfPage(strange.all(), { signed: false, base: '/' }), /data-plays="1"/);
});
