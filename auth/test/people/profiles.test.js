// Personal and Work (src/people/profiles.js): neither ever hears of the other. A word is put in every table of the one, and then looked for in all that
// the other can ask. A table or an address that's new is in here by itself.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import { gzipSync } from 'node:zlib';
import { DatabaseSync } from 'node:sqlite';
import { answersInWork, isSpace, markOf } from '../../src/people/profiles.js';
import { EMAIL } from '../../src/people/sharing.js';
import { FRAN, FRIEND, WORD, ADMIN, layout, open, stateOf, whole } from './whole.js';
import { keysSecret, makeKeys } from '../../src/people/keys.js';
import { makeAllowance } from '../../src/people/allowance.js';

// Tables that keep nothing under one person's address, and why Work can't read one: a new one is looked at by a person, and put here.
const NOT_BY_EMAIL = {
  profiles: 'the profiles themselves',
  session_profiles: 'the profiles themselves',
  kept_browsers: 'which browsers are kept in Work, and that’s never told',
  kept_sessions: 'the same',
  codes: 'invitations are the person’s',
  seal_keys: 'Hetu’s own keys',
  seal_began: 'Hetu’s own',
  desk_items: 'Invento stays in Personal',
  desk_made_files: 'libraries for cards, from the internet',
  desk_computer_pace: 'how fast models answer, by the id of a computer. Work’s have none, and read none',
  desk_agent_forget: 'ids of deleted chats, told only to the computer that had them',
  desk_check_files: 'their fingerprints, for the owner’s security check',
  desk_reopened_since: 'Hetu’s own: when it began to keep which cards were closed',
  desk_agent_sums: 'under the id of a saved conversation, whose own table has the address',
  desk_plan_use: 'under the id of a computer, and Work’s can’t send any',
  desk_travel: 'under the id of a computer, and Work’s can’t have it',
  desk_home_copies: 'computers stay in Personal',
  desk_loan_runs: 'computers stay in Personal, and what’s lent of them',
  desk_feedback_sorted: 'feedback stays in Personal',
  desk_app_tools: 'under the id of an app, whose own table has the address',
  desk_app_pages: 'under the id of an app, whose own table has the address',
  desk_app_lets: 'under the id of an app, whose own table has the address',
  desk_app_strange: 'which connection read what a connected app gave, and Work has neither',
  desk_app_clients: 'Hetu’s own, for each service',
  desk_site_since: 'websites stay in Personal, and their pages are public',
  desk_site_days: 'how often a website was opened: it stays in Personal',
  desk_site_hours: 'the same',
  desk_web_off: 'one switch for all of Hetu, set in Personal',
  desk_hetu_story: 'when an update of Hetu itself came',
  desk_visitor_notes: 'under the id of a request, whose own table has the address',
  performance_points: 'the server’s',
  performance_builds: 'the server’s',
  performance_told: 'the server’s',
};
const WHOSE = ['email', 'who', 'whose'],
  LEFT = ['sessions', 'blocked'], // who is signed in and who may not be, which the test itself needs
  // What the owner sees of everyone, whoever it's from. A space is never in there, since Work answers none of it: letting people in, sending
  // feedback, and publishing websites, which are public anyway. Before Work gets one of these, its list has to go by the space.
  PEOPLE = ['members', 'events', 'session_log', 'desk_feedback', 'desk_site'];

/** A row with the word in all its text, under this address or space, in every table that keeps things under one. */
function fill(db, whose, left = LEFT) {
  const tables = db
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'")
      .all()
      .map((r) => r.name),
    odd = [];
  let n = 0;
  for (const name of tables) {
    const columns = db.prepare(`PRAGMA table_info(${name})`).all(),
      by = WHOSE.find((c) => columns.some((x) => x.name === c));
    if (left.includes(name)) continue;
    if (!by) {
      if (!Object.hasOwn(NOT_BY_EMAIL, name)) odd.push(name);
      continue;
    }
    const value = ({ name: c, type }) =>
      c === by ? whose : type === 'TEXT' ? `${WORD}-${name}` : type === 'BLOB' ? Buffer.from(WORD) : 1;
    db.prepare(
      `INSERT OR REPLACE INTO ${name} (${columns.map((c) => `"${c.name}"`).join(', ')}) VALUES (${columns.map(() => '?').join(', ')})`,
    ).run(...columns.map(value));
    n++;
  }
  assert.deepEqual(odd, [], 'a new table keeps things under no address. Can Work read it? See NOT_BY_EMAIL');
  assert.ok(n > 100, `${n}`);
}

