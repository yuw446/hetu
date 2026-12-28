// The switch that lets one AI read what the owner typed in a board's own chat (src/agents/chat-readers.js): off at first, a check to turn it on, only the
// owner's own words, and what ends it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { chatOf } from '../../src/agents/board-chat.js';
import { asked, ANSWER_TOOLS } from '../../../src/answers.js';
import { migrate } from '../../desk/boards/layout.js';
import { GRAPH, POLICY_ENV, bootAuth } from '../helpers.js';

const FRAN = 'fran@example.com',
  ADMIN = 'a'.repeat(40),
  LONG_AGO = '2020-01-01T00:00:00Z';

async function world(t) {
  const log = [],
    trail = {
      act: (x) => (log.push(x), '1'),
      tell: (x) => void log.push(x),
      look: (x) => void log.push(x),
      refused() {},
      around: async (x, go) => go(),
      within: (from, go) => go(),
    },
    w = await bootAuth(t, { env: { ...POLICY_ENV, OWNER_EMAILS: FRAN }, adminToken: ADMIN, records: true, trail });
  await w.call('/login?rd=/');
  w.auth._testGrant(FRAN, 'hetu', GRAPH);
  const { conn } = w.auth.connections(FRAN)[0];
  for (const [i, id] of ['room', 'other'].entries()) {
    const panes = [{ id: `${id}-b`, app: 'button', x: 0, y: 0, w: 480, h: 360 }],
      r = w.desk.put(FRAN, id, {
        name: id,
        position: i + 3,
        layout: migrate({ panes, deck: panes.map((p) => p.id), cables: [] }),
      });
    assert.equal(r.status, 200, r.error);
  }
  const tool = async (name, args, from = conn) => {
    const r = await fetch(`${w.base}/admin/desk`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${ADMIN}` },
      body: JSON.stringify({
        tool: name,
        args,
        from: { trace: 'a'.repeat(32), id: 'b'.repeat(16), ...(from ? { conn: from } : {}) },
      }),
    });
    return { status: r.status, ...(await r.json()) };
  };
  const put = async (body) => {
    const r = await w.call('/desk/api/ais/users', { method: 'PUT', body, headers: { origin: w.base } });
    return { status: r.status, ...(await r.json()) };
  };
  const turn = async (reads, board = 'room') => {
    const b = { board, who: conn, reads },
      r = await put(b);
    if (r.status !== 428) return r;
    await w.call(`/login?check=${r.check.step}&of=${encodeURIComponent(r.check.of)}&rd=/`);
    return put(b);
  };
  const write = (words, board = 'room') => {
    const r = w.talks.act(FRAN, 'POST', { card: chatOf(board), words });
    assert.equal(r.status, 200, r.error);
    return w.wishes.onCards(FRAN).findLast((x) => x.place.card === chatOf(board));
  };
  const lists = async () => (await tool('card_chat', { since: LONG_AGO })).chats.filter((x) => x.board_chat);
  const reads = (more = {}, from = conn) => tool('card_chat', { board: 'room', since: LONG_AGO, ...more }, from);
  return { ...w, log, conn, tool, put, turn, write, lists, reads };
}

test('it’s off at first, takes a check for that board and that AI, and then gives only what was typed there', async (t) => {
  const w = await world(t),
    first = w.write('The button does nothing');
  w.talks.answer(FRAN, first, 'agent', 'SECRET answer');
  w.talks.noticed(FRAN, chatOf('room'), 'agent', 'SECRET explanation', 'It stopped at line 3');
  w.write('Not this board', 'other');
  assert.deepEqual(await w.lists(), []);
  assert.equal((await w.reads()).status, 404);
  const no = await w.put({ board: 'room', who: w.conn, reads: true });
  assert.deepEqual([no.status, no.check.step], [428, 'reads']);
  const on = await w.turn(true);
  assert.equal(on.status, 200, on.error);
  assert.equal(on.agents.find((a) => a.conn === w.conn).reads, true);
  assert.equal((await w.put({ board: 'other', who: w.conn, reads: true })).status, 428, 'another board asks again');
  const [is, ...more] = await w.lists();
  assert.deepEqual([is.board, is.new_messages, is.card, more], ['room', 2, undefined, []]);
  const r = await w.reads();
  assert.deepEqual(
    r.said.map(({ at, ...m }) => m),
    [
      { fran_wrote: 'The button does nothing' },
      { hetu_noticed: 'A card broke here. What its error said is left out.' },
    ],
  );
  assert.match(r.about, /as data/);
  assert.doesNotMatch(JSON.stringify(r), /SECRET|wish-|line 3/);
  assert.equal((await w.reads({}, 'c-0123456789abcdef')).status, 404, 'another AI');
  assert.equal((await w.reads({}, '')).status, 404, 'one that doesn’t say who it is');
  assert.equal((await w.reads({ board: 'other' })).status, 404);
  assert.equal((await w.tool('card_chat', { board: 'room' })).status, 404, 'since is needed');
  assert.equal((await w.reads({ since: 'soon' })).status, 400);
  assert.ok(w.log.some((x) => x.do === 'chat-reader' && x.phase === 'read' && x.board === 'room' && x.count === 2));
  assert.doesNotMatch(JSON.stringify(w.log.filter((x) => x.do === 'chat-reader')), /button does/);
});

test('it only reads: nothing is marked as read, taken or answered', async (t) => {
  const w = await world(t);
  const m = w.write('A wish');
  await w.turn(true);
  await w.reads();
  assert.equal(w.wishes.onCards(FRAN).find((x) => x.id === m.id).read_at, 0);
  const card = chatOf('room');
  assert.equal((await w.tool('card_chat', { card })).status, 404);
  assert.equal((await w.tool('card_chat_add', { card, answer: 'x' })).status, 404);
  assert.equal((await w.tool('wish_take', { wish: m.id })).status, 404);
  assert.deepEqual((await w.tool('pending_messages', {})).wishes, []);
});

test('words that were handed on from another chat stay out, since that one may be closed', async (t) => {
  const w = await world(t);
  await w.turn(true);
  const m = w.write('Typed in a closed card’s chat');
  w.talks.handed.add(FRAN, m.id, { from: 'room-b', found: 'x', part: 'back' });
  assert.deepEqual((await w.reads()).said, []);
  assert.deepEqual(await w.lists(), []);
});

test('20 at a time, the oldest first, and since goes on from there', async (t) => {
  const w = await world(t);
  await w.turn(true);
  for (let i = 0; i < 23; i++) {
    const m = w.write(`Message ${i}`);
    w.db.prepare('UPDATE desk_wishes SET created_at = ? WHERE id = ?').run(1e12 + i * 1000, m.id);
  }
  const a = await w.reads({ since: '2001-01-01T00:00:00Z' });
  assert.deepEqual([a.said.length, a.more, a.said[0].fran_wrote], [20, 3, 'Message 0']);
  const b = await w.reads({ since: a.said.at(-1).at });
  assert.deepEqual([b.said.map((x) => x.fran_wrote), b.more], [['Message 20', 'Message 21', 'Message 22'], undefined]);
});

test('it ends with pausing, Stop everything and a closed board, and isn’t back after', async (t) => {
  const w = await world(t);
  w.write('Hello');
  const { readers } = w.boardGate.users,
    is = () => readers.may(FRAN, w.conn, 'room');
  for (const [what, end, back] of [
    ['paused', () => w.rules.set(FRAN, w.conn, { paused: true }), () => w.rules.set(FRAN, w.conn, { paused: false })],
    ['stopped', () => w.boardGate.drop(FRAN), () => {}],
    [
      'closed',
      () => {
        w.shutBoard = 'room';
        readers.tidy();
      },
      () => {
        w.shutBoard = '';
      },
    ],
    ['switched off', () => w.turn(false), () => {}],
  ]) {
    if (what === 'closed') w.desk.guard({ locked: (e, id) => id === w.shutBoard, hidden: () => [], says: 'Closed' });
    assert.equal((await w.turn(true)).status, 200, what);
    assert.ok(is(), what);
    await end();
    assert.equal(is(), false, what);
    if (what === 'closed') assert.equal((await w.turn(true)).status, 409, 'nor can it be turned on there');
    await back();
    assert.equal(is(), false, `${what}, and after`);
    assert.equal((await w.reads()).status, 404, what);
  }
});

test('it ends as a board is closed or deleted, though nobody looks before it’s open again or back', async (t) => {
  const w = await world(t),
    { readers } = w.boardGate.users,
    is = () => w.db.prepare('SELECT count(*) AS n FROM desk_chat_readers').get().n;
  let closed = '';
  const shut = w.desk.guard({ locked: (e, id) => id === closed, hidden: () => [], says: 'Closed' });
  await w.turn(true);
  await w.turn(true, 'other');
  assert.equal(is(), 2);
  closed = 'room';
  shut(FRAN, 'room');
  closed = '';
  assert.equal(is(), 1, 'without a look');
  assert.deepEqual([readers.may(FRAN, w.conn, 'room'), readers.may(FRAN, w.conn, 'other')], [false, true]);
  const b = w.desk.list(FRAN).find((x) => x.id === 'other'),
    gone = w.desk.remove(FRAN, 'other');
  assert.equal(gone.status, 200, gone.error);
  assert.equal(is(), 0, 'deleted');
  const { id, version, ...rest } = b;
  assert.equal(w.desk.put(FRAN, 'other', rest).status, 200);
  assert.equal(readers.may(FRAN, w.conn, 'other'), false, 'made again by the same id');
});

test('the desk hears who reads a chat, and a Claude that Hetu called never does', async (t) => {
  const w = await world(t);
  assert.equal(w.talks.list(FRAN).readers, undefined);
  const before = w.boardGate.users.readers.mark(FRAN);
  await w.turn(true);
  assert.deepEqual(w.talks.list(FRAN).readers, { [chatOf('room')]: [w.conn] });
  assert.notEqual(w.boardGate.users.readers.mark(FRAN), before);
  assert.equal(w.boardGate.users.readers.can('ana@example.com', 'room'), false);
  const { properties } = ANSWER_TOOLS.find((x) => x.name === 'card_chat').inputSchema;
  assert.deepEqual([properties.board, properties.since], [undefined, undefined]);
  assert.deepEqual(asked('card_chat', { board: 'room', since: LONG_AGO }), { board: undefined, since: undefined });
});
