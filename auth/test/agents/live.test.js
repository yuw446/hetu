import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { makeLive } from '../../src/agents/live.js';
import { fromGraph } from '../../src/system/trail-calls.js';
import { NO_TRAIL, Unwritten } from '../../src/system/trail.js';
import { makeTour } from '../../src/boards/tour.js';
import { gist, titleOf, ago } from '../../desk/agents/ais.js';
import { DatabaseSync } from 'node:sqlite';
import { makeAiRules } from '../../src/agents/ai-rules.js';
import { bootAuth, connect, claims, POLICY_ENV } from '../helpers.js';

const me = 'fran@example.com',
  guest = 'friend@example.com',
  TOKEN = 'a'.repeat(40),
  c1 = `c-${'1'.repeat(16)}`,
  c2 = `c-${'2'.repeat(16)}`;
const wait = (ms) => new Promise((go) => setTimeout(go, ms));
const report = (more = {}) => ({
  trace: 'a'.repeat(32),
  id: crypto.randomBytes(8).toString('hex'),
  conn: c1,
  who: me,
  tool: 'search',
  title: 'Search the graph',
  effect: 'looks',
  phase: 'look',
  ended: 'done',
  says: 'Claude-User',
  ...more,
});
function begin(more = {}) {
  const clock = { at: Date.parse('2026-12-23T12:00:00Z') };
  const live = makeLive({
    connections: (e) =>
      e === me
        ? [
            { conn: c1, name: 'Claude', since: 1 },
            { conn: c2, name: 'Claude', since: 2 },
          ]
        : [],
    now: () => clock.at,
    together: 1,
    ...more,
  });
  return { live, clock, hear: (x, trail = NO_TRAIL) => fromGraph(trail, report(x), live) };
}

test('a change shows from its beginning to its end, and a look once it’s over', () => {
  const { live, hear } = begin(),
    id = 'b'.repeat(16);
  hear({
    id,
    phase: 'begin',
    tool: 'board_add_card',
    title: 'Put a card on a board',
    effect: 'changes',
    ended: undefined,
  });
  assert.deepEqual(
    live.state(me).calls.map((c) => [c.title, c.state, c.conn]),
    [['Put a card on a board', 'running', c1]],
  );
  hear({ id, phase: 'end', tool: 'board_add_card', ended: 'failed' });
  hear();
  assert.deepEqual(
    live.state(me).calls.map((c) => [c.title, c.state]),
    [
      ['Search the graph', 'done'],
      ['Put a card on a board', 'failed'],
    ],
  );
  assert.ok(!JSON.stringify(live.state(me)).includes(id), 'the trail’s ids stay on the server');
});

test('what couldn’t be written down, or was sent wrongly, isn’t shown', () => {
  const { live, hear } = begin(),
    full = {
      ...NO_TRAIL,
      act() {
        throw new Unwritten('no room');
      },
    };
  assert.equal(hear({ phase: 'begin', effect: 'changes' }, full).status, 503);
  assert.equal(hear({ conn: 'mine' }).status, 400);
  assert.equal(hear({ phase: 'refused' }).status, 200);
  hear({ who: undefined });
  assert.deepEqual(live.state(me).calls, []);
});

test('each person has only their own, and two connections of one program are told apart', () => {
  const { live, hear } = begin();
  hear();
  hear({ conn: c2 });
  hear({ who: guest, conn: `c-${'3'.repeat(16)}`, says: 'claude-code/2.0' });
  assert.deepEqual(
    live.state(me).connections.map((c) => [c.name, c.hour]),
    [
      ['“Claude”', 1],
      ['“Claude” 2', 1],
    ],
  );
  assert.equal(live.state(me).calls.length, 2);
  assert.deepEqual(
    live.state(guest).connections.map((c) => [c.name, c.ended]),
    [['“Claude Code”', true]],
  );
  assert.deepEqual(live.state('nobody@example.com').calls, []);
});

test('names and titles from outside are plain text of a decent length', () => {
  const { live, hear } = begin({
    connections: () => [{ conn: c1, name: ` Cl\u202eau\nde ${'x'.repeat(90)}`, since: 1 }],
  });
  hear({ title: `\u0007Hi\u2028there ${'y'.repeat(90)}` });
  const {
    connections: [c],
    calls: [k],
  } = live.state(me);
  assert.match(c.name, /^“Cl au de x+”$/);
  assert.ok(c.name.length <= 32);
  assert.match(k.title, /^Hi there y+$/);
  assert.ok(k.title.length <= 60);
  hear({ title: undefined });
  assert.equal(live.state(me).calls[0].title, '');
});