/** Every address the server's text names under /desk/, and one that fits each kind of id. */
function addresses(ids) {
  const at = new URL('../../src/routes/', import.meta.url),
    text = fs
      .readdirSync(at, { recursive: true })
      .filter((f) => f.endsWith('.js'))
      .map((f) => fs.readFileSync(new URL(f, at), 'utf8'))
      .join('\n'),
    named = [...text.matchAll(/'(\/desk\/[\w./-]*)'/g)].map((m) => m[1]),
    // '/^\/desk\/api\/boards\/…' as far as its first group: what comes after is an id.
    begun = [...text.matchAll(/\/\^((?:\\\/[\w-]+)+)/g)]
      .map((m) => m[1].replaceAll('\\/', '/'))
      .filter((p) => p.startsWith('/desk/'));
  const all = new Set(named);
  for (const p of begun) for (const id of ['', ...ids]) all.add(id ? `${p}/${id}` : p);
  return [...all];
}

test('Work is only there where it’s switched on, and only for the owner', async (t) => {
  for (const how of [{ on: '' }, { dev: FRIEND }]) {
    const { call } = await whole(t, how);
    assert.equal((await call('/desk/api/profile')).status, 404);
    assert.equal((await call('/desk/api/profile', { method: 'PUT', body: { open: 'work' } })).status, 404);
    assert.equal((await stateOf(call)).profile, undefined);
  }
});

test('each session has its own profile open, and Work has boards of its own', async (t) => {
  const { call, browser, db } = await whole(t),
    other = browser();
  await other('/login?rd=/');
  await open(call, 'work');
  const work = await stateOf(call);
  assert.deepEqual([work.profile, work.person, isSpace(work.email)], ['work', FRAN, true]);
  assert.equal((await stateOf(other)).email, FRAN, 'the other browser is still in Personal');
  const r = await call('/desk/api/boards/plans', {
    method: 'PUT',
    body: { name: 'Plans at work', layout, version: 0 },
  });
  assert.equal(r.status, 200, await r.clone().text());
  assert.ok((await stateOf(call)).boards.some((b) => b.name === 'Plans at work'));
  assert.ok(!(await stateOf(other)).boards.some((b) => b.name === 'Plans at work'));
  await open(call, 'personal');
  assert.equal((await stateOf(call)).email, FRAN);
  await open(call, 'work');
  assert.equal((await stateOf(call)).email, work.email, 'the same Work again');
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM profiles').get().n, 1);
  // Signing out ends it with the session, and a new one begins in Personal.
  await call('/logout', { method: 'POST' });
  assert.equal((await call('/desk/api/state')).status, 401);
  await call('/login?rd=/');
  assert.equal((await stateOf(call)).email, FRAN);
});

