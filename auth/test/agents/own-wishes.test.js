// Wishes of someone who isn't the owner: they leave one on their desk, and only their own AI hears of it (src/agents/own-wishes.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { POLICY_ENV, bootAuth } from '../helpers.js';
import { makeWishes } from '../../src/agents/wishes.js';

const OWNER = 'fran@example.com',
  ANA = 'ana@example.com',
  BO = 'bo@example.com';

/** Ana is signed in on the desk, and they and Bo each have an AI and a board called Plan, with a slider that leads to a filter's amount. */
async function world(t, { on = true, dev = ANA } = {}) {
  const env = { ...POLICY_ENV, OWNER_EMAILS: OWNER, SIGNIN_EMAILS: [OWNER, ANA, BO].join(',') },
    w = await bootAuth(t, { env: { ...env, ...(on ? { OWN_BOARDS: '1' } : {}) }, dev });
  await w.call('/login?rd=/');
  const page = async (method = 'GET', body, path = '/desk/api/wishes') => {
    const r = await w.call(path, { method, body, headers: { origin: w.base } });
    return { status: r.status, ...(await r.json()) };
  };
  if (!on) return { ...w, page };
  const at = `${w.base}/boards/mcp`;
  const ai = async (email) => {
    const { refresh, client } = w.auth._testGrant(email, 'own-boards', at),
      form = { grant_type: 'refresh_token', refresh_token: refresh, client_id: client },
      { access_token: token } = await (await w.call('/oauth/token', { method: 'POST', form })).json();
    return async (name, args = {}) => {
      const r = await fetch(at, {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }),
      });
      const { result } = await r.json();
      return result.isError ? { no: result.content[0].text } : result.structuredContent;
    };
  };
  const [ana, bo] = [await ai(ANA), await ai(BO)];
  const plan = {
    name: 'Plan',
    cards: [
      { key: 'a', kind: 'wave' },
      { key: 'b', kind: 'wave' },
    ],
    cords: [{ from: 'a', out: 'level', to: 'b', in: 'speed' }],
  };
  const hers = await ana('board_make', plan);
  assert.ok(hers.board_id, JSON.stringify(hers));
  await bo('board_make', plan);
  const board = w.desk.list(ANA).find((b) => b.id === hers.board_id);
  return { ...w, page, ana, bo, ai, board, cord: board.layout.cables[0], plan };
}

test('they leave a wish in an empty place, and their AI takes it, makes a card and says so', async (t) => {
  const w = await world(t),
    left = await w.page('POST', { board: w.board.id, place: { x: 500, y: 900 }, text: 'Something to dim it with' });
  assert.equal(left.status, 200, JSON.stringify(left));
  assert.equal(left.maker, undefined);
  assert.equal((await w.ana('board_get', { board: 'Plan' })).board.wishes_waiting, 1);

  const seen = await w.ana('pending_messages');
  assert.equal(seen.wishes[0].person_wrote, 'Something to dim it with');
  assert.deepEqual(seen.wishes[0].where, { empty_place: { x: 500, y: 900 } });
  assert.ok((await w.page()).wishes[0].read, 'the desk says that it was read');

  const wish = seen.wishes[0].wish,
    taken = await w.ana('wish_take', { wish });
  assert.equal(taken.stands, 'taken by you');
  const { card } = await w.ana('board_add_card', { board: 'Plan', kind: 'slider' });
  const pane = w.desk
    .list(ANA)
    .find((b) => b.id === w.board.id)
    .layout.panes.find((p) => p.id === card);
  assert.ok(Math.abs(pane.y - 900) < 400, 'it lands by the wish');
  const done = await w.ana('wish_done', { wish, card });
  assert.equal(done.stands, 'done, the person hasn’t looked yet');
  const [now] = (await w.page()).wishes;
  assert.deepEqual([now.state, now.made], ['ready', card]);
  assert.doesNotMatch(JSON.stringify([seen, taken, done]), /Fran|fran|artifact|card_chat/);
  assert.equal((await w.page('DELETE', { id: wish })).wishes.length, 0);
});

test('on a cord too, and it’s taken back or given back', async (t) => {
  const w = await world(t);
  const { wishes } = await w.page('POST', { board: w.board.id, place: { x: 1, y: 2, cord: w.cord }, text: 'Slower' });
  const wish = wishes[0].id;
  assert.match((await w.ana('wish_take', { wish })).next, /in this cord.*back: true/);
  assert.equal((await w.ana('wish_take', { wish, back: true })).stands, 'waiting');
  await w.ana('wish_take', { wish });
  assert.equal((await w.page('PUT', { id: wish, state: 'waiting' })).wishes[0].state, 'waiting');
  const no = (await w.ana('wish_done', { wish })).no;
  assert.match(no, /The person may have taken it back/);
});

test('nobody else’s AI hears of it, the owner’s neither, and nobody else’s desk', async (t) => {
  const w = await world(t);
  const { wishes } = await w.page('POST', { board: w.board.id, place: { x: 1, y: 2 }, text: 'ANA SECRET' }),
    wish = wishes[0].id;
  assert.deepEqual((await w.bo('pending_messages')).wishes, []);
  assert.deepEqual((await w.bo('pending_messages', { board: w.board.id })).wishes, []);
  const nobodys = `wish-${'0'.repeat(12)}`;
  for (const name of ['wish_take', 'wish_done'])
    assert.equal((await w.bo(name, { wish })).no, (await w.bo(name, { wish: nobodys })).no);
  assert.equal((await w.bo('board_get', { board: 'Plan' })).board.wishes_waiting, undefined);
  assert.deepEqual(makeWishes({ db: w.db, desk: w.desk }).list(OWNER).wishes, []);
  assert.equal((await w.page()).wishes[0].state, 'waiting');
});

test('a wish on a card and “Make it now” stay the owner’s', async (t) => {
  const w = await world(t),
    card = w.board.layout.panes[0].id;
  assert.equal((await w.page('POST', { board: w.board.id, place: { x: 1, y: 2, card }, text: 'Redder' })).status, 400);
  const bare = await w.page('POST', { board: w.board.id, place: { x: 1, y: 2 }, text: '', bare: true });
  assert.equal(bare.status, 400, 'no wish without words');
  const start = await w.page(
    'POST',
    { board: w.board.id, place: { x: 1, y: 2 }, text: 'Now', press: 'a' },
    '/desk/api/wishes/start',
  );
  assert.ok([403, 404].includes(start.status), String(start.status));
  assert.deepEqual((await w.page()).wishes, []);
});

test('an AI that may only look at a board takes no wish there', async (t) => {
  const w = await world(t);
  await w.page('POST', { board: w.board.id, place: { x: 1, y: 2 }, text: 'A lamp' });
  const wish = (await w.ana('pending_messages')).wishes[0].wish;
  const set = w.db
    .prepare('INSERT INTO desk_board_users (email, board, who, level, may, name, at) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .run(ANA, w.board.id, 'agents', 'look', '', '', 1);
  assert.equal(set.changes, 1);
  assert.ok((await w.ana('wish_take', { wish })).no);
  assert.equal((await w.page()).wishes[0].state, 'waiting');
});

test('without an AI of their own there are no wishes, since nobody could take one', async (t) => {
  const w = await world(t, { on: false });
  assert.equal((await w.page()).status, 403);
  const state = await w.page('GET', undefined, '/desk/api/state');
  assert.equal(state.wishes, undefined);
});
