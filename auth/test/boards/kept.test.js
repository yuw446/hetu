// Boards kept on a computer: Hetu's side (src/boards/kept.js), and the copy of Hetu there (home/).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { makeAi } from '../../src/agents/ai.js';
import { makeClients } from '../../src/system/clients.js';
import { makeDesk } from '../../src/boards/desk.js';
import { makeKept } from '../../src/boards/kept.js';
import { makeMade } from '../../src/custom/made.js';
import { makePatches } from '../../src/cards/patches.js';
import { makeRecords } from '../../src/cards/records.js';
import { start } from '../../home/index.js';
import { bootAuth } from '../helpers.js';

const E = 'fran@example.com';
const pane = (id, app, more = {}) => ({ id, app, x: 0, y: 0, w: 480, h: 384, ...more });
const layout = (panes, cables = []) => ({
  v: 9,
  camera: { x: 0, y: 0, scale: 1 },
  panes,
  cables,
  deck: panes.map((p) => p.id),
});

/** Hetu, with a computer that keeps boards. */
function hetu({ keeps = true } = {}) {
  const db = new DatabaseSync(':memory:'),
    desk = makeDesk({ db }),
    clients = makeClients({ db });
  const made = makeMade({ db, desk });
  makePatches({ db, desk });
  makeRecords({ db, desk });
  makeAi({ db, desk });
  const kept = makeKept({ db, desk, clients });
  const add = (name) => {
    const r = clients.pair({ code: clients.code(E).code, name, abilities: ['model'] }),
      row = clients.from(`Bearer ${r.token}`);
    clients.offer(row, { keeps, models: [] });
    return { ...r, row: clients.from(`Bearer ${r.token}`) };
  };
  const put = (id, name, l) => {
    const b = desk.list(E).find((x) => x.id === id),
      r = desk.put(E, id, { name, position: 1, layout: l, version: b?.version || 0 }, E);
    assert.equal(r.status, 200, r.error);
    return r;
  };
  const ask = (card, text) =>
    db.prepare('INSERT OR REPLACE INTO desk_ai (email, card, ask, updated_at) VALUES (?, ?, ?, 1)').run(E, card, text);
  return { db, desk, made, clients, kept, add, put, ask, mac: add('Fran’s Mac') };
}
/** What the client does: writes each kept board as a file, and deletes the rest. */
function carry(h, folder, computer = h.mac) {
  const dir = path.join(folder, 'boards'),
    listed = h.kept.list(computer.row);
  fs.mkdirSync(dir, { recursive: true });
  for (const f of fs.readdirSync(dir)) if (!listed.some((b) => `${b.id}.json` === f)) fs.rmSync(path.join(dir, f));
  for (const b of listed) fs.writeFileSync(path.join(dir, `${b.id}.json`), h.kept.fetchOne(computer.row, b.id).text);
}
const room = (t) => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'hetu-home-'));
  t.after(() => fs.rmSync(d, { recursive: true, force: true }));
  return d;
};
async function atHome(t, folder) {
  const home = await start({ folder, port: 0 });
  t.after(() => home.close().catch(() => {}));
  const r = await fetch(home.ticket(), { redirect: 'manual' }),
    cookie = r.headers.getSetCookie()[0].split(';')[0],
    keys = JSON.parse(/'(\{.*?\})'/.exec(await r.text())[1]);
  const call = async (p, method = 'GET', body, headers = {}) => {
    const a = await fetch(home.base + p, {
      method,
      redirect: 'manual',
      headers: { cookie, 'x-hetu-home': keys.page, origin: home.base, 'content-type': 'application/json', ...headers },
      body: body && JSON.stringify(body),
    });
    const text = await a.text();
    let j;
    try {
      j = JSON.parse(text);
    } catch {
      j = text;
    }
    return { status: a.status, j };
  };
  const state = async () => (await call('/desk/api/state')).j;
  return { home, call, state, cookie, keys };
}

