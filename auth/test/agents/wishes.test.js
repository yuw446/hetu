// What Fran wishes for on a board (src/agents/wishes.js), and where its tag goes (desk/agents/wishes.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { makeDesk } from '../../src/boards/desk.js';
import { makeMade } from '../../src/custom/made.js';
import { makeWishes, FOR_AGENTS } from '../../src/agents/wishes.js';
import { spotOn } from '../../desk/agents/wishes.js';
import { bootAuth } from '../helpers.js';
import { WISH_TOOLS } from '../../../src/wishes.js';

const E = 'fran@example.com',
  A = `c-${'a'.repeat(16)}`,
  B = `c-${'b'.repeat(16)}`,
  ADMIN = 'a'.repeat(40),
  AT = { x: 10, y: 20.4 };
function boot() {
  const db = new DatabaseSync(':memory:'),
    desk = makeDesk({ db }),
    wishes = makeWishes({ db, desk }),
    made = makeMade({ db, desk, wished: wishes.spot, onAdded: wishes.added });
  const card = (cords = [], conn = '') =>
    made.tool(E, 'artifact_make', {
      about: 'A card to test with',
      conn,
      name: 'Dial',
      code: 'x',
      inlets: [{ name: 'in', type: 'number' }],
      outlets: [{ name: 'out', type: 'number' }],
      cords,
    }).card;
  const one = card(),
    two = card([{ from: one, out: 'out', to: 'this', in: 'in' }]),
    board = desk.list(E).find((b) => b.layout.panes.some((p) => p.id === one)).id,
    cord = { from: one, out: 'out', to: two, in: 'in' };
  const add = (text = 'A dial: with a needle', place = { ...AT, cord }) =>
      wishes.act(E, 'POST', { board, text, place }),
    get = (id) => wishes.list(E).wishes.find((w) => w.id === id),
    say = (name, args, conn = A) => wishes.tool(E, name, args, conn);
  return { db, desk, made, wishes, card, one, two, board, cord, add, get, say };
}

test('a wish is left on a cord, a card or a place that’s there', () => {
  const { add, wishes, cord, one, board } = boot(),
    before = wishes.rev(E);
  assert.equal(before, undefined);
  assert.deepEqual(
    add().wishes.map(({ place, text, state }) => ({ place, text, state })),
    [{ place: { x: 10, y: 20, cord }, text: 'A dial: with a needle', state: 'waiting' }],
  );
  assert.notEqual(wishes.rev(E), before);
  assert.equal(add('x', { ...AT, card: one }).status, 200);
  assert.equal(add('x', AT).wishes.length, 3);
  for (const [text, place] of [
    [' ', AT],
    ['x'.repeat(2001), AT],
    [7, AT],
    ['x', { ...AT, card: 'nope' }],
    ['x', { ...AT, cord: { ...cord, in: 'else' } }],
    ['x', { ...AT, cord: null }],
    ['x', {}],
    ['x', null],
    ['x', { x: Infinity, y: 0 }],
  ])
    assert.equal(add(text, place).status, 400, JSON.stringify([String(text).slice(0, 9), place]));
  assert.equal(wishes.act(E, 'POST', { board: 'nope', text: 'x', place: AT }).status, 404);
  assert.equal(wishes.act(E, 'POST', null).status, 404);
  assert.deepEqual(wishes.list('else@example.com').wishes, []);
  assert.equal(wishes.act('else@example.com', 'DELETE', { id: wishes.list(E).wishes[0].id }).status, 404);
  assert.equal(wishes.waiting(E, board), 3);
});

test('an agent takes one, makes a card and says so; Fran keeps it', () => {
  const { add, say, card, get, wishes, cord, board } = boot(),
    id = add().wishes[0].id;
  assert.deepEqual(say('pending_messages').wishes, [
    { wish: id, board, where: { cord }, fran_wrote: 'A dial: with a needle', stands: 'waiting' },
  ]);
  assert.equal(say('wish_done', { wish: id }).status, 409, 'not before it’s taken');
  assert.equal(say('wish_take', { wish: id }).stands, 'taken by you');
  assert.match(say('wish_take', { wish: id }).next, /in between/, 'twice is fine');
  assert.equal(get(id).conn, A);
  assert.equal(wishes.waiting(E, board), 0);
  assert.equal(say('wish_take', { wish: id }, B).status, 409);
  assert.equal(say('wish_take', { wish: id, back: true }, B).status, 400);
  assert.equal(say('wish_done', { wish: id }, B).status, 409);
  assert.equal(say('pending_messages', {}, B).wishes[0].stands, 'taken by another agent');
  assert.equal(wishes.act(E, 'PUT', { id, text: 'other' }).status, 409);
  assert.equal(say('wish_done', { wish: id, card: cord.from }).status, 400, 'not a card that was there');
  assert.equal(say('wish_done', { wish: id, card: 'nope' }).status, 400);
  const theirs = card([], B),
    hers = card();
  for (const x of [theirs, hers])
    assert.equal(say('wish_done', { wish: id, card: x }).status, 400, 'not one somebody else added');
  const made = card([], A);
  assert.match(say('wish_done', { wish: id, card: made }).stands, /done/);
  assert.deepEqual([get(id).state, get(id).made], ['ready', made]);
  assert.equal(say('wish_take', { wish: id }).status, 409);
  assert.deepEqual(wishes.act(E, 'DELETE', { id }).wishes, []);
  assert.equal(say('wish_take', { wish: id }).status, 404);
});

