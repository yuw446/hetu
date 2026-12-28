// What an agent hears at a daily limit, and Fran's yes or no to a few more (src/agents/more.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { MORE, makeMore } from '../../src/agents/more.js';
import { AGENT_BOARDS } from '../../src/boards/desk.js';
import { MAX_BOARDS } from '../../desk/boards/layout.js';
import { GRAPH, POLICY_ENV, bootAuth } from '../helpers.js';

const FRAN = 'fran@example.com',
  HOUR = 3600_000,
  ADMIN = 'a'.repeat(40),
  NO = { status: 400, message: 'used up', full: 'boards' };
const C = (n) => `c-${String(n).repeat(16)}`;

function world() {
  const w = { t: 1_800_000_000_000, log: [], n: 10, gone: new Set(), paused: new Set() };
  const trail = {
    act: (e) => {
      if (w.broken) throw Object.assign(new Error('full'), { unwritten: true });
      w.log.push(e);
    },
    tell: (e) => w.log.push(e),
  };
  w.more = makeMore({
    db: new DatabaseSync(':memory:'),
    trail,
    now: () => w.t,
    there: (_, c) => !w.gone.has(c),
    paused: (_, c) => w.paused.has(c),
    used: (e, k) => ({ n: w.n, most: 10, full: w.n >= 10 + w.more.extra(e, k) }),
  });
  w.ask = (name = 'Phone', conn = C(1), r = NO) => w.more.refused(FRAN, r, { name }, conn);
  w.press = (yes, id = w.more.list(FRAN)[0]?.id) => w.more.answer(FRAN, { id, yes });
  return w;
}

test('many calls make one question, which doesn’t change', () => {
  const w = world(),
    r = w.ask();
  assert.deepEqual([r.status, r.waiting, r.full], [200, true, undefined]);
  assert.match(r.message, /Nothing was made yet/);
  const was = w.more.list(FRAN);
  assert.deepEqual([was.length, was[0].conn, was[0].its, was[0].n], [1, C(1), 'Phone', 10]);
  for (let i = 0; i < 20; i++) assert.equal(w.ask(`b${i}`, C(i % 3)).waiting, true);
  assert.deepEqual(w.more.list(FRAN), was);
  assert.equal(w.log.length, 1);
  assert.equal(w.ask('x', C(1), { ...NO, full: 'tickets' }).waiting, true);
  assert.equal(w.more.list(FRAN).length, 2, 'the other limit has its own');
  assert.deepEqual(w.more.list('ana@example.com'), []);
  assert.equal(w.more.answer('ana@example.com', { id: was[0].id, yes: true }).status, 404);
});

test('other answers stay as they are, and without a connection there’s nobody to show', () => {
  const w = world(),
    ok = { status: 200, board: {} };
  assert.equal(w.ask('x', C(1), ok), ok);
  assert.deepEqual(w.ask('x', ''), { status: 400, message: 'used up' });
  assert.deepEqual(w.ask('x', C(1), { ...NO, full: 'constructor' }), { status: 400, message: 'used up' });
  assert.deepEqual(w.more.list(FRAN), []);
  for (const c of ['token', 'old', 'legacy', 'c-1'])
    assert.deepEqual(w.ask('x', c), { status: 400, message: 'used up' }, `${c} has no row of its own to ask in`);
  assert.deepEqual(w.more.list(FRAN), []);
  assert.equal(w.ask('a\u202eb\nc”. Press “Allow').waiting, true);
  assert.equal(w.more.list(FRAN)[0].its, 'a b c . Press Allow', 'and it can’t end the quotation');
});

test('yes allows a few more for a day, once for each question, and adds up', () => {
  const w = world();
  w.ask();
  const [{ id }] = w.more.list(FRAN);
  for (const yes of [undefined, 'true', 1]) {
    const x = world();
    x.ask();
    x.press(yes);
    assert.equal(x.more.extra(FRAN, 'boards'), 0, 'only true is a yes');
  }
  w.broken = true;
  assert.equal(w.press(true).status, 503);
  assert.equal(w.more.extra(FRAN, 'boards'), 0, 'nor one that can’t be written down');
  w.broken = false;
  assert.equal(w.press(true).status, 200);
  assert.equal(w.press(true, id).status, 404);
  assert.deepEqual(
    [w.more.extra(FRAN, 'boards'), w.more.extra(FRAN, 'tickets'), w.log.at(-1).do],
    [MORE, 0, 'more-allowed'],
  );
  w.t += HOUR;
  w.n = 15;
  w.ask();
  w.press(true);
  assert.equal(w.more.extra(FRAN, 'boards'), 2 * MORE);
  w.t += 23 * HOUR;
  assert.equal(w.more.extra(FRAN, 'boards'), MORE);
  w.t += HOUR;
  assert.equal(w.more.extra(FRAN, 'boards'), 0);
});