test('a page that still has the other profile’s boards changes nothing, and is told', async (t) => {
  const { call, browser, db } = await whole(t),
    named = (name) => ({ method: 'PUT', body: { name, layout, version: 0 } }),
    boards = () => db.prepare('SELECT email, name FROM desk_boards').all(),
    /** What a tab does that loaded its boards before. */
    tab =
      (whose) =>
      (p, how = {}) =>
        call(p, { ...how, headers: { 'x-hetu-whose': whose } }),
    { whose: personal } = await stateOf(call);
  assert.ok(personal && !personal.includes('@'));
  assert.equal((await call('/desk/api/boards/diary', named('My diary'))).status, 200);
  await open(call, 'work');
  const { whose: work, email: space } = await stateOf(call);
  assert.deepEqual([personal, work], [markOf(FRAN), markOf(space)]);
  assert.equal((await call('/desk/api/boards/plans', named('Plans at work'))).status, 200);
  for (const [now, old] of [
    ['work', personal],
    ['personal', work],
  ]) {
    await open(call, now);
    const before = boards();
    for (const [p, how] of [
      ['/desk/api/boards/diary', named('Carried over')],
      ['/desk/api/boards/plans', { method: 'DELETE' }],
      ['/desk/api/settings', { method: 'PUT', body: { marks: false } }],
      ['/desk/api/uses/next', { method: 'POST', body: {} }],
      ['/desk/api/changes', {}],
      ['/desk/api/state', {}],
      ['/desk/api/notes', {}],
    ]) {
      const r = await tab(old)(p, how);
      assert.deepEqual([r.status, r.headers.get('x-hetu-whose')], [409, 'another'], `${now} ${p}`);
    }
    // What takes no headers says it in its address.
    assert.equal((await tab('')(`/desk/api/changes?whose=${old}`)).status, 409);
    assert.deepEqual(boards(), before);
  }
  // One that says nothing: it changes nothing in Work.
  const quiet = tab('');
  assert.equal((await quiet('/desk/api/boards/new', named('From before'))).status, 200);
  await open(call, 'work');
  assert.equal((await quiet('/desk/api/boards/other', named('From before'))).status, 409);
  assert.equal((await quiet('/desk/api/changes')).status, 200);
  // Saying a mark opens nothing: the session alone does.
  assert.equal((await stateOf(call)).email, space);
  const other = browser();
  await other('/login?rd=/');
  assert.equal((await other('/desk/api/boards/x', { ...named('x'), headers: { 'x-hetu-whose': work } })).status, 409);
});

test('developer mode is each profile’s own, and opens nothing of an owner’s in Work', async (t) => {
  const { call, db } = await whole(t),
    dev = (on) => call('/desk/api/settings', { method: 'PUT', body: { dev: on } }),
    settings = async () => (await stateOf(call)).settings;
  assert.equal((await dev(true)).status, 200);
  await open(call, 'work');
  assert.equal((await settings()).dev, false, 'Personal’s doesn’t come along');
  const r = await dev(true);
  assert.equal(r.status, 200);
  assert.equal((await r.json()).settings.canDev, false);
  const state = await stateOf(call);
  assert.equal(state.settings.dev, true);
  assert.equal(state.settings.canDev, false);
  assert.deepEqual(state.apps, [], 'no staging copies');
  assert.equal((await call('/desk/api/linked/yolo', { method: 'PUT', body: { on: true } })).status, 404);
  await open(call, 'personal');
  await dev(false);
  assert.ok(db.prepare('SELECT dev FROM desk_settings WHERE email = ?').get(state.email).dev);
  await open(call, 'work');
  assert.equal((await settings()).dev, true, 'nor does turning Personal’s off end Work’s');
});

test('a space is no address, and a request can’t ask for one', async (t) => {
  const { call, auth, db } = await whole(t);
  await open(call, 'work');
  const { email: space } = await stateOf(call);
  assert.ok(!EMAIL.test(space) && !auth.isOwner(space) && !auth.holdsApps(space));
  await open(call, 'personal');
  for (const headers of [{ 'x-space': space }, { 'x-auth-email': space }])
    assert.equal((await (await call(`/desk/api/state?space=${space}&email=${space}`, { headers })).json()).email, FRAN);
  for (const which of [space, 'other', '', null, 1])
    assert.equal((await call('/desk/api/profile', { method: 'PUT', body: { open: which } })).status, 400, `${which}`);
  // Somebody else's session that names it opens nothing.
  const session = db.prepare('SELECT id_hash FROM sessions').get().id_hash;
  db.prepare('INSERT OR REPLACE INTO session_profiles VALUES (?, ?)').run(session, space);
  db.prepare('UPDATE profiles SET person = ?').run(FRIEND);
  assert.equal((await stateOf(call)).email, FRAN);
});