test('the count is of the last hour, a call nobody heard the end of is let go, and little is kept', () => {
  const { live, clock, hear } = begin();
  hear({ phase: 'begin', effect: 'changes' });
  clock.at += 6 * 60_000;
  assert.equal(live.state(me).calls[0].state, 'unknown');
  assert.ok(live.state(me).from);
  for (let i = 0; i < 80; i++) hear();
  assert.equal(live.state(me).connections[0].hour, 81);
  assert.equal(live.state(me).calls.length, 30);
  clock.at += 61 * 60_000;
  assert.equal(live.state(me).connections[0].hour, 0);
  assert.equal(live.state(me).from, undefined);
});

test('a page hears several changes at once, and nothing after it stops', async () => {
  const { live, hear } = begin(),
    told = [],
    stop = live.watch(me, (x) => told.push(x.calls.length));
  hear();
  hear();
  hear();
  await wait(15);
  assert.deepEqual(told, [0, 3]);
  hear();
  stop();
  await wait(15);
  assert.deepEqual(told, [0, 3]);
  for (let i = 0; i < 20; i++) assert.ok(live.watch(me, () => {}));
  assert.equal(
    live.watch(me, () => {}),
    null,
  );
  assert.ok(live.watch(guest, () => {}));
});

test('an error in here stops nothing: the call is let through, the other pages hear, and so does the next change', async (t) => {
  const said = t.mock.method(console, 'error', () => {}),
    bad = { on: false },
    told = [];
  const { live, hear } = begin({
    connections: () => {
      if (bad.on) throw new Error('the database is busy');
      return [{ conn: c1, name: 'Claude', since: 1 }];
    },
  });
  let first = true;
  live.watch(me, () => {
    if (!first) throw new Error('this page broke');
    first = false;
  });
  live.watch(me, (x) => told.push(x.calls.length));
  bad.on = true;
  assert.equal(hear({ phase: 'begin', effect: 'changes' }).status, 200);
  await wait(15);
  assert.deepEqual(told, [0]);
  bad.on = false;
  hear();
  await wait(15);
  assert.deepEqual(told, [0, 2]);
  assert.equal(said.mock.callCount(), 2);
  const broken = Object.fromEntries(
    ['begin', 'look', 'end'].map((k) => [
      k,
      () => {
        throw new Error(k);
      },
    ]),
  );
  for (const phase of ['begin', 'look', 'end'])
    assert.equal(fromGraph(NO_TRAIL, report({ phase }), broken).status, 200);
});

test('an AI that asked to guide the view waits for a yes, until it’s given', async () => {
  const told = [],
    desk = {
      list: () => [{ id: 'desk', name: 'Desk', layout: { panes: [], cables: [] } }],
      locks: { privates: () => [] },
    };
  const tour = makeTour({ desk, told: (e) => told.push(e), limits: { hold: 30, answer: 40 } });
  tour.heard(me);
  assert.deepEqual(tour.waiting(me), []);
  const asked = tour.tool(
    me,
    { board: 'desk', about: 'the new card' },
    { trace: 'a'.repeat(32), id: 'b'.repeat(16), conn: c1 },
  );
  assert.deepEqual(tour.waiting(me), [{ conn: c1 }]);
  assert.deepEqual(told, [me]);
  tour.press(me, { page: 'page00000001', what: 'allow', tour: tour.heard(me).id });
  assert.deepEqual(tour.waiting(me), []);
  assert.ok(told.length > 1);
  await asked;
});

async function* events(body) {
  let left = '';
  for await (const b of body) {
    left += Buffer.from(b).toString();
    let i;
    while ((i = left.indexOf('\n\n')) >= 0) {
      const x = left.slice(0, i);
      left = left.slice(i + 2);
      if (x.startsWith('data: ')) yield JSON.parse(x.slice(6));
    }
  }
}
const signIn = (w) =>
  w.call('/login?check=ai&rd=/').then(async (r) => {
    for (let i = 0; i < 4 && r.status === 302; i++) {
      const u = new URL(r.headers.get('location'), w.base);
      r = await w.call(u.pathname + u.search);
    }
  });
