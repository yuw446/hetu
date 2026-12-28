// Performance mode (src/custom/apart.js, desk/custom/apart.js): custom cards' pages from four more addresses, which have nothing else.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { bootAuth } from '../helpers.js';
import { NAMES, apartFrom, makeApart } from '../../src/custom/apart.js';
import { FRAME_HEADERS } from '../../src/custom/made.js';
import { ELSEWHERE, IN_SAFE, NOT_SET_UP, canHere, makeApart as makeLanes, spread } from '../../desk/custom/apart.js';

const HOME = 'https://hetu.home.test',
  HOSTS = NAMES.map((n) => `${n}.hetu.home.test`),
  ON = { base: HOME, domain: '.home.test', on: true };

/** The service with a card, and ask(path, { host, method, headers }): straight to it, as nginx does, signed in unless cookie is ''. */
async function withCard(t) {
  const w = await bootAuth(t);
  w.auth.apart = makeApart(ON);
  await w.call('/login?rd=/');
  await w.call('/desk/api/state');
  const board = w.desk.look('fran@example.com')[0].id,
    made = await w.made.use('fran@example.com', 'artifact_make', {
      board,
      name: 'One',
      about: 'A test',
      code: '<main class="card-root">hello</main>',
    });
  assert.ok(made.artifact, JSON.stringify(made));
  const signed = [...(w.jar || [])].map(([k, v]) => `${k}=${v}`).join('; ');
  const ask = (p, { host = HOSTS[0], method = 'GET', headers = {}, cookie = signed } = {}) =>
    new Promise((done, fail) => {
      const { hostname, port } = new URL(w.base),
        r = http.request(
          { hostname, port, path: p, method, headers: { host, ...(cookie ? { cookie } : {}), ...headers } },
          (res) => {
            let body = '';
            res.on('data', (x) => {
              body += x;
            });
            res.on('end', () => done({ status: res.statusCode, headers: res.headers, body }));
          },
        );
      r.on('error', fail);
      r.end();
    });
  return { ...w, ask, page: `/desk/made/${made.artifact}/1`, id: made.artifact };
}

test('each address has the card’s page, sealed as at Hetu’s own but for who may frame it', async (t) => {
  const { ask, page } = await withCard(t),
    home = await ask(page, { host: 'hetu.home.test' });
  assert.equal(home.status, 200);
  assert.equal(home.headers['content-security-policy'], FRAME_HEADERS['Content-Security-Policy']);
  for (const host of HOSTS) {
    const r = await ask(page, { host });
    assert.equal(r.status, 200);
    assert.equal(r.body, home.body);
    const csp = r.headers['content-security-policy'];
    assert.match(csp, /^sandbox allow-scripts allow-forms; default-src 'none';/);
    assert.equal(
      csp.replace(`frame-ancestors ${HOME}`, "frame-ancestors 'self'"),
      FRAME_HEADERS['Content-Security-Policy'],
    );
    assert.ok(csp.endsWith(`frame-ancestors ${HOME}`));
    const rest = ({ headers }) => ({ ...headers, date: '', 'content-security-policy': '' });
    assert.deepEqual(rest(r), rest(home));
    for (const h of ['set-cookie', 'access-control-allow-origin']) assert.equal(r.headers[h], undefined);
  }
});

test('there’s nothing else at them, whoever asks and however the name is written', async (t) => {
  const { ask, page, id } = await withCard(t);
  for (const host of [
    ...HOSTS,
    'RUN0.hetu.home.test',
    'run1.hetu.home.test.',
    'run0.hetu.home.test:443',
    'run2.hetu.home.test.:80',
    'run3.hetu.home.test:',
  ])
    for (const p of [
      '/',
      '/healthz',
      '/login',
      '/account',
      '/verify?app=hetu',
      '/desk/desk.js',
      '/desk/api/state',
      '/admin/people',
      '/site/run0',
      `/desk/made/${id}/0`,
      '/desk/made/try/abcdefgh',
      `/desk/made/${id}/1/`,
      `/${page}`,
    ]) {
      const r = await ask(p, { host });
      assert.equal(r.status, 404, `${host}${p}`);
      assert.equal(r.headers['set-cookie'], undefined);
    }
  for (const method of ['HEAD', 'POST', 'PUT', 'DELETE', 'OPTIONS'])
    assert.equal((await ask(page, { method })).status, 404, method);
  assert.equal((await ask(page, { headers: { connection: 'Upgrade', upgrade: 'websocket' } })).status, 404);
  assert.equal((await ask(page, { cookie: '' })).status, 401);
  assert.equal((await ask(`/desk/made/zzzzzzzzzz/1`)).status, 404);
});