test('from Work, nothing of Personal is there', async (t) => {
  const { call, db, desk } = await whole(t);
  assert.equal(desk.put(FRAN, 'secret', { name: `${WORD} board`, layout, version: 0 }).status, 200);
  await open(call, 'work');
  fill(db, FRAN);
  const { email: space } = await stateOf(call),
    ids = ['secret', `${WORD}-desk_boards`, 'secret/versions', 'secret/versions/1', 'secret/closed', 'a'.repeat(16)],
    answered = [];
  const all = ['/', ...addresses(ids)];
  assert.ok(all.length > 150, `${all.length}`);
  for (const p of all)
    for (const method of ['GET', 'POST', 'PUT', 'DELETE']) {
      if (p === '/' && method !== 'GET') continue;
      if (p === '/desk/api/profile') continue; // it would leave Work
      if (['/desk/api/ai/watch', '/desk/api/ais'].includes(p) && method === 'GET') continue; // held open, and looked at on their own (below, and in work-ai.test.js)
      const r = await call(p, { method, ...(method === 'GET' ? {} : { body: { board: 'secret', cards: [WORD] } }) }),
        text = await r.text();
      assert.ok(!text.includes(WORD), `${method} ${p} tells of Personal: ${text.slice(0, 300)}`);
      assert.ok(r.status < 500, `${method} ${p}: ${r.status} ${text.slice(0, 300)}`);
      assert.doesNotMatch(text, /not yours/i);
      if (p.startsWith('/desk/api/') && !answersInWork(method, p)) assert.equal(r.status, 404, `${method} ${p}`);
      if (r.status === 200) answered.push(p);
    }
  assert.ok(answered.includes('/desk/api/state') && answered.includes('/desk/api/changes'));
  // An id of Personal's gets just what an id of nobody's gets.
  for (const more of ['', '/versions', '/versions/1', '/closed']) {
    const say = async (id) => {
      const r = await call(`/desk/api/boards/${id}${more}`);
      return `${r.status} ${(await r.text()).replaceAll(id, '~')}`;
    };
    assert.equal(await say('secret'), await say('nobodys'), more);
  }
  // Nor can a card of Personal's be copied or moved out of it.
  for (const [p, body] of [
    ['copy', { cards: [`${WORD}-1`], to: 'desk' }],
    ['move', { cards: [`${WORD}-1`], to: 'desk', version: 1, toVersion: 1 }],
  ]) {
    const say = async (board) => {
      const r = await call(`/desk/api/${p}`, { method: 'POST', body: { board, ...body } });
      return `${r.status} ${(await r.text()).replaceAll(board, '~')}`;
    };
    assert.equal(await say('secret'), await say('nobodys'), p);
    assert.match(await say('secret'), /^4/);
  }
  // A board of the same id is a new one, and Personal's stays as it was.
  const put = await call('/desk/api/boards/secret', { method: 'PUT', body: { name: 'Mine', layout, version: 0 } });
  assert.equal(put.status, 200, await put.clone().text());
  assert.equal((await call('/desk/api/boards/secret', { method: 'DELETE' })).status, 200);
  assert.equal(
    db.prepare("SELECT name FROM desk_boards WHERE email = ? AND id = 'secret'").get(FRAN).name,
    `${WORD} board`,
  );
  assert.equal(
    db.prepare('SELECT COUNT(*) AS n FROM desk_boards WHERE email = ? AND id = ?').get(space, 'secret').n,
    0,
  );
});