test('a board is kept only on a computer that keeps boards, and its token opens no other', () => {
  const h = hetu(),
    other = h.add('Other');
  h.put('b-one', 'One', layout([pane('p-a', 'ai')]));
  h.put('b-two', 'Two', layout([]));
  assert.equal(h.kept.set(E, h.mac.id, 'b-one', true).status, 200);
  assert.deepEqual(h.kept.computers(E).find((c) => c.id === h.mac.id).boards, ['b-one']);
  assert.deepEqual(h.kept.computers(E).find((c) => c.id === other.id).boards, []);
  assert.equal(h.kept.fetchOne(h.mac.row, 'b-two'), null, 'not a kept one');
  assert.equal(h.kept.fetchOne(other.row, 'b-one'), null, 'kept on another');
  assert.equal(h.kept.set('friend@example.com', h.mac.id, 'b-one', true).status, 404, 'someone else’s computer');
  assert.equal(h.kept.set(E, h.mac.id, 'b-none', true).status, 404);
  assert.equal(h.kept.set(E, h.mac.id, 'b-one', false).status, 200);
  assert.deepEqual(h.kept.list(h.mac.row), []);
  const old = hetu({ keeps: false });
  old.put('b-one', 'One', layout([]));
  assert.equal(old.kept.set(E, old.mac.id, 'b-one', true).status, 404);
  assert.deepEqual(old.kept.computers(E), []);
});

test('a copy has the boards its Chain cards run, and no secrets', () => {
  const h = hetu();
  h.put('b-in', 'Inner', layout([pane('p-in', 'enter')]));
  h.put('b-one', 'One', layout([pane('p-a', 'ai'), pane('p-h', 'hook'), pane('p-c', 'chain', { board: 'b-in' })]));
  h.ask('p-a', 'Say hello');
  h.kept.set(E, h.mac.id, 'b-one', true);
  const { text } = h.kept.fetchOne(h.mac.row, 'b-one'),
    { stamp } = h.kept.list(h.mac.row)[0],
    d = JSON.parse(text);
  assert.deepEqual(
    d.boards.map((b) => b.id),
    ['b-one', 'b-in'],
  );
  assert.equal(d.tables.desk_ai[0].ask, 'Say hello');
  assert.equal(h.kept.list(h.mac.row)[0].stamp, stamp, 'the same until something changes');
  h.ask('p-a', 'Say bye');
  assert.notEqual(h.kept.list(h.mac.row)[0].stamp, stamp);
  assert.ok(!text.includes(h.mac.token) && !/hook_|secret|token/i.test(Object.keys(d.tables).join()));
});

test('a copy has the boards that are cards on it, all the way in', () => {
  const h = hetu();
  h.put('b-glow', 'Glow', layout([pane('s', 'slider')]));
  h.put('b-look', 'Look', layout([pane('g', 'folder', { board: 'b-glow' })]));
  h.put('b-stage', 'Stage', layout([pane('l', 'folder', { board: 'b-look' })]));
  assert.equal(h.kept.set(E, h.mac.id, 'b-stage', true).status, 200);
  assert.deepEqual(
    JSON.parse(h.kept.fetchOne(h.mac.row, 'b-stage').text).boards.map((b) => b.id),
    ['b-stage', 'b-look', 'b-glow'],
  );
});

test('the copy opens at home, its triggers off, and opening it changes nothing', async (t) => {
  const h = hetu(),
    folder = room(t);
  h.put(
    'b-one',
    'One',
    layout(
      [pane('p-t', 'timer', { every: 60, on: true }), pane('p-a', 'ai')],
      [{ from: 'p-t', to: 'p-a', out: 'tick', in: 'run' }].slice(0, 0),
    ),
  );
  h.ask('p-a', 'Say hello');
  h.kept.set(E, h.mac.id, 'b-one', true);
  carry(h, folder);
  const { state, call } = await atHome(t, folder),
    s = await state();
  assert.deepEqual(
    s.boards.map((b) => b.name),
    ['One'],
  );
  assert.equal(s.home.computer, 'Fran’s Mac');
  assert.equal(s.boards[0].layout.panes.find((p) => p.id === 'p-t').on, undefined);
  assert.equal(s.home.boards['b-one'].changed, false);
  assert.equal(s.settings.canDev, false);
  assert.equal(s.keys, false);
  const line = JSON.parse(fs.readFileSync(path.join(folder, 'line.json'), 'utf8')),
    mode = fs.statSync(path.join(folder, 'line.json')).mode & 0o777;
  assert.equal(line.id, h.mac.id, 'the cards find their computer');
  assert.equal(mode, 0o600);
  // Looking around isn't a change.
  const b = s.boards[0];
  assert.equal(
    (await call('/desk/api/boards/b-one', 'PUT', { ...b, layout: { ...b.layout, camera: { x: 9, y: 9, scale: 0.5 } } }))
      .status,
    200,
  );
  assert.equal((await state()).home.boards['b-one'].changed, false);
});