test('Fran takes one back, an agent gives one back, and it holds three at most', () => {
  const { add, say, get, wishes } = boot(),
    ids = ['a', 'b', 'c', 'd'].map((x) => add(x).wishes.at(-1).id);
  for (const wish of ids.slice(0, 3)) assert.equal(say('wish_take', { wish }).status, 200);
  assert.match(say('wish_take', { wish: ids[3] }).message, /3 wishes/);
  assert.equal(say('wish_take', { wish: ids[0], back: true }).stands, 'waiting');
  assert.equal(say('wish_take', { wish: ids[3] }).status, 200);
  wishes.act(E, 'PUT', { id: ids[1], state: 'waiting' });
  assert.deepEqual([get(ids[1]).state, get(ids[1]).conn], ['waiting', undefined]);
  assert.match(say('wish_done', { wish: ids[1] }).message, /taken it back/);
  assert.equal(wishes.act(E, 'PUT', { id: ids[1], text: ' new ' }).status, 200);
  assert.equal(get(ids[1]).text, 'new');
});

test('a hundred at most, not counting those on a board that’s gone', () => {
  const { add, desk, board, wishes } = boot();
  for (let i = 0; i < 100; i++) assert.equal(add('x', AT).status, 200);
  assert.match(add('x', AT).message, /100 wishes/);
  const was = desk.look;
  desk.look = (e) => was(e).map((b) => (b.id === board ? { ...b, id: 'other' } : b));
  assert.equal(wishes.act(E, 'POST', { board: 'other', text: 'x', place: AT }).status, 200);
  desk.look = was;
});

test('a locked board’s wishes stay out of reach, and so do those of one that’s gone', () => {
  const { add, say, desk, board, wishes, one, two } = boot(),
    id = add().wishes[0].id;
  const was = desk.isLocked;
  desk.isLocked = () => true;
  assert.deepEqual(say('pending_messages').wishes, []);
  assert.equal(say('wish_take', { wish: id }).status, 404);
  assert.equal(add().status, 404);
  desk.isLocked = was;
  assert.equal(say('pending_messages', { board: 'nope' }).wishes.length, 0);
  assert.equal(say('pending_messages', { board }).wishes.length, 1);
  desk.change(E, board, (l) => {
    l.cables = [];
  });
  assert.match(say('pending_messages').wishes[0].where.gone || '', /isn’t there/);
  assert.equal(wishes.tool(E, 'wish_write', {}, A).status, 404, `${one} ${two}`);
});

test('a card made for a wish goes by where it was left', () => {
  const { add, say, made, desk, one, two, board, cord, wishes } = boot(),
    pane = (id) =>
      desk
        .list(E)
        .find((b) => b.id === board)
        .layout.panes.find((p) => p.id === id);
  desk.change(E, board, (l) => {
    Object.assign(
      l.panes.find((p) => p.id === one),
      { x: 0, y: 0, w: 480, h: 240 },
    );
    Object.assign(
      l.panes.find((p) => p.id === two),
      { x: 0, y: 1200, w: 480, h: 240 },
    );
  });
  const put = (conn) =>
      pane(
        made.tool(E, 'artifact_make', {
          about: 'A card to test with',
          name: 'Dial',
          code: 'x',
          width: 480,
          height: 240,
          conn,
        }).card,
      ),
    far = add('Far off', { x: 5000, y: 5000 }).wishes[0].id,
    on = add('Between').wishes[1].id;
  say('wish_take', { wish: far });
  const there = put(A);
  assert.deepEqual([there.x, there.y], [4752, 4872]);
  assert.ok(put(B).y < 2400, 'another agent’s card goes where cards go');
  desk.change(E, board, (l) => {
    l.panes = l.panes.filter((p) => [one, two].includes(p.id));
    l.deck = l.panes.map((p) => p.id);
  });
  wishes.act(E, 'DELETE', { id: far });
  say('wish_take', { wish: on });
  const between = put(A);
  assert.deepEqual([between.x, between.y], [0, 600], `between ${cord.from} and ${cord.to}`);
});