test('from Personal, and for its AIs, nothing of Work is there', async (t) => {
  const { call, base, db, desk } = await whole(t);
  await open(call, 'work');
  const { email: space } = await stateOf(call);
  assert.equal(desk.put(space, 'secret', { name: `${WORD} board`, layout, version: 0 }).status, 200);
  await open(call, 'personal');
  fill(db, space, [...LEFT, ...PEOPLE]);
  const ids = ['secret', `${WORD}-desk_boards`, 'secret/versions', 'secret/closed'];
  for (const table of PEOPLE)
    assert.equal(db.prepare(`SELECT COUNT(*) AS n FROM ${table} WHERE email = ?`).get(space).n, 0, table);
  for (const p of ['/', '/account', ...addresses(ids)]) {
    if (/watch|^\/desk\/api\/(ais|uses\/next)$/.test(p)) continue; // held open
    for (const method of p.startsWith('/desk/api/') && p !== '/desk/api/profile'
      ? ['GET', 'POST', 'PUT', 'DELETE']
      : ['GET']) {
      const r = await call(
          p,
          method === 'GET' ? {} : { method, body: { board: 'secret', cards: [`${WORD}-1`], id: 'secret' } },
        ),
        // An answer may name the card or the id it was just sent, which tells nothing.
        sent = method !== 'GET' && p.includes(WORD) ? p.split('/').pop() : `${WORD}-1`,
        text = (await r.text()).replaceAll(`${WORD}-1`, '').replaceAll(sent, '');
      assert.ok(!text.includes(WORD) && !text.includes(space), `${method} ${p} tells of Work: ${text.slice(0, 300)}`);
    }
  }
  // Every tool that the graph names, as the graph asks for it.
  const names = new Set(
    fs
      .readdirSync(new URL('../../../src/', import.meta.url), { recursive: true })
      .filter((f) => f.endsWith('.js'))
      .flatMap((f) => [
        ...fs
          .readFileSync(new URL(`../../../src/${f}`, import.meta.url), 'utf8')
          .matchAll(
            /'((?:artifact|board|card|wish|messages?|pending|feedback|access|view|video|computer|app|desk|note)_[a-z_]+)'/g,
          ),
      ])
      .map((m) => m[1]),
  );
  assert.ok(names.size > 30, `${names.size}`);
  const asAgent = async (p, body) =>
    (
      await fetch(base + p, {
        method: body ? 'POST' : 'GET',
        headers: { authorization: `Bearer ${ADMIN}`, 'content-type': 'application/json' },
        body: body && JSON.stringify(body),
      })
    ).text();
  names.delete('board_view'); // it asks the open page and waits ten seconds for it. That page is Personal's
  for (const tool of names)
    for (const args of [{}, { board: 'secret', card: `${WORD}-1`, artifact: 'secret', ticket: 'secret' }]) {
      const text = (await asAgent('/admin/desk', { tool, args })).replaceAll(`${WORD}-1`, '');
      assert.ok(!text.includes(WORD) && !text.includes(space), `${tool} tells of Work: ${text.slice(0, 300)}`);
    }
  for (const p of ['/admin/graph', '/admin/people'])
    assert.ok(!(await asAgent(p)).includes(WORD), `${p} tells of Work`);
});

/** Paste a card's code: its id. */
async function pasted(call, name, code) {
  const r = await call(`/desk/api/made/paste?name=${name}`, { method: 'POST', raw: gzipSync(code) });
  assert.equal(r.status, 200, await r.clone().text());
  return (await r.json()).made.id;
}
/** What an address answers, without the id that was asked for. */
const says = async (call, p, id, how) => {
  const r = await call(p.replace('~', id), how);
  return `${r.status} ${(await r.text()).replaceAll(id, '~')}`;
};
/** Do what asks who it is: signed in once more on the way, as the page does it for someone without a passkey. */
async function sure(call, p, how) {
  const first = await call(p, how);
  assert.equal(first.status, 428, `${p} ${await first.clone().text()}`);
  const { check } = await first.json();
  await call(`/login?rd=/&check=${check.step}&of=${encodeURIComponent(check.of || '')}`);
  return call(p, how);
}

test('Work has cards with code of its own, and neither profile can open the other’s', async (t) => {
  const { call, db } = await whole(t),
    hers = await pasted(call, 'Diary', `<p>${WORD}</p>`);
  await open(call, 'work');
  assert.deepEqual((await stateOf(call)).made, []);
  const others = [
    [`/desk/made/~/1`],
    [`/desk/made/~/0`],
    ...['', '/edit', '/howto', '/versions?n=1'].map((x) => [`/desk/api/made/~${x}`]),
    [`/desk/api/made/~/run`, { method: 'POST', body: { stamp: 'x' } }],
    [`/desk/api/made/~/back`, { method: 'POST', body: { stamp: 'x' } }],
    [`/desk/api/made/~/howto`, { method: 'PUT', body: { text: 'x' } }],
    [`/desk/api/made/~/save`, { method: 'PUT', raw: gzipSync(JSON.stringify({ code: '<p>x</p>', base: 1 })) }],
    [`/desk/api/made/~/edit`, { method: 'PUT', raw: gzipSync(JSON.stringify({ code: '<p>x</p>', base: 1 })) }],
    [`/desk/api/made/~/edit`, { method: 'DELETE' }],
    [`/desk/api/made/~`, { method: 'DELETE' }],
  ];
  const nobodys = [...hers].reverse().join('') + 'z';
  const apart = async (id) => {
    for (const [p, how] of others) {
      const said = await says(call, p, id, how);
      assert.equal(said, await says(call, p, nobodys.slice(0, id.length), how), `${how?.method ?? 'GET'} ${p}`);
      assert.ok(!said.includes(WORD), said);
    }
  };
  await apart(hers);
  const its = await pasted(call, 'Plan', '<p>otter</p>');
  assert.deepEqual(
    (await stateOf(call)).made.map((m) => m.name),
    ['Plan'],
  );
  assert.match(await (await call(`/desk/made/${its}/1`)).text(), /otter/);
  await open(call, 'personal');
  await apart(its);
  assert.deepEqual(
    db
      .prepare("SELECT name, email FROM desk_made WHERE name IN ('Diary', 'Plan') ORDER BY name")
      .all()
      .map((r) => `${r.name} ${isSpace(r.email)}`),
    ['Diary false', 'Plan true'],
  );
  assert.match(await (await call(`/desk/made/${hers}/1`)).text(), new RegExp(WORD));
});