test('a newer copy comes in by itself, but never over changes made here', async (t) => {
  const h = hetu(),
    folder = room(t);
  h.put('b-one', 'One', layout([pane('p-a', 'ai')]));
  h.kept.set(E, h.mac.id, 'b-one', true);
  carry(h, folder);
  const { home, state, call } = await atHome(t, folder);
  h.put('b-one', 'Newer', layout([pane('p-a', 'ai'), pane('p-b', 'button')]));
  carry(h, folder);
  home.look();
  let s = await state();
  assert.equal(s.boards[0].name, 'Newer');
  assert.equal(s.boards[0].layout.panes.length, 2);
  assert.equal((await call('/desk/api/boards/b-one', 'PUT', { ...s.boards[0], name: 'Mine' })).status, 200);
  h.put('b-one', 'Newest', layout([]));
  carry(h, folder);
  home.look();
  s = await state();
  assert.equal(s.boards[0].name, 'Mine');
  assert.deepEqual([s.home.boards['b-one'].changed, s.home.boards['b-one'].newer], [true, true]);
  // Not kept any more: it stays, for the work in it.
  h.kept.set(E, h.mac.id, 'b-one', false);
  carry(h, folder);
  home.look();
  s = await state();
  assert.equal(s.boards[0].name, 'Mine');
  assert.equal(s.home.boards['b-one'].left, true);
  assert.equal((await call('/desk/api/home/again', 'POST', { board: 'b-one' })).status, 404);
  h.kept.set(E, h.mac.id, 'b-one', true);
  carry(h, folder);
  home.look();
  assert.equal((await call('/desk/api/home/again', 'POST', { board: 'b-one' })).status, 200);
  s = await state();
  assert.equal(s.boards[0].name, 'Newest');
  assert.equal(s.home.boards['b-one'].changed, false);
  h.kept.set(E, h.mac.id, 'b-one', false);
  carry(h, folder);
  home.look();
  assert.match((await call('/')).j, /No boards on this computer yet/);
});

test('changes and what was taken in are still there after it starts again', async (t) => {
  const h = hetu(),
    folder = room(t);
  h.put('b-one', 'One', layout([pane('p-a', 'ai')]));
  h.kept.set(E, h.mac.id, 'b-one', true);
  carry(h, folder);
  const one = await atHome(t, folder),
    b = (await one.state()).boards[0];
  await one.call('/desk/api/boards/b-one', 'PUT', { ...b, name: 'Mine' });
  await one.home.close();
  assert.ok(!fs.existsSync(path.join(folder, 'line.json')), 'the client’s line ends with it');
  const two = await atHome(t, folder),
    s = await two.state();
  assert.equal(s.boards[0].name, 'Mine');
  assert.equal(s.home.boards['b-one'].changed, true);
});

test('it ends when its folder is deleted', async (t) => {
  const h = hetu(),
    folder = room(t);
  h.put('b-one', 'One', layout([]));
  h.kept.set(E, h.mac.id, 'b-one', true);
  carry(h, folder);
  await new Promise((ok, no) => {
    setTimeout(() => no(new Error('it went on')), 3000).unref();
    start({ folder, port: 0, look: 10, gone: ok }).then((home) => {
      t.after(() => home.close());
      fs.rmSync(folder, { recursive: true });
    });
  });
});

test('a file that isn’t right is left alone, and said', async (t) => {
  const h = hetu(),
    folder = room(t);
  h.put('b-one', 'One', layout([]));
  h.kept.set(E, h.mac.id, 'b-one', true);
  carry(h, folder);
  const { home, state } = await atHome(t, folder),
    file = path.join(folder, 'boards', 'b-one.json'),
    d = JSON.parse(fs.readFileSync(file, 'utf8'));
  const give = (x) => {
    fs.writeFileSync(file, typeof x === 'string' ? x : JSON.stringify(x));
    home.look();
  };
  give({ ...d, desk: d.desk + 1 });
  assert.match((await state()).home.trouble[0], /newer kind of board/);
  give('{"format":1');
  assert.match((await state()).home.trouble[0], /can’t be read/);
  give({ ...d, email: 'friend@example.com' });
  assert.match((await state()).home.trouble[0], /someone else/);
  give({ ...d, tables: { desk_computers: [{ id: 'pc-1' }] } });
  assert.match((await state()).home.trouble[0], /can’t be read/);
  assert.equal((await state()).boards[0].name, 'One');
  give(d);
  assert.deepEqual((await state()).home.trouble, []);
});

