// The gate for the AIs on Hetu's MCP (src/agents/board-gate.js): what they change on boards is suggested, and applied or cancelled on the desk.
import test from 'node:test';
import assert from 'node:assert/strict';
import { migrate } from '../../desk/boards/layout.js';
import { GRAPH, POLICY_ENV, bootAuth } from '../helpers.js';
import { world as apps } from './apps-world.js';

const FRAN = 'fran@example.com',
  ADMIN = 'a'.repeat(40);

/** A board with three buttons and cards that take what they send, and an AI that is connected. */
async function world(t, { on = true, ...more } = {}) {
  const w = await bootAuth(t, {
    env: { ...POLICY_ENV, OWNER_EMAILS: FRAN },
    adminToken: ADMIN,
    records: true,
    ...more,
  });
  await w.call('/login?rd=/');
  w.auth._testGrant(FRAN, 'hetu', GRAPH);
  w.conn = w.auth.connections(FRAN)[0].conn;
  w.tool = async (tool, args = {}, conn = w.conn) => {
    const r = await fetch(`${w.base}/admin/desk`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${ADMIN}` },
      body: JSON.stringify({ tool, args, from: { trace: 'a'.repeat(32), id: 'b'.repeat(16), conn } }),
    });
    return { status: r.status, ...(await r.json()) };
  };
  w.send = async (method, body, origin = w.base) => {
    const r = await w.call('/desk/api/ais/boards', { method, body, headers: { origin } });
    return { status: r.status, ...(await r.json()) };
  };
  w.press = (body) => w.send('POST', body);
  /** A setting that wants a fresh check, with it. */
  w.sure = async (body) => {
    await w.call(`/login?check=gate&of=${body.conn ?? 'all'}&rd=/`);
    return w.send('PUT', body);
  };
  w.gate = () => w.live.state(FRAN).gate;
  const pane = (id, app, i, more = {}) => ({ id, app, x: i * 700, y: 0, w: 480, h: 360, ...more });
  const r = w.desk.put(FRAN, 'room', {
    name: 'Room',
    position: 3,
    layout: migrate({
      panes: [pane('b1', 'button', 0), pane('t1', 'timer', 1), pane('l1', 'loop', 2)],
      deck: ['b1', 't1', 'l1'],
      cables: [],
    }),
  });
  assert.equal(r.status, 200, r.error);
  w.layout = () => w.desk.list(FRAN).find((b) => b.id === 'room').layout;
  w.cards = () => w.layout().panes.length;
  w.add = (more = {}, conn) => w.tool('board_add_card', { board: 'Room', kind: 'slider', ...more }, conn);
  if (on) assert.equal((await w.send('PUT', { on: true })).status, 200);
  return w;
}

test('while it’s off, an AI changes boards as ever', async (t) => {
  const w = await world(t, { on: false });
  const r = await w.add();
  assert.equal(r.status, 200, r.message);
  assert.equal(r.suggested, undefined);
  assert.equal(w.cards(), 4);
  assert.deepEqual(w.gate(), { on: false, auto: [], wide: [], offers: [], done: [] });
});

test('changes gather in one suggestion, and Apply does them all', async (t) => {
  const w = await world(t);
  const one = await w.add();
  assert.equal(one.status, 200, one.message);
  assert.equal(one.suggested, true);
  assert.equal(one.card, 'step1');
  assert.equal(w.cards(), 3, 'nothing changed');
  const two = await w.tool('board_card_look', { board: 'room', card: one.card, colour: 'red' });
  assert.equal(two.steps_waiting, 2, two.message);
  const [x, ...others] = w.gate().offers;
  assert.equal(others.length, 0);
  assert.equal(x.conn, w.conn);
  assert.equal(x.name, 'Room');
  assert.equal(x.n, 2);
  assert.deepEqual(
    x.lines.map((l) => [l.step, l.do]),
    [
      [1, 'add'],
      [2, 'look'],
    ],
  );
  assert.equal(w.live.state(FRAN).connections[0].waiting, true, 'it waits for a yes');
  const read = await w.tool('board_get', { board: 'room' });
  assert.equal(read.you_suggested.it_would.length, 2);
  assert.equal(read.your_suggestions, undefined);

  assert.equal((await w.press({ do: 'apply', id: x.id, stamp: x.stamp, n: 2 })).status, 200);
  assert.equal(w.cards(), 4);
  const made = w.layout().panes.find((p) => !['b1', 't1', 'l1'].includes(p.id));
  assert.equal(made.colour, 'red');
  assert.equal((await w.press({ do: 'apply', id: x.id, stamp: x.stamp, n: 2 })).status, 409, 'once');
  const after = await w.tool('board_get', { board: 'room' });
  assert.deepEqual(after.your_suggestions, [{ board: 'room', now: 'Fran applied it.', cards: { step1: made.id } }]);
  assert.equal((await w.tool('board_get', { board: 'room' })).your_suggestions, undefined, 'told once');

  // The names it gave still lead to the cards.
  const more = await w.tool('board_card_look', { board: 'room', card: 'step1', colour: 'blue' });
  assert.equal(more.status, 200, more.message);
  const [y] = w.gate().offers;
  assert.equal(y.lines[0].step, 3);
  assert.equal(y.lines[0].card, made.id);
  await w.press({ do: 'cancel', id: y.id });

  // Undo takes the whole of it back.
  const [d] = w.gate().done;
  assert.equal(d.undo, true);
  assert.equal((await w.press({ do: 'undo', id: d.id })).status, 200);
  assert.equal(w.cards(), 3);
  assert.equal((await w.press({ do: 'undo', id: d.id })).status, 409);
});

test('Apply is for the steps that were on the screen: a later one waits on', async (t) => {
  const w = await world(t);
  await w.add();
  const [x] = w.gate().offers;
  await w.tool('board_card_look', { board: 'room', card: 'step1', colour: 'red' });
  assert.equal((await w.press({ do: 'apply', id: x.id, stamp: x.stamp, n: 2 })).status, 409, 'the stamp was for one');
  assert.equal(w.cards(), 3);
  assert.equal((await w.press({ do: 'apply', id: x.id, stamp: x.stamp, n: 1 })).status, 200);
  assert.equal(w.cards(), 4);
  const [y] = w.gate().offers;
  assert.equal(y.n, 1);
  assert.notEqual(y.id, x.id);
  assert.equal(y.lines[0].step, 2);
  assert.equal((await w.press({ do: 'apply', id: y.id, stamp: y.stamp, n: 1 })).status, 200);
  assert.ok(w.layout().panes.some((p) => p.colour === 'red'));
});

test('too slow to try out just now isn’t the same as can’t be done: what waits is kept', async (t) => {
  let ms = 60_000;
  const w = await world(t, { trySlow: () => ms });
  await w.add();
  const [x] = w.gate().offers;
  ms = -1;
  const no = await w.add();
  assert.equal(no.status, 400);
  assert.match(no.message, /still waits/);
  const late = await w.press({ do: 'apply', id: x.id, stamp: x.stamp, n: 1 });
  assert.equal(late.status, 503);
  assert.match(late.error, /too busy/);
  assert.equal(w.cards(), 3);
  // The board changes, so it has to be tried again, and can't be.
  w.desk.put(FRAN, 'room', { ...w.desk.list(FRAN).find((b) => b.id === 'room'), name: 'Room 2' });
  const [y] = w.gate().offers;
  assert.deepEqual([y.id, y.slow, y.stamp, y.n], [x.id, true, undefined, 1]);
  assert.equal((await w.add({ board: 'room' })).status, 503);
  assert.equal(w.gate().offers.length, 1, 'kept');
  ms = 60_000;
  assert.equal((await w.press({ do: 'apply', id: x.id, stamp: x.stamp, n: 1 })).status, 200, 'and it goes on');
  assert.equal(w.cards(), 4);
});

test('a call that doesn’t say whose it is changes nothing', async (t) => {
  const w = await world(t),
    r = await w.add({}, null);
  assert.equal(r.status, 409);
  assert.match(r.message, /connect you to Hetu again/);
  assert.equal(w.cards(), 3);
  assert.deepEqual(w.gate().offers, []);
});

test('Cancel changes nothing, and the AI hears of it', async (t) => {
  const w = await world(t);
  await w.add();
  const [x] = w.gate().offers;
  assert.equal((await w.press({ do: 'cancel', id: x.id })).status, 200);
  assert.equal(w.cards(), 3);
  assert.deepEqual(w.gate().offers, []);
  const r = await w.tool('board_get', { board: 'room' });
  assert.match(r.your_suggestions[0].now, /cancelled/);
});

test('a step that the MCP refuses is refused here too, and isn’t kept', async (t) => {
  const w = await world(t);
  const no = await w.tool('board_remove_card', { board: 'room', card: 'nobody' });
  assert.equal(no.status, 400);
  assert.deepEqual(w.gate().offers, []);
  await w.add();
  assert.equal((await w.tool('board_card_look', { board: 'room', card: 'step9', colour: 'red' })).status, 400);
  assert.equal(w.gate().offers[0].n, 1);
  assert.equal((await w.tool('board_add_card', { board: 'nowhere', kind: 'slider' })).status, 400);
});

test('when the board changed so that it can’t be done, nothing is', async (t) => {
  const w = await world(t);
  await w.tool('board_card_look', { board: 'room', card: 'b1', colour: 'red' });
  const [x] = w.gate().offers;
  const had = w.desk.list(FRAN).find((b) => b.id === 'room');
  w.desk.put(FRAN, 'room', {
    ...{ name: 'Room', position: 3, version: had.version },
    layout: { ...had.layout, panes: had.layout.panes.filter((p) => p.id !== 'b1'), deck: ['t1', 'l1'] },
  });
  assert.equal((await w.press({ do: 'apply', id: x.id, stamp: x.stamp, n: 1 })).status, 409);
  assert.equal(w.gate().offers[0].stamp, undefined, 'it can only be cancelled');
  const r = await w.add();
  assert.equal(r.status, 409, 'the AI hears that it’s gone');
  assert.deepEqual(w.gate().offers, []);
  assert.equal((await w.add()).status, 200);
});

test('Auto allow is for one connection, changes nothing that waits, and ends with a pause', async (t) => {
  const w = await world(t);
  w.auth._testGrant(FRAN, 'other', GRAPH);
  const other = w.auth.connections(FRAN).find((c) => c.conn !== w.conn)?.conn;
  await w.add();
  assert.equal((await w.send('PUT', { conn: w.conn, auto: true })).status, 428, 'a check that it’s them, each time');
  assert.equal((await w.sure({ conn: w.conn, auto: true })).status, 200);
  assert.deepEqual(w.gate().auto, [w.conn]);
  assert.equal(w.gate().offers.length, 1, 'what waited still does');
  assert.equal(w.cards(), 3);
  assert.equal((await w.add()).suggested, undefined);
  assert.equal(w.cards(), 4);
  if (other) assert.equal((await w.add({}, other)).suggested, true);
  assert.equal((await w.sure({ conn: 'c-0000000000000000', auto: true })).status, 409);

  await w.call(`/desk/api/ais/${w.conn}`, { method: 'PUT', body: { paused: true }, headers: { origin: w.base } });
  assert.deepEqual(w.gate().auto, []);
  assert.ok(!w.gate().offers.some((x) => x.conn === w.conn), 'what it suggested is gone');
  await w.call(`/desk/api/ais/${w.conn}`, { method: 'PUT', body: { paused: false }, headers: { origin: w.base } });
  assert.deepEqual(w.gate().auto, [], 'and it asks again after');
});

test('only the desk’s own page can answer or set it', async (t) => {
  const w = await world(t);
  await w.add();
  const [x] = w.gate().offers;
  assert.equal(
    (await w.send('POST', { do: 'apply', id: x.id, stamp: x.stamp, n: 1 }, 'https://evil.example')).status,
    403,
  );
  assert.equal((await w.send('PUT', { on: false }, 'https://evil.example')).status, 403);
  assert.equal(w.cards(), 3);
  assert.equal(w.gate().on, true);
});

test('a new custom card is made off the board, and putting it there is suggested', async (t) => {
  const w = await world(t);
  const r = await w.tool('artifact_make', {
    about: 'A card to test with',
    board: 'room',
    name: 'Chart',
    code: '<p>x</p>',
  });
  assert.equal(r.status, 200, r.message);
  assert.ok(r.artifact);
  assert.equal(r.suggested, true);
  assert.equal(w.cards(), 3);
  const [x] = w.gate().offers;
  assert.equal((await w.press({ do: 'apply', id: x.id, stamp: x.stamp, n: 1 })).status, 200);
  assert.ok(w.layout().panes.some((p) => p.made === r.artifact));
  const got = await w.tool('artifact_get', { artifact: r.artifact });
  const up = await w.tool('artifact_update', { artifact: r.artifact, code: '<p>y</p>', from_version: got.version });
  assert.equal(up.suggested, true, up.message);
  assert.equal(w.made.get(FRAN, r.artifact).code, '<p>x</p>', 'new code for a card on a board waits');
});

test('one more than it may hold is refused in words', async (t) => {
  const w = await world(t);
  for (let i = 0; i < 20; i++) {
    const r = await w.tool('board_card_look', { board: 'room', card: 'b1', colour: i % 2 ? 'red' : 'blue' });
    assert.equal(r.status, 200, `${i}: ${r.message}`);
  }
  const r = await w.tool('board_card_look', { board: 'room', card: 'b1', colour: 'green' });
  assert.equal(r.status, 400);
  assert.match(r.message, /as much as one suggestion holds/);
});

/** Every table but those that are meant to change by a suggestion. */
const everything = (db) =>
  Object.fromEntries(
    db
      .prepare(
        "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name != 'desk_board_gated'",
      )
      .all()
      .map(({ name }) => [name, JSON.stringify(db.prepare(`SELECT * FROM "${name}"`).all())]),
  );

test('a suggestion leaves nothing behind but itself', async (t) => {
  const w = await world(t),
    was = everything(w.db);
  await w.add();
  await w.tool('board_remove_card', { board: 'room', card: 'b1' });
  w.gate();
  const is = everything(w.db);
  for (const name of Object.keys(was)) assert.equal(is[name], was[name], name);
});

test('for a day after it read from a connected app, it asks with Auto allow on too', async (t) => {
  const w = await world(t, { apps: {} });
  await w.sure({ conn: w.conn, auto: true });
  assert.equal((await w.add()).suggested, undefined);
  w.db
    .prepare('INSERT INTO desk_app_reads (email, conn, at, until) VALUES (?, ?, ?, ?)')
    .run(FRAN, w.conn, Date.now(), Date.now() + 3600_000);
  assert.equal((await w.add()).suggested, true);
});

test('a real read from a connected app holds Auto allow back, for that AI alone', async (t) => {
  const w = await apps(t),
    tool = await w.ready(),
    add = (conn) => w.tool('board_add_card', { board: w.desk.list(FRAN)[0].id, kind: 'slider' }, conn);
  w.boardGate.set(FRAN, { on: true });
  for (const conn of [w.one, w.two]) w.boardGate.set(FRAN, { conn, auto: true });
  assert.equal((await add(w.one)).suggested, undefined);
  const { use } = await w.tool('app_use', { tool, inputs: { query: 'rice' } });
  assert.equal((await w.answer(true)).status, 200);
  assert.equal((await w.tool('app_use', { use })).state, 'done');
  assert.equal((await add(w.one)).suggested, true, 'it read a stranger’s words');
  assert.equal((await add(w.two)).suggested, undefined);
  w.clock.by = 25 * 3600_000;
  assert.equal((await add(w.one)).suggested, undefined, 'a day later it’s let through again');
});

test('what leads to a Live card needs its own yes, which a trial leaves alone, and Apply never stands for it', async (t) => {
  const w = await world(t),
    cord = { from: 'b1', out: 'trigger', to: 'l1', in: 'run' },
    plug = () => w.tool('board_cords', { board: 'room', plug: [cord] });
  const first = await plug();
  assert.equal(first.suggested, true, first.message);
  const [x] = w.gate().offers;
  w.desk.locks.setLive(FRAN, ['l1'], true);
  assert.notEqual((await w.press({ do: 'apply', id: x.id, stamp: x.stamp, n: 1 })).status, 200);
  assert.equal(w.layout().cables.length, 0);

  assert.equal((await plug()).status, 409, 'the AI hears that it’s gone');
  const no = await plug();
  assert.equal(no.status, 400);
  assert.match(no.message, /which is Live/);
  const id = /access_ask with refusal "([\w-]{12})"/.exec(no.message)?.[1],
    q = await w.tool('access_ask', { refusal: id, why: 'To start it' });
  assert.equal(q.waiting, true, q.message);
  assert.equal(w.asks.answer(FRAN, { id: q.asked, yes: true }, true).status, 200);
  const yes = await plug();
  assert.equal(yes.status, 200, yes.message);
  assert.equal(yes.suggested, undefined, 'it isn’t asked for twice');
  assert.equal(w.layout().cables.length, 1);
});

test('what was allowed once by itself isn’t asked for again', async (t) => {
  const w = await world(t);
  // An empty Event card watching the whole desk is refused, and Fran can allow that one (access.js).
  const args = { board: 'room', kind: 'happen' },
    no = await w.tool('board_add_card', args),
    id = /access_ask with refusal "([\w-]{12})"/.exec(no.message)?.[1];
  assert.ok(id, no.message);
  const { asked } = await w.tool('access_ask', { refusal: id, why: 'x' });
  assert.equal(w.asks.answer(FRAN, { id: asked, yes: true }, true).status, 200);
  const r = await w.tool('board_add_card', args);
  assert.equal(r.status, 200, r.message);
  assert.equal(r.suggested, undefined);
  assert.equal(w.cards(), 4);
  assert.equal((await w.tool('board_add_card', args)).status, 400, 'and that yes is used up');
});