test('keys and allowed sites are each profile’s own, and so is the check before one', async (t) => {
  const { call } = await whole(t),
    key = (name) => ({
      method: 'POST',
      body: { service: 'other', name, host: 'api.example.com', how: 'bearer', key: `${name}-${'k'.repeat(24)}` },
    }),
    names = async () => (await (await call('/desk/api/keys')).json()).keys.map((k) => k.name),
    list = async () => (await (await call('/desk/api/sites')).json()).open.map((s) => s.host ?? s);
  assert.equal((await sure(call, '/desk/api/keys', key('Mine'))).status, 200);
  const mine = (await (await call('/desk/api/keys')).json()).keys[0].id;
  // A check that was passed in Personal, and not used there, does nothing in Work.
  const site = { method: 'POST', body: { host: 'api.example.org' } },
    asked = (await (await call('/desk/api/sites/open', site)).json()).check;
  await call(`/login?rd=/&check=${asked.step}&of=${encodeURIComponent(asked.of)}`);
  await open(call, 'work');
  assert.deepEqual([await names(), await list()], [[], []]);
  assert.equal((await call('/desk/api/sites/open', site)).status, 428);
  assert.equal((await sure(call, '/desk/api/sites/open', site)).status, 200);
  assert.equal((await stateOf(call)).profile, 'work', 'signing in for a check leaves Work open');
  assert.equal((await sure(call, '/desk/api/keys', key('Work'))).status, 200);
  assert.deepEqual([await names(), await list()], [['Work'], ['api.example.org']]);
  // A board copied into Work can come with a setting, so it's changed there too.
  const [{ id: board }] = (await stateOf(call)).boards,
    way = (to) => ({ method: 'PUT', body: { way: to } }),
    at = `/desk/api/sites/boards/${board}`;
  assert.equal((await call(`${at}/way`, way('none'))).status, 200);
  assert.equal((await sure(call, `${at}/way`, way('usual'))).status, 200);
  assert.equal((await call(`${at}/blocked`, { method: 'POST', body: { host: 'x.example.net' } })).status, 200);
  assert.equal((await sure(call, `${at}/blocked/x.example.net`, { method: 'DELETE' })).status, 200);
  for (const [p, how] of [
    ['/desk/api/keys/~/send', { method: 'POST', body: { card: 'x', stamp: 'x', path: '/' } }],
    ['/desk/api/keys/~/cards/x', { method: 'PUT', body: { stamp: 'x' } }],
    ['/desk/api/keys/~/only', { method: 'PUT', body: { on: true } }],
    ['/desk/api/keys/~', { method: 'DELETE' }],
  ])
    assert.equal(await says(call, p, mine, how), await says(call, p, 'key-000000000000', how), p);
  await open(call, 'personal');
  assert.deepEqual([await names(), await list()], [['Mine'], []]);
});