test('only the owner’s page, and agents, reach them', async (t) => {
  assert.deepEqual(
    WISH_TOOLS.map((x) => x.name),
    FOR_AGENTS,
  );
  const a = await bootAuth(t, {
    env: { OWNER_EMAILS: E, SIGNIN_EMAILS: `${E},bo@example.com`, APP_HETU_EMAILS: E },
    adminToken: ADMIN,
  });
  const page = async (w, method = 'GET', body) => {
    if (!w.jar.size) await w.call('/login?rd=/');
    return w.call('/desk/api/wishes', { method, body, headers: { origin: w.base } });
  };
  const agent = async (tool, args = {}) =>
    (
      await fetch(`${a.base}/admin/desk`, {
        method: 'POST',
        headers: { authorization: `Bearer ${ADMIN}`, 'content-type': 'application/json' },
        body: JSON.stringify({ tool, args }),
      })
    ).json();
  const other = await bootAuth(t, {
    env: { OWNER_EMAILS: E, SIGNIN_EMAILS: `${E},bo@example.com`, APP_HETU_EMAILS: E },
    dev: 'bo@example.com',
  });
  assert.equal((await page(other)).status, 403);
  assert.equal((await page(a)).status, 200);
  await agent('artifact_make', { about: 'A card to test with', name: 'Dial', code: 'x' });
  const board = (await agent('board_get')).board,
    sent = await page(a, 'POST', { board: board.id, text: 'A needle', place: { x: 1, y: 2, card: board.cards[0].id } });
  assert.equal(sent.status, 200);
  assert.equal((await agent('board_get')).board.wishes_waiting, 1);
  assert.equal((await agent('pending_messages')).wishes[0].fran_wrote, 'A needle');
});

test('an agent that works on a card gets what Fran left there with its answers, and again before it finishes', async (t) => {
  const a = await bootAuth(t, { env: { OWNER_EMAILS: E, SIGNIN_EMAILS: E, APP_HETU_EMAILS: E }, adminToken: ADMIN }),
    conn = 'c-0123456789abcdef';
  a.db
    .prepare(
      "INSERT INTO oauth_grants (email, client, app, resource, refresh_hash, expires_at, conn, program) VALUES (?, 'x', 'hetu', 'y', 'z', ?, ?, 'Claude')",
    )
    .run(E, Date.now() + 1e9, conn);
  const agent = async (tool, args = {}) =>
    (
      await fetch(`${a.base}/admin/desk`, {
        method: 'POST',
        headers: { authorization: `Bearer ${ADMIN}`, 'content-type': 'application/json' },
        body: JSON.stringify({ tool, args, from: { trace: 'a'.repeat(32), id: 'b'.repeat(16), conn } }),
      })
    ).json();
  await a.call('/login?rd=/');
  const leave = async (card, words) =>
    (await a.call('/desk/api/talks', { method: 'POST', body: { card, words }, headers: { origin: a.base } })).json();
  const one = await agent('artifact_make', { about: 'A card to test with', name: 'Dial', code: 'x' }),
    two = await agent('artifact_make', { about: 'Something else', name: 'Other', code: 'y' });
  const words = (r) => r.open_messages?.messages.map((m) => m.fran_wrote);
  assert.equal(
    words(await agent('artifact_get', { artifact: one.artifact })),
    undefined,
    'nothing there, nothing said',
  );
  await leave(one.card, 'Why does it stop at 9?');
  await leave(two.card, 'Not about the dial');
  for (const [tool, args] of [
    ['artifact_get', { artifact: one.artifact, for: 'change' }],
    ['card_howto', { card: one.card }],
    ['card_working', { card: one.card, doing: 'looking' }],
  ])
    assert.deepEqual(words(await agent(tool, args)), ['Why does it stop at 9?'], tool);
  assert.deepEqual(words(await agent('board_get')).sort(), ['Not about the dial', 'Why does it stop at 9?']);
  const changed = await agent('artifact_update', { artifact: one.artifact, code: 'x2', from_version: 1 });
  assert.deepEqual(words(changed), ['Why does it stop at 9?']);
  assert.match(changed.open_messages.next, /^Before you finish/);
  assert.match(changed.open_messages.next, /only if Fran asked/);
  const { wish } = changed.open_messages.messages[0];
  await agent('wish_take', { wish });
  const held = (await agent('card_working', { card: one.card, done: true })).open_messages;
  assert.equal(held.messages[0].stands, 'taken by you');
  assert.match(held.next, /wish_done/);
  assert.doesNotMatch(held.next, /wish_take/);
  await agent('wish_done', { wish, answer: 'It has nine marks.' });
  assert.equal((await agent('artifact_get', { artifact: one.artifact })).open_messages, undefined);
});