test('nobody gets in without the menu bar', async (t) => {
  const h = hetu(),
    folder = room(t);
  h.put('b-one', 'One', layout([]));
  h.kept.set(E, h.mac.id, 'b-one', true);
  carry(h, folder);
  const { home, call, cookie } = await atHome(t, folder),
    url = home.ticket();
  const bare = (p, headers = {}, method = 'GET') => fetch(home.base + p, { method, headers, redirect: 'manual' });
  assert.equal((await bare('/desk/api/state')).status, 401);
  assert.equal((await bare('/')).status, 401);
  assert.equal((await fetch(url)).status, 200);
  assert.equal((await fetch(url, { redirect: 'manual' })).status, 403, 'a link works once');
  assert.equal((await bare(`/open/${'0'.repeat(48)}`)).status, 403);
  // A name of a page's own that points at this computer.
  const named = await new Promise((ok) =>
    http.get(`${home.base}/desk/api/state`, { headers: { host: 'evil.example', cookie } }, (r) => {
      r.resume();
      ok(r.statusCode);
    }),
  );
  assert.equal(named, 421);
  assert.equal((await call('/desk/api/state', 'GET', undefined, { 'sec-fetch-site': 'cross-site' })).status, 403);
  assert.equal((await call('/desk/api/boards/b-one', 'PUT', {}, { origin: 'https://evil.example' })).status, 403);
  assert.equal((await bare('/desk/client/jobs')).status, 401, 'the client’s line needs its token');
  for (const p of [
    '/desk/client/pair',
    '/login',
    '/account',
    '/healthz',
    '/oauth/token',
    '/mcp',
    '/desk/client/boards',
  ])
    assert.notEqual((await call(p, p.endsWith('pair') ? 'POST' : 'GET')).status, 200, p);
  const page = await fetch(home.base + '/', { headers: { cookie } });
  assert.equal(page.status, 200);
  assert.equal(page.headers.get('access-control-allow-origin'), null);
});

test('the cookie alone opens nothing, and an untidy address isn’t read', async (t) => {
  const h = hetu(),
    folder = room(t);
  h.put('b-one', 'One', layout([]));
  h.kept.set(E, h.mac.id, 'b-one', true);
  carry(h, folder);
  const { home, cookie, keys } = await atHome(t, folder);
  // As it's written, which fetch would tidy.
  const raw = (path, headers = {}) =>
    new Promise((ok) =>
      http
        .get({ host: '127.0.0.1', port: new URL(home.base).port, path, headers }, (r) => {
          r.destroy();
          ok(r.statusCode);
        })
        .on('error', () => {}),
    );
  assert.equal(
    await raw('/desk/api/state', { cookie }),
    401,
    'another program on this computer that was sent the cookie',
  );
  assert.equal(await raw('/desk/api/state', { 'x-hetu-home': keys.page }), 401);
  assert.equal(
    await raw('/desk/api/state', { cookie, 'x-hetu-home': keys.frame }),
    401,
    'a custom card’s code knows this one',
  );
  assert.equal(await raw('/desk/api/state', { cookie, 'x-hetu-home': keys.page }), 200);
  // The event stream takes no headers, so there, and only there, the key is in the address.
  assert.equal(await raw(`/desk/api/ai/watch?board=b-one&home=${keys.page}`, { cookie }), 200);
  assert.equal(await raw('/desk/api/ai/watch?board=b-one', { cookie }), 401);
  assert.equal(await raw(`/desk/api/ai/watch?board=b-one&home=${keys.page}`), 401);
  assert.equal(await raw(`/desk/api/state?home=${keys.page}`, { cookie }), 401);
  assert.equal(
    (
      await fetch(`${home.base}/desk/api/boards/b-one?home=${keys.page}`, {
        method: 'PUT',
        headers: { cookie, origin: home.base },
        body: '{}',
      })
    ).status,
    401,
  );
  assert.equal(await raw('/desk/made/a1/1', { cookie }), 401);
  assert.equal(await raw(`/desk/made/a1/1?key=${keys.frame}`, { cookie }), 404);
  for (const p of [
    '/desk/x/../api/state',
    '/desk/../account',
    '/desk/%2e%2e/account',
    '/desk\\..\\account',
    '//evil.example/desk/api/state',
    'http://evil.example/',
  ])
    assert.equal(await raw(p, { cookie, 'x-hetu-home': keys.page, 'sec-fetch-site': 'cross-site' }), 400, p);
  assert.equal(await raw('/open/'), 401);
});