test('no lasts an hour, whoever asks', () => {
  const w = world();
  w.ask();
  assert.equal(w.press(false).status, 200);
  assert.equal(w.log.at(-1).do, 'no-more');
  for (const c of [C(1), C(2)]) {
    const r = w.ask('x', c);
    assert.equal(r.status, 400);
    assert.match(r.message, /no to more for now/);
  }
  assert.deepEqual(w.more.list(FRAN), []);
  w.t += HOUR;
  assert.equal(w.ask().waiting, true);
});

test('a question goes after a day, once there’s room, and with its AI', () => {
  const w = world(),
    n = () => w.more.list(FRAN).length;
  w.ask();
  w.n = 9;
  assert.equal(n(), 0);
  w.n = 10;
  assert.equal(n(), 1);
  w.t += 24 * HOUR;
  assert.equal(n(), 0);
  w.ask();
  assert.equal(n(), 1);
  w.gone.add(C(1));
  assert.equal(n(), 0);
  assert.equal(w.ask('x', C(2)).waiting, true);
  assert.equal(w.more.list(FRAN)[0].conn, C(2), 'another AI may ask then');
  w.paused.add(C(2));
  assert.equal(n(), 0);
  w.more.stopFor(FRAN, C(2));
  w.paused.clear();
  assert.equal(n(), 0, 'and it doesn’t come back');
});

test('through the server: board_make waits, the desk shows it, a yes lets it be made, and the desk’s places stay', async (t) => {
  const answered = [], // what the notifications hear, so that the next question may ring at once
    pings = { seen() {}, answered: (email) => answered.push(email) },
    w = await bootAuth(t, { env: { ...POLICY_ENV, OWNER_EMAILS: FRAN }, adminToken: ADMIN, pings });
  await w.call('/login?rd=/');
  w.auth._testGrant(FRAN, 'hetu', GRAPH);
  const from = { trace: 'a'.repeat(32), id: 'b'.repeat(16), conn: w.auth.connections(FRAN)[0].conn };
  const tool = async (name, args) => {
    const r = await fetch(`${w.base}/admin/desk`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${ADMIN}` },
      body: JSON.stringify({ tool: name, args, from }),
    });
    return { status: r.status, ...(await r.json()) };
  };
  const press = (body, origin = w.base) => w.call('/desk/api/ais/more', { method: 'POST', body, headers: { origin } }),
    more = () => w.live.state(FRAN).more,
    make = (n) => tool('board_make', { name: `b${n}` });
  for (let i = 0; i < AGENT_BOARDS.perDay; i++) assert.ok((await make(i)).board, `${i}`);
  const r = await make('Phone');
  assert.deepEqual([r.status, r.waiting, r.board, r.full], [200, true, undefined, undefined]);
  assert.equal(more()[0].its, 'bPhone');
  assert.ok(w.live.state(FRAN).connections[0].waiting);
  assert.equal(w.desk.list(FRAN).length, 1 + AGENT_BOARDS.perDay, 'nothing was made');
  assert.equal((await press({ id: more()[0].id, yes: true }, 'https://erb.home.test')).status, 403);
  assert.equal(more().length, 1);
  assert.notEqual((await press({ id: 'gone', yes: true })).status, 200);
  assert.deepEqual(answered, []);
  assert.equal((await press({ id: more()[0].id, yes: true })).status, 200);
  assert.deepEqual(answered, [FRAN]);
  assert.deepEqual(more(), []);
  assert.equal(w.desk.list(FRAN).length, 1 + AGENT_BOARDS.perDay, 'the yes makes none itself');
  for (let i = 0; i < MORE; i++) assert.ok((await make(`m${i}`)).board);
  assert.equal((await make('again')).waiting, true);
  await press({ id: more()[0].id });
  assert.match((await make('again')).message, /no to more/);
  for (let i = w.desk.list(FRAN).length; i < MAX_BOARDS - AGENT_BOARDS.left; i++)
    w.desk.put(FRAN, `x${i}`, { name: `x${i}` });
  const full = await make('last');
  assert.equal(full.status, 400);
  assert.match(full.message, /for Fran to make/);
  assert.deepEqual(more(), []);
  for (let i = 0; i < 10; i++) assert.ok((await tool('feedback_send', { kind: 'idea', text: `t${i}` })).ticket);
  assert.equal((await tool('feedback_send', { kind: 'idea', text: 'more' })).waiting, true);
  assert.equal(more()[0].kind, 'tickets');
  await press({ id: more()[0].id, yes: true });
  assert.ok((await tool('feedback_send', { kind: 'idea', text: 'more' })).ticket);
});