test('inside Work a card of Personal isn’t there, and the other way round', async (t) => {
  const { auth, ask, page, id, made } = await withCard(t),
    home = { host: 'hetu.home.test' },
    board = 'work',
    all = made.page;
  let space = null;
  t.mock.method(auth.profiles, 'inside', () => space && { space });
  t.mock.method(made, 'page', (email, ...rest) =>
    email === board ? rest[0] === 'workcard' && 'work' : all(email, ...rest),
  );
  const both = async (p) => [(await ask(p)).status, (await ask(p, home)).status];
  assert.deepEqual(await both(page), [200, 200]);
  assert.deepEqual(await both('/desk/made/workcard/1'), [404, 404]);
  space = board;
  assert.deepEqual(await both(`/desk/made/${id}/1`), [404, 404]);
  assert.deepEqual(await both('/desk/made/workcard/1'), [200, 200]);
});

test('they stay closed while it isn’t set up, and the desk isn’t told of them', async (t) => {
  const w = await withCard(t);
  w.auth.apart = makeApart({ ...ON, on: false });
  assert.equal((await w.ask('/')).status, 404);
  assert.deepEqual(JSON.parse((await w.ask('/desk/api/state', { host: 'hetu.home.test' })).body).apart, []);
  const policy = async () => (await w.ask('/', { host: 'hetu.home.test' })).headers['content-security-policy'];
  assert.doesNotMatch(await policy(), /run0/);
  w.auth.apart = makeApart(ON);
  const all = HOSTS.map((h) => `https://${h}`);
  assert.deepEqual(JSON.parse((await w.ask('/desk/api/state', { host: 'hetu.home.test' })).body).apart, all);
  const frames = (await policy()).match(/frame-src ([^;]*)/)[1].split(' ');
  assert.deepEqual(
    frames.filter((x) => /run\d/.test(x)),
    all.map((x) => `${x}/desk/made/`),
  );
});

test('a change to Hetu that says it comes from one of them is refused', async (t) => {
  const { ask } = await withCard(t);
  for (const [p, method] of [
    ['/desk/api/settings', 'PUT'],
    ['/desk/api/boards/one', 'PUT'],
    ['/logout', 'POST'],
    ['/invite', 'POST'],
    ['/cutoff', 'POST'],
  ]) {
    const r = await ask(p, { host: 'hetu.home.test', method, headers: { origin: `https://${HOSTS[0]}` } });
    assert.equal(r.status, 403, `${p}: ${r.status} ${r.body}`);
  }
});

test('they come from Hetu’s settings, only where the sign-in goes too, and never for a program’s pass', () => {
  const req = { headers: {} },
    from = (cfg, base = HOME, auth = {}) => apartFrom(cfg, base, auth).forDesk(req).length;
  assert.equal(from({ CARDS_APART: 'on', COOKIE_DOMAIN: '.home.test' }), 4);
  assert.equal(from({ COOKIE_DOMAIN: '.home.test' }), 0);
  assert.equal(from({ CARDS_APART: 'on' }), 0);
  assert.equal(from({ CARDS_APART: 'on', COOKIE_DOMAIN: '.other.run' }), 0);
  assert.equal(from({ CARDS_APART: 'on', COOKIE_DOMAIN: '.home.test' }, HOME, { rooms: { of: () => ({}) } }), 0);
  assert.equal(apartFrom({}, '', {}), null);
});