test('notes and their files are asked for as the profile that’s open, and nothing asks for the other’s', async (t) => {
  // A stand-in for the notes' service (../../../pieces), whose own tests keep the two apart. Here it's whose notes the desk asks for.
  const asked = [],
    service = http.createServer((req, res) => {
      asked.push({ whose: req.headers['x-pieces-email'], path: `${req.method} ${req.url}` });
      req.resume();
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ notes: [], now: { bytes: 0 }, old: { bytes: 0 }, files: { bytes: 0 } }));
    });
  await new Promise((r) => service.listen(0, '127.0.0.1', r));
  t.after(() => {
    service.closeAllConnections();
    service.close();
  });
  const { call } = await whole(t, { pieces: `http://127.0.0.1:${service.address().port}` }),
    ID = 'a'.repeat(12),
    all = async () => {
      asked.length = 0;
      for (const [p, method] of [
        ['', 'GET'],
        ['', 'POST'],
        [`/${ID}`, 'GET'],
        [`/${ID}`, 'PUT'],
        ...['history', 'versions/1', 'link'].map((x) => [`/${ID}/${x}`, 'GET']),
        ...['restore', 'bin', 'unbin', 'keep', 'draft'].map((x) => [`/${ID}/${x}`, 'POST']),
        ...['order', 'entries'].map((x) => [`/${ID}/${x}`, 'PUT']),
      ]) {
        const r = await call(`/desk/api/notes${p}`, { method, ...(method === 'GET' ? {} : { body: { title: 'x' } }) });
        assert.equal(r.status, 200, `${method} ${p}`);
      }
      await call(`/desk/files/${'b'.repeat(16)}/a.png`);
      await call('/desk/api/files', { method: 'POST', body: { name: 'a.txt', size: 1 } });
      await call(`/desk/api/files/uploads/${'c'.repeat(32)}`);
      // How much room there is counts both profiles, and asks for sizes alone.
      const things = asked.filter((x) => x.path !== 'GET /desk/sizes');
      assert.ok(things.length >= 16, `${things.length}`);
      return [...new Set(things.map((x) => x.whose))];
    };
  assert.equal((await stateOf(call)).notes, true);
  assert.deepEqual(await all(), [FRAN]);
  await open(call, 'work');
  const { email: space, notes } = await stateOf(call);
  assert.equal(notes, true);
  assert.deepEqual(await all(), [space]);
  assert.deepEqual([...new Set(asked.map((x) => x.whose))].sort(), [FRAN, space].sort());
  // Opening files in programs, and what an agent may do to a note, aren't in Work.
  for (const p of ['/desk/api/opened', '/desk/api/rendered', '/desk/api/words'])
    assert.equal((await call(p)).status, 404, p);
});

/** Claude, as it answers here: writes down which key each question came with. */
function claude(t) {
  const real = globalThis.fetch,
    asked = [];
  globalThis.fetch = async (to, how) => {
    if (!String(to).startsWith('https://api.anthropic.com/')) return real(to, how);
    asked.push({ key: new Headers(how.headers).get('x-api-key'), body: String(how.body) });
    const said = [
      { type: 'message_start', message: { model: 'claude-opus-5-6', usage: { input_tokens: 10, output_tokens: 1 } } },
      { type: 'content_block_delta', delta: { type: 'text_delta', text: 'an otter' } },
      { type: 'message_delta', delta: { stop_reason: 'end_turn' }, usage: { output_tokens: 5 } },
    ];
    return new Response(said.map((e) => `event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`).join(''));
  };
  t.after(() => (globalThis.fetch = real));
  return asked;
}

/** Look at what an open page of this board is told: answers a function that waits for a word in it. */
async function watching(call, board) {
  const r = await call(`/desk/api/ai/watch?board=${board}`),
    reader = r.body.getReader();
  let got = '';
  return async (word) => {
    while (!got.includes(word)) got += new TextDecoder().decode((await reader.read()).value);
    await reader.cancel();
    assert.ok(!got.includes(WORD), got);
  };
}