const send = (w, x) =>
  fetch(`${w.base}/admin/trail`, {
    method: 'POST',
    headers: { authorization: `Bearer ${TOKEN}`, 'content-type': 'application/json' },
    body: JSON.stringify(report(x)),
  });
const ENV = { ...POLICY_ENV, OWNER_EMAILS: me };

test('over the web: the program’s name, its calls as they come, and an end when the session ends', async (t) => {
  const w = await bootAuth(t, { adminToken: TOKEN, env: ENV });
  assert.equal((await fetch(`${w.base}/desk/api/ais`)).status, 401);
  const { tok } = await connect(w.call),
    { conn } = claims(tok.access_token);
  assert.equal((await (await w.call('/desk/api/state')).json()).ais, true);
  const r = await w.call('/desk/api/ais'),
    seen = events(r.body);
  assert.match(r.headers.get('content-type'), /event-stream/);
  assert.equal(r.headers.get('x-accel-buffering'), 'no');
  assert.deepEqual(
    (await seen.next()).value.connections.map((c) => [c.name, c.conn, c.hour]),
    [['“Claude”', conn, 0]],
  );
  await send(w, { conn, who: guest });
  await send(w, { conn });
  assert.deepEqual(
    (await seen.next()).value.calls.map((c) => c.title),
    ['Search the graph'],
  );
  // Signed out somewhere else: the page that's still open hears nothing more.
  w.db.exec('DELETE FROM sessions');
  await send(w, { conn, title: 'Something new' });
  await assert.rejects(async () => {
    const x = await seen.next();
    if (x.done) throw new Error('over');
  });
});

test('a guest who may not connect an AI to Hetu has no such line, and the owner’s calls never reach them', async (t) => {
  const w = await bootAuth(t, { adminToken: TOKEN, env: ENV, dev: guest });
  await signIn(w);
  assert.equal((await w.call('/desk/api/ais')).status, 404);
  assert.equal((await (await w.call('/desk/api/state')).json()).ais, undefined);
  // One who may: only their own.
  const both = await bootAuth(t, { adminToken: TOKEN, env: { ...ENV, APP_HETU_EMAILS: `${me},${guest}` }, dev: guest });
  await signIn(both);
  const r = await both.call('/desk/api/ais'),
    seen = events(r.body);
  await seen.next();
  await send(both, {});
  await wait(20);
  await send(both, { who: guest, conn: c2, title: 'Theirs' });
  const { value } = await seen.next();
  assert.deepEqual(
    value.calls.map((c) => c.title),
    ['Theirs'],
  );
  assert.equal(value.connections.length, 1);
  await seen.return();
});

test('a connection from before names were kept gets its name at the next refresh', async (t) => {
  const w = await bootAuth(t, { env: ENV }),
    { reg, tok } = await connect(w.call);
  w.db.exec("UPDATE oauth_grants SET program = ''");
  assert.equal(w.auth.connections(me)[0].name, '');
  assert.equal(
    (
      await w.call('/oauth/token', {
        method: 'POST',
        form: { grant_type: 'refresh_token', refresh_token: tok.refresh_token, client_id: reg.client_id },
      })
    ).status,
    200,
  );
  assert.equal(w.auth.connections(me)[0].name, 'Claude');
  assert.deepEqual(w.auth.connections(guest), []);
});

test('the top bar says what stands out: a wait first, then who’s at work, then nothing', () => {
  const connections = [
      { conn: c1, name: 'Claude' },
      { conn: c2, name: 'Claude Code' },
    ],
    call = (n, conn, state = 'running') => ({ n, conn, title: 'Search', state }),
    over = (c) => c.state !== 'running';
  assert.deepEqual(gist({ connections, calls: [call(1, c1, 'done')] }, over), { is: '', who: '', what: '' });
  assert.deepEqual(gist({ connections, calls: [call(2, c1), call(1, c1)] }, over), {
    is: 'on',
    who: 'Claude',
    what: 'Search',
  });
  assert.deepEqual(gist({ connections, calls: [call(2, c1), call(1, c2)] }, over), {
    is: 'on',
    who: '2 AIs',
    what: 'working',
  });
  assert.deepEqual(
    gist({ connections: [connections[0], { ...connections[1], waiting: true }], calls: [call(2, c1)] }, over),
    { is: 'ask', who: 'Claude Code', what: 'waits for you' },
  );
  assert.equal(titleOf({ title: '' }), 'An unknown tool');
  assert.equal(ago(0, 59_000), 'just now');
  assert.equal(ago(0, 125_000), '2 min');
});