test('nginx opens exactly those names, for the same pages', () => {
  const conf = fs.readFileSync(path.join(import.meta.dirname, '../../../deploy/nginx-cards.conf'), 'utf8');
  assert.equal(conf.match(/server_name ([^;]*);/)[1], HOSTS.join(' '));
  const at = new RegExp(conf.match(/location ~ "([^"]*)"/)[1]),
    { shut } = makeApart(ON);
  for (const p of ['/desk/made/abcdef/1', '/desk/made/abcdef/0', '/desk/made/abcdef/1234567', '/desk/api/state', '/'])
    assert.equal(at.test(p), !shut({ method: 'GET', headers: { host: HOSTS[0] } }, { pathname: p }), p);
  assert.doesNotMatch(conf, /add_header|proxy_hide_header Content/);
});

// ---------- the desk's side ----------
const keep = (all = {}) => ({
  all,
  getItem: (k) => all[k] ?? null,
  setItem: (k, v) => {
    all[k] = v;
  },
  removeItem: (k) => {
    delete all[k];
  },
});
const lanes = ({
  disk = keep({ 'hetu-apart': '1' }),
  can = true,
  safe = false,
  held,
  cards = [],
  list = ['a', 'b', 'c', 'd'],
} = {}) => {
  const x = makeLanes({ disk: () => disk, can: () => can, safely: () => safe, mode: { on: (k, own) => held ?? own } });
  x.begin(list, () => cards);
  return x;
};

test('the heaviest cards go apart, and each keeps its address', () => {
  assert.deepEqual(
    [
      ...spread(
        [
          ['s', 50],
          ['big', 900],
          ['mid', 300],
          ['t', 50],
        ],
        [0, 0],
      ),
    ],
    [
      ['big', 0],
      ['mid', 1],
      ['s', 1],
      ['t', 1],
    ],
  );
  const loads = JSON.stringify({ big: 900, mid: 400 }),
    x = lanes({
      disk: keep({ 'hetu-apart': '1', 'hetu-apart-loads': loads }),
      cards: ['s1', 's2', 's3', 'mid', 'big'],
    }),
    got = Object.fromEntries(['s1', 'big', 's2', 'mid', 's3', 'new'].map((id) => [id, x.at(id)]));
  assert.equal(new Set([got.big, got.mid]).size, 2);
  for (const id of ['s1', 's2', 's3', 'new']) assert.ok(![got.big, got.mid].includes(got[id]), id);
  for (const id in got) assert.equal(x.at(id), got[id]);
});

test('off at first, and wherever it can’t be', () => {
  assert.equal(lanes({ disk: keep() }).at('x'), '');
  assert.equal(lanes({ disk: keep(), held: true }).at('x'), 'a'); // Heavy work turns it on
  assert.equal(lanes({ held: false }).at('x'), '');
  for (const [how, why] of [
    [{ list: [] }, NOT_SET_UP],
    [{ list: undefined, can: false }, ELSEWHERE],
    [{ safe: true }, IN_SAFE],
  ]) {
    assert.equal(lanes(how).at('x'), '');
    assert.equal(lanes(how).why(), why);
  }
  const x = lanes();
  assert.equal(x.at('x'), 'a');
  x.fails();
  assert.equal(x.at('x'), '');
  assert.equal(x.at('y'), '');
  const y = lanes({ disk: keep() });
  y.set(true);
  assert.ok(y.own());
  assert.equal(y.at('x'), '', 'from the next time the page loads');
});

test('which browsers can', () => {
  const says = (version, more = {}) => ({
    mobile: false,
    platform: 'Windows',
    brands: [{ brand: 'Chromium', version }],
    ...more,
  });
  assert.ok(canHere(says('159')));
  assert.ok(!canHere(says('151')));
  assert.ok(!canHere(says('159', { mobile: true })));
  assert.ok(!canHere(says('159', { platform: 'Android' })));
  assert.ok(!canHere(undefined));
});

test('what a card says of its load is kept, within bounds', () => {
  const disk = keep({ 'hetu-apart': '1' }),
    x = lanes({ disk });
  x.heard('a', { ms: 1e9, between: 0, per: 1000 });
  x.heard('b', { ms: Number.NaN, per: 1000 });
  x.heard('c', null);
  assert.deepEqual(JSON.parse(disk.all['hetu-apart-loads']), { a: 1000 });
});