test('the desk says which AI has read a message and when, and it still waits for any of them', async (t) => {
  const a = await bootAuth(t, { env: { OWNER_EMAILS: E, SIGNIN_EMAILS: E, APP_HETU_EMAILS: E }, adminToken: ADMIN }),
    conns = ['c-0123456789abcdef', 'c-fedcba9876543210'];
  for (const c of conns)
    a.db
      .prepare(
        "INSERT INTO oauth_grants (email, client, app, resource, refresh_hash, expires_at, conn, program) VALUES (?, 'x', 'hetu', 'y', ?, ?, ?, 'Claude')",
      )
      .run(E, c, Date.now() + 1e9, c);
  const as =
    (conn) =>
    async (tool, args = {}) =>
      (
        await fetch(`${a.base}/admin/desk`, {
          method: 'POST',
          headers: { authorization: `Bearer ${ADMIN}`, 'content-type': 'application/json' },
          body: JSON.stringify({ tool, args, from: { trace: 'a'.repeat(32), id: 'b'.repeat(16), conn } }),
        })
      ).json();
  const [one, two] = conns.map(as),
    desk = async (path, method = 'GET', body) =>
      (await a.call(path, { method, ...(body ? { body } : {}), headers: { origin: a.base } })).json();
  await a.call('/login?rd=/');
  const card = await one('artifact_make', { about: 'A card to test with', name: 'Dial', code: 'x' }),
    talk = async () => (await desk('/desk/api/talks')).talks.find((x) => x.card === card.card).said,
    rev = async () => (await desk('/desk/api/changes')).talks;
  const ways = {
    card_chat: { card: card.card },
    pending_messages: {},
    board_get: {},
    artifact_get: { artifact: card.artifact },
  };
  for (const [tool, args] of Object.entries(ways)) {
    await desk('/desk/api/talks', 'POST', { card: card.card, words: `Seen by ${tool}?` });
    const had = await rev();
    assert.equal((await talk()).at(-1).read, undefined, 'nobody has read it yet');
    await one('graph_stats');
    await one('card_chat', { card: 'nowhere' });
    assert.equal((await talk()).at(-1).read, undefined);
    await one(tool, args);
    const m = (await talk()).at(-1);
    assert.equal(m.read?.conn, conns[0], tool);
    assert.ok(Math.abs(Date.now() - m.read.at) < 10_000);
    assert.equal(m.state, 'waiting');
    assert.equal(m.conn, undefined, 'nobody holds it');
    const now = await rev();
    assert.notEqual(now, had, 'an open desk hears of it');
    await two(tool, args);
    assert.deepEqual((await talk()).at(-1).read, m.read, 'the first one stays');
    assert.equal(await rev(), now, 'and nothing new is said of it');
  }
  const { wishes } = await two('pending_messages');
  assert.deepEqual(new Set(wishes.map((w) => w.stands)), new Set(['waiting']));
  await desk('/desk/api/wishes', 'PUT', { id: wishes[0].wish, text: 'Other words' });
  assert.equal((await talk())[0].read, undefined, 'new words, which nobody has read');
  assert.equal((await two('wish_take', { wish: wishes[1].wish })).stands, 'taken by you');
  assert.equal((await talk())[1].conn, conns[1]);
});

test('a tag stays off the bends of a cord, and leaves a short one in sight', () => {
  const at = (...p) => spotOn(p.map(([x, y]) => ({ x, y })));
  assert.deepEqual(at([0, 0], [0, 60], [400, 60], [400, 90]), { x: 200, y: 60, how: 'middle' });
  assert.deepEqual(at([0, 0], [0, 60], [80, 60], [80, 70]), { x: 0, y: 30, how: 'beside' });
  assert.deepEqual(at([0, 0], [0, 20], [60, 20], [60, 40]), { x: 30, y: 20, how: 'star' });
  assert.equal(at([0, 0]), null);
});
