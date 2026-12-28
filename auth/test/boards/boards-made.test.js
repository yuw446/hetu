import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { AGENT_BOARDS, makeDesk } from '../../src/boards/desk.js';
import { makeMade } from '../../src/custom/made.js';
import { MAX_BOARDS } from '../../desk/boards/layout.js';
import { GRAPH, bootAuth, claims, connect } from '../helpers.js';

const E = 'fran@example.com',
  DAY = 24 * 3600_000;
const boot = () => {
  const clock = { at: Date.UTC(2026, 11, 23) },
    now = () => clock.at,
    db = new DatabaseSync(':memory:'),
    desk = makeDesk({ db, now }),
    made = makeMade({ db, desk, now });
  desk.list(E);
  return {
    clock,
    desk,
    make: (args) => made.use(E, 'board_make', args, 'claude', '', 'Claude'),
    tool: (n, a) => made.tool(E, n, a),
  };
};

test('an agent makes an empty board after the others, and then fills it', async () => {
  const { clock, desk, make, tool } = boot(),
    r = await make({ name: '  Haiku   contest ', icon: 'star', colour: 'teal', agent: 'Hetu' });
  assert.equal(r.status, 200, r.message);
  const [first, b] = desk.list(E);
  assert.deepEqual(
    [first.id, b.id, b.name, b.layout.panes, b.layout.icon, b.layout.colour],
    ['desk', r.board.id, 'Haiku contest', [], 'star', 'teal'],
  );
  assert.ok(b.position > first.position);
  assert.deepEqual(
    desk.makers(E),
    { [b.id]: { name: 'Claude', at: clock.at, unopened: true } },
    'the name comes from the connection, never from the call',
  );
  desk.opened('someone@example.com', b.id);
  assert.ok(desk.makers(E)[b.id].unopened, 'only its own person opens it');
  assert.deepEqual([desk.unopened(E), desk.unopened('someone@example.com')], [[b.id], []]);
  desk.opened(E, b.id);
  assert.deepEqual(desk.unopened(E), []);
  assert.deepEqual(desk.makers(E), { [b.id]: { name: 'Claude', at: clock.at } }, 'opened, so it’s not new any more');
  assert.equal(desk.history.list(E, b.id).versions.at(-1).by, 'claude');
  assert.equal(tool('board_add_card', { kind: 'slider', board: b.id }).board.id, b.id);
  assert.equal(desk.list(E)[0].layout.panes.length, 0);
});

test('names are needed and can’t be taken twice', async () => {
  const { make } = boot();
  assert.match((await make({})).message, /name is needed/);
  assert.match((await make({ name: ' DESK ' })).message, /already a board called/);
  assert.match((await make({ name: 'a', colour: '#f00' })).message, /one of: red/);
});

test('agents make so many a day, deleted ones counted, and leave places free', async () => {
  const { clock, desk, make } = boot(),
    ids = [];
  for (let i = 0; i < AGENT_BOARDS.perDay; i++) ids.push((await make({ name: `b${i}` })).board.id);
  desk.remove(E, ids[0]);
  assert.match((await make({ name: 'one more' })).message, /boards a day/);
  assert.equal(desk.put(E, 'mine', { name: 'Mine' }).status, 200, 'they aren’t held to it');
  clock.at += DAY + 1;
  assert.equal((await make({ name: 'one more' })).status, 200);
  for (let i = desk.list(E).length; i < MAX_BOARDS - AGENT_BOARDS.left; i++) desk.put(E, `m${i}`, { name: `m${i}` });
  assert.match((await make({ name: 'too many' })).message, /for Fran to make/);
  assert.equal(desk.put(E, 'last', { name: 'Last' }).status, 200);
});

test('a connection’s program is known by the name it gave, and one from before gets it when it refreshes', async (t) => {
  const { call, auth, db } = await bootAuth(t);
  const { reg, tok } = await connect(call, GRAPH),
    { conn, email } = claims(tok.access_token);
  assert.equal(auth.programOf(email, conn), 'Claude');
  assert.equal(auth.programOf('someone@else.com', conn), '');
  db.exec("UPDATE oauth_grants SET program = ''");
  await call('/oauth/token', {
    method: 'POST',
    form: { grant_type: 'refresh_token', refresh_token: tok.refresh_token, client_id: reg.client_id },
  });
  assert.equal(auth.programOf(email, conn), 'Claude');
});

test('with many boards an agent hears all their names, and more of the ones changed last', () => {
  const { clock, desk, tool } = boot();
  for (let i = 1; i < 100; i++) {
    clock.at += 1000;
    desk.put(E, `m${i}`, { name: `m${i}`, position: i });
  }
  const { boards } = tool('board_get', { board: 'm1' }),
    full = boards.filter((b) => b.changed).map((b) => b.id);
  assert.equal(boards.length, 100);
  assert.ok(boards.every((b) => b.id && b.name));
  assert.deepEqual(
    full,
    Array.from({ length: 40 }, (_, i) => `m${i + 60}`),
  );
  const { message } = tool('board_get', { board: 'nope' });
  assert.match(message, /changed last: m99 \(m99\), m98/);
  assert.doesNotMatch(message, /m59 /);
  assert.match(message, /board_get lists them all/);
});

test('a list of the boards is the caller’s to change, and what’s kept of them stays as saved', () => {
  const { desk } = boot(),
    [b] = desk.list(E);
  b.name = 'x';
  b.layout.panes.push({ id: 'p' });
  assert.deepEqual([desk.list(E)[0].name, desk.list(E)[0].layout.panes], ['Desk', []]);
  assert.equal(desk.look(E), desk.look(E));
  assert.throws(() => {
    desk.look(E)[0].layout.panes.push(1);
  }, TypeError);
  assert.equal(desk.look('new@example.com')[0].name, 'Desk', 'someone new has one, whoever asks first');
  // However many look, what’s kept for each stays right.
  for (let i = 0; i < 30; i++) {
    const who = `p${i}@example.com`;
    desk.list(who);
    desk.put(who, 'b', { name: who });
  }
  for (let i = 0; i < 30; i++) assert.ok(desk.list(`p${i}@example.com`).some((x) => x.name === `p${i}@example.com`));
});