test('a rule stays through a restart, and doing more has to be written down first while doing less never waits for that', () => {
  const db = new DatabaseSync(':memory:'),
    stopped = [],
    full = {
      ...NO_TRAIL,
      act() {
        throw new Unwritten();
      },
    };
  const make = (trail) => makeAiRules({ db, trail, onPause: (...x) => stopped.push(x), may: (e) => e === me }),
    rules = make(full);
  assert.equal(rules.set(me, c1, { paused: true, perHour: 5 }).status, 200);
  assert.deepEqual(stopped, [[me, c1]]);
  assert.equal(rules.set(me, c1, { paused: false }).status, 503);
  assert.equal(rules.paused(me, c1), true);
  assert.equal(rules.set(me, c1, { perHour: 9 }).status, 503);
  assert.equal(rules.set(me, c1, { perHour: 0 }).status, 503);
  assert.equal(rules.set(me, c1, { perHour: 3 }).status, 200);
  const later = make(NO_TRAIL);
  assert.equal(later.enter(me.toUpperCase(), c1).ok, false);
  assert.equal(later.all(me)[c1].perHour, 3);
  assert.equal(later.paused(me, c2), false);
  assert.equal(later.set(guest, c1, { paused: false }).status, 404);
  assert.equal(later.set(me, 'x', {}).status, 404);
  assert.equal(later.set(me, c1, { paused: 'no' }).status, 400);
  for (const perHour of [-1, 1.5, 'x', 1e9]) assert.equal(later.set(me, c1, { perHour }).status, 400);
});

test('an hour later there’s room again, and refused calls neither count nor fill the list', () => {
  const clock = { at: 1e12 },
    rules = makeAiRules({ db: new DatabaseSync(':memory:'), now: () => clock.at });
  rules.set(me, c1, { perHour: 2 });
  const go = () => {
    const r = rules.enter(me, c1);
    r.count?.();
    return r.ok;
  };
  assert.deepEqual([go(), go(), go()], [true, true, false]);
  assert.equal(rules.all(me)[c1].next, 1e12 + 3600_000);
  clock.at += 3600_000;
  assert.deepEqual([go(), go(), go()], [true, true, false]);
  const { live } = begin({ rules: () => ({ [c1]: { paused: 5, label: 'Mine' } }) }),
    says = (title) =>
      fromGraph(NO_TRAIL, report({ phase: 'ask', title }), live, {
        enter: () => ({ ok: false, why: 'paused', message: 'no' }),
      });
  assert.equal(says('One').status, 403);
  says('Two');
  const x = live.state(me);
  assert.deepEqual(
    x.calls.map((c) => [c.title, c.state]),
    [['Two', 'refused']],
  );
  assert.deepEqual([x.connections[0].hour, x.connections[0].name, x.connections[0].paused], [0, 'Mine', 5]);
});

test('over the web, only its owner changes a rule, and only from the desk', async (t) => {
  const w = await bootAuth(t, { adminToken: TOKEN, env: ENV }),
    { tok } = await connect(w.call),
    { conn } = claims(tok.access_token);
  const put = (c, body, origin = w.base) => w.call(`/desk/api/ais/${c}`, { method: 'PUT', body, headers: { origin } });
  const x = await (await put(conn, { paused: true, label: 'My \u202eClaude' })).json();
  assert.ok(x.connections[0].paused);
  assert.equal(x.connections[0].name, 'My Claude');
  assert.equal((await put(conn, { paused: false }, 'https://evil.example')).status, 403);
  assert.equal((await put(c2, { paused: true })).status, 404);
  const r = await send(w, { conn, phase: 'ask' });
  assert.equal(r.status, 403);
  assert.match((await r.json()).error, /paused/);
  assert.equal((await send(w, { conn: c2, phase: 'ask' })).status, 200);
});