test('AI cards in Work ask with Work’s own key only, and the day’s runs and “Stop everything” count for both', async (t) => {
  const asked = claude(t),
    ENV = 'sk-ant-of-the-server',
    { call, desk, db, dir } = await whole(t, { more: { ANTHROPIC_API_KEY: ENV, AI_RUNS_PER_DAY: '3' } }),
    ai = (id, more = {}) => ({ id, app: 'ai', x: 0, y: 0, w: 360, h: 360, ...more }),
    put = (space, panes) =>
      assert.equal(desk.put(space, 'ais', { name: 'AIs', layout: { panes, cables: [] }, version: 0 }).status, 200),
    save = (id, ask) => call(`/desk/api/ai/cards/${id}`, { method: 'PUT', body: { ask } }),
    run = (from) => call('/desk/api/ai/run', { method: 'POST', body: { board: 'ais', from } }),
    look = async () => (await call('/desk/api/ai?board=ais')).json(),
    card = async (id) => {
      for (let i = 0; i < 200; i++) {
        const c = (await look()).cards.find((x) => x.card === id);
        if (c && ['idle', 'done', 'failed'].includes(c.state) && (c.answer || c.problem)) return c;
        await new Promise((r) => setTimeout(r, 10));
      }
      assert.fail(`${id} never ended`);
    };
  put(FRAN, [ai('mine')]);
  assert.equal((await save('mine', `about a ${WORD}`)).status, 200);
  assert.equal((await run('mine')).status, 200);
  await card('mine');
  assert.equal(asked.at(-1).key, ENV);
  await open(call, 'work');
  const { email: space, ai: on } = await stateOf(call);
  assert.equal(on, true);
  put(space, [ai('its'), ai('mine')]);
  // What's kept of a card goes by the space, so one of the same id has nothing of the other's.
  assert.ok(!JSON.stringify(await look()).includes(WORD));
  assert.equal((await (await call('/desk/api/ai/cards/mine/history')).json()).runs.length, 0);
  assert.equal((await save('its', 'about an otter')).status, 200);
  await run('its');
  assert.match((await card('its')).problem, /Add an Anthropic API key/);
  assert.equal(asked.length, 1, 'the server’s key isn’t for Work');
  const key = { service: 'anthropic', name: 'Work', key: `sk-ant-${'w'.repeat(40)}` };
  // Saved as Settings does it, without asking Anthropic whether the key is right.
  const keys = makeKeys({ db, secret: keysSecret(dir), send: async () => ({ status: 200, body: '' }) }),
    saved = await keys.add(space, key);
  assert.equal(saved.status, 200, saved.error);
  asked.length = 0;
  const told = await watching(call, 'ais');
  await run('its');
  assert.match((await card('its')).answer, /an otter/);
  assert.deepEqual(
    asked.map((x) => x.key),
    [key.key],
  );
  assert.ok(!asked[0].body.includes(WORD));
  await told('look');
  // What's for an owner stays shut.
  for (const [path, method] of [
    ['more', 'POST'],
    ['cards/its/hook', 'POST'],
    ['cards/its/address', 'PUT'],
    ['cards/its/job', 'POST'],
  ])
    assert.equal((await call(`/desk/api/ai/${path}`, { method, body: { board: 'ais' } })).status, 404, path);
  // Stopped in Personal, it's stopped here too.
  db.prepare('INSERT INTO desk_halts (email, at) VALUES (?, 1)').run(FRAN);
  const held = await run('its');
  assert.equal(held.status, 409);
  assert.match((await held.json()).error, /Open Personal/);
  db.prepare('DELETE FROM desk_halts').run();
  // Three a day, for both together.
  const { left } = await look();
  for (let i = 0; i < left; i++) {
    await run('its');
    await card('its');
  }
  const over = await run('its');
  assert.equal(over.status, 429);
  assert.match((await over.json()).error, /counted with Personal/);
  assert.equal((await look()).moreRuns, null);
  await open(call, 'personal');
  const mine = await look();
  assert.equal(mine.left, 0);
  assert.equal(mine.moreRuns.n, 3, 'and here it can be allowed');
  assert.ok(!JSON.stringify(mine).includes('"its"'));
});

test('both count as one person’s room', () => {
  const db = new DatabaseSync(':memory:');
  db.exec('CREATE TABLE desk_frozen (email TEXT, size INTEGER)');
  db.prepare('INSERT INTO desk_frozen VALUES (?, 60), (?, 30)').run(FRAN, 'space:x');
  const all = [FRAN, 'space:x'],
    a = makeAllowance({ db, most: 100, room: () => 1e12, together: (e) => (all.includes(e) ? all : [e]) });
  assert.deepEqual([a.used(FRAN), a.used('space:x'), a.used(FRIEND)], [90, 90, 0]);
  assert.equal(a.no('space:x', 10), '');
  assert.match(a.no('space:x', 11), /nearly used up/);
});