test('a big library is counted without being read, and one too big isn’t kept', () => {
  const h = hetu(),
    url = 'https://cdn.jsdelivr.net/npm/big@1.0.0/big.js';
  const made = h.made.tool(E, 'artifact_make', { name: 'Big', about: 'x', code: `<script src="${url}"></script>` });
  const id = h.desk.list(E).find((b) => b.layout.panes.some((p) => p.made === made.artifact)).id,
    file = (n) =>
      h.db
        .prepare('INSERT OR REPLACE INTO desk_made_files (url, body, at) VALUES (?, ?, ?)')
        .run(url, 'x'.repeat(n), n);
  file(1000);
  assert.equal(h.kept.set(E, h.mac.id, id, true).status, 200);
  const [{ stamp }] = h.kept.list(h.mac.row);
  assert.ok(h.kept.fetchOne(h.mac.row, id).text.includes('x'.repeat(1000)));
  file(2000);
  assert.notEqual(h.kept.list(h.mac.row)[0].stamp, stamp);
  file(17 << 20);
  assert.equal(h.kept.fetchOne(h.mac.row, id).status, 413);
  assert.equal(h.kept.list(h.mac.row).length, 1, 'its computer keeps the copy it has');
  h.kept.set(E, h.mac.id, id, false);
  const r = h.kept.set(E, h.mac.id, id, true);
  assert.equal(r.status, 400);
  assert.match(r.error, /too big/);
});

test('a card set to an online AI says so, and nothing is fetched', async (t) => {
  const h = hetu(),
    folder = room(t);
  h.put('b-one', 'One', layout([pane('p-a', 'ai', { by: 'press' })]));
  h.ask('p-a', 'Say hello');
  h.kept.set(E, h.mac.id, 'b-one', true);
  carry(h, folder);
  const { call } = await atHome(t, folder),
    { minds } = (await call('/desk/api/ai?board=b-one')).j;
  assert.ok(minds.filter((m) => m.id !== 'client').every((m) => m.away && !m.ready));
  assert.ok(!minds.find((m) => m.id === 'client')?.away);
  assert.equal((await call('/desk/api/ai/run', 'POST', { board: 'b-one', from: 'p-a' })).status, 200);
  for (let i = 0; ; i++) {
    const said = JSON.stringify((await call('/desk/api/ai?board=b-one')).j);
    if (/needs the internet/.test(said)) break;
    assert.ok(i < 100, said);
    await new Promise((r) => setTimeout(r, 20));
  }
});

test('the whole way: kept in the desk, fetched with the computer’s token', async (t) => {
  const box = {},
    via = (name, methods) => Object.fromEntries(methods.map((k) => [k, (...a) => box[name][k](...a)]));
  const site = await bootAuth(t, {
    env: { SIGNIN_EMAILS: E, OWNER_EMAILS: E },
    clients: via('clients', ['from', 'computers', 'list', 'told']),
    kept: via('kept', ['computers', 'set', 'list', 'fetchOne']),
  });
  box.clients = makeClients({ db: site.db });
  box.kept = makeKept({ db: site.db, desk: site.desk, clients: box.clients });
  let r = await site.call('/login?rd=/');
  for (let i = 0; i < 4 && r.status === 302; i++) {
    const to = new URL(r.headers.get('location'), site.base);
    r = await site.call(to.pathname + to.search);
  }
  const pc = box.clients.pair({ code: box.clients.code(E).code, name: 'Mac', abilities: ['model'] });
  box.clients.offer(box.clients.from(`Bearer ${pc.token}`), { keeps: true, models: [] });
  const state = await (await site.call('/desk/api/state')).json(),
    id = state.boards[0].id,
    at = `/desk/api/computers/${pc.id}/boards/${id}`;
  assert.deepEqual(state.keepers, [{ id: pc.id, name: 'Mac', boards: [] }]);
  assert.equal(state.home, undefined);
  assert.equal((await site.call(at, { method: 'PUT' })).status, 403, 'only from the desk');
  const put = await site.call(at, { method: 'PUT', headers: { origin: site.base } });
  assert.equal(put.status, 200);
  assert.deepEqual((await put.json()).keepers[0].boards, [id]);
  const as = (p, token) => fetch(site.base + p, token ? { headers: { authorization: `Bearer ${token}` } } : {});
  const list = await (await as('/desk/client/boards', pc.token)).json();
  assert.equal(list.boards[0].id, id);
  assert.ok(list.boards[0].stamp);
  assert.equal((await (await as(`/desk/client/boards/${id}`, pc.token)).json()).board, id);
  assert.equal((await as('/desk/client/boards/other', pc.token)).status, 404);
  assert.equal((await as(`/desk/client/boards/${id}`)).status, 401);
  assert.equal((await site.call(`/desk/client/boards/${id}`)).status, 401, 'signed in isn’t enough');
  assert.equal(
    (await site.call('/desk/api/home/again', { method: 'POST', headers: { origin: site.base }, body: { board: id } }))
      .status,
    404,
    'only in the copy',
  );
});
