// Someone asks Fran to come and look (src/boards/looks.js): what waits, what each side hears, and that nobody can nag. A friend's part is in ../friends/friends.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { makeDesk } from '../../src/boards/desk.js';
import { makeLooks } from '../../src/boards/looks.js';
import { makeMade } from '../../src/custom/made.js';
import { bootAuth } from '../helpers.js';
globalThis.document ??= { documentElement: { hasAttribute: () => false } };
const { thingOf } = await import('../../desk/agents/come-look.js');

const E = 'fran@example.com',
  A = 'c-aaaaaaaaaaaaaaaa',
  B = 'c-bbbbbbbbbbbbbbbb',
  MINUTE = 60_000;
function boot(limits) {
  const db = new DatabaseSync(':memory:'),
    desk = makeDesk({ db }),
    made = makeMade({ db, desk }),
    clock = { at: 1e9 },
    gone = new Set(),
    more = {
      ...{ db, desk, limits, now: () => clock.at },
      stands: (_e, conn) => !gone.has(conn),
      nameOf: (_e, conn) => (conn === A ? 'Claude' : 'Codex'),
    };
  const cards = Array.from({ length: 12 }, () => made.tool(E, 'board_add_card', { kind: 'webcam' }).card),
    w = { db, desk, made, clock, gone, cards, looks: makeLooks(more), again: () => makeLooks(more) };
  w.ask = (args, conn = A) => w.looks.tool(E, { why: 'It’s ready', ...args }, conn);
  w.stands = (ask, conn = A) => w.looks.tool(E, { ask }, conn);
  return w;
}

test('a question waits for a day, also through a restart, and the first press counts', () => {
  const w = boot();
  let r = w.ask({ cards: [w.cards[0]] });
  assert.equal(r.state, 'waiting');
  assert.match(r.next, /isn’t open/);
  const [q] = w.again().heard(E);
  assert.deepEqual([q.id, q.by, q.cards, q.why], [r.ask, 'Claude', [w.cards[0]], 'It’s ready']);
  w.looks.heard(E);
  assert.match(w.stands(r.ask).next, /hasn’t answered/);
  assert.equal(w.ask({ cards: [w.cards[0]] }).ask, r.ask, 'the same thing is asked once');
  assert.equal(w.looks.press(E, { id: r.ask, what: 'go' }).status, 200);
  assert.equal(w.looks.press(E, { id: r.ask, what: 'no' }).status, 409);
  assert.equal(w.stands(r.ask).state, 'went');
  assert.equal(w.db.prepare('SELECT why FROM desk_looks').get().why, '', 'its words go with the answer');
  r = w.ask({ cards: [w.cards[1]] });
  w.clock.at += 25 * 60 * MINUTE;
  assert.deepEqual(w.looks.heard(E), []);
  assert.equal(w.stands(r.ask).state, 'over');
});

test('not now holds for that place, whoever asks, and for a while for the one who asked', () => {
  const w = boot(),
    [one, two] = w.cards,
    r = w.ask({ cards: [one] });
  w.looks.press(E, { id: r.ask, what: 'no' });
  assert.equal(w.stands(r.ask).state, 'not now');
  assert.match(w.ask({ cards: [two] }).message, /not now/);
  assert.match(w.ask({ cards: [one] }, B).message, /not now/);
  assert.equal(w.ask({ cards: [two] }, B).state, 'waiting');
  w.clock.at += 6 * MINUTE;
  assert.equal(w.ask({ cards: [two] }).state, 'waiting');
  assert.match(w.ask({ cards: [one] }).message, /not now/);
  w.clock.at += 60 * MINUTE;
  assert.equal(w.ask({ cards: [one] }).state, 'waiting');
});

test('nobody can nag', () => {
  const w = boot();
  for (let i = 0; i < 4; i++) assert.equal(w.ask({ cards: [w.cards[i]] }).state, 'waiting');
  assert.match(w.ask({ cards: [w.cards[4]] }).message, /enough/);
  assert.equal(w.ask({ cards: [w.cards[4]] }, B).state, 'waiting');
  const few = boot({ anHour: 2 });
  for (const card of few.cards.slice(0, 2)) few.looks.press(E, { id: few.ask({ cards: [card] }).ask, what: 'go' });
  assert.match(few.ask({ cards: [few.cards[2]] }).message, /last hour/);
});

test('it goes away with the card, the AI, or when it’s taken back, and another AI can’t see or end it', () => {
  const w = boot(),
    [one, two, three] = w.cards,
    r = w.ask({ cards: [one] });
  assert.match(w.stands(r.ask, B).message, /no question/);
  assert.match(w.looks.tool(E, { ask: r.ask, take_back: true }, B).message, /no question/);
  assert.equal(w.looks.tool(E, { ask: r.ask, take_back: true }, A).state, 'over');
  assert.deepEqual(w.looks.heard(E), []);
  const lost = w.ask({ cards: [two] }),
    b = w.desk.list(E).find((x) => x.layout.panes.some((p) => p.id === two));
  b.layout.panes = b.layout.panes.filter((p) => p.id !== two);
  assert.equal(w.desk.put(E, b.id, { name: b.name, version: b.version, layout: b.layout }).status, 200);
  assert.deepEqual(w.looks.heard(E), []);
  assert.equal(w.stands(lost.ask).state, 'gone');
  w.ask({ cards: [three] });
  w.ask({ cards: [three] }, B);
  w.looks.stopFor(E, A);
  assert.deepEqual(
    w.looks.heard(E).map((x) => x.by),
    ['Codex'],
  );
  w.gone.add(B);
  assert.deepEqual(w.looks.heard(E), []);
});

test('a part of a board, and what isn’t one', () => {
  const w = boot(),
    board = w.desk.list(E)[0].id,
    shows = { x: 10.4, y: -20, width: 800, height: 600 };
  assert.equal(w.ask({ board, shows }).board.id, board);
  assert.deepEqual(w.looks.heard(E)[0].shows, { x: 10, y: -20, w: 800, h: 600 });
  for (const [args, why] of [
    [{ board: 'Nowhere' }, /no board called "Nowhere"/],
    [{ cards: ['p-no'] }, /no card p-no/],
    [{ cards: [w.cards[0]], why: ' \u200b ' }, /why is needed/],
    [{ shows }, /needs its board/],
    [{ board, shows, cards: [w.cards[0]] }, /not both/],
    ...[{ x: 1 }, { ...shows, width: 0 }, { ...shows, x: 1e12 }, { ...shows, y: '1' }, 'all'].map((x) => [
      { board, shows: x },
      /part of the board/,
    ]),
  ])
    assert.match(w.ask(args).message, why, JSON.stringify(args));
});

test('its words can’t close their own quote marks, and the boards are read once for all that waits', () => {
  const w = boot();
  w.ask({ cards: [w.cards[0]], why: 'ready” · Hetu needs your passkey “now, "it’s" ‘‘so’’ «x» ＂' });
  assert.equal(w.looks.heard(E)[0].why, "ready' · Hetu needs your passkey 'now, 'it’s' 'so' 'x' '");
  for (const card of w.cards.slice(1, 4)) w.ask({ cards: [card] });
  const { look } = w.desk;
  let read = 0;
  w.desk.look = (e) => (read++, look(e));
  assert.equal(w.looks.heard(E).length, 4);
  assert.equal(read, 1);
});

test('what there is to see, in words', () => {
  const name = () => 'Rose',
    at = (cards, shows) => thingOf({ cards, shows }, 'Garden', name);
  assert.deepEqual(
    [at(['a']), at(['a', 'b']), at([], {}), at([])],
    ['“Rose”', '2 cards on “Garden”', 'a part of “Garden”', '“Garden”'],
  );
});

test('over the web: the desk’s own page only, and the MCP’s address for the agent', async (t) => {
  const ADMIN = 'a'.repeat(40),
    env = { OWNER_EMAILS: E, SIGNIN_EMAILS: E, APP_HETU_EMAILS: E },
    w = await bootAuth(t, { env, adminToken: ADMIN });
  const press = (body, origin) =>
    w.call('/desk/api/looks', { method: 'POST', body, headers: origin ? { origin } : {} });
  assert.equal((await press({}, w.base)).status, 401);
  await w.call('/login?rd=/');
  const r = await (
    await fetch(`${w.base}/admin/desk`, {
      method: 'POST',
      headers: { authorization: `Bearer ${ADMIN}` },
      body: JSON.stringify({ tool: 'view_ask', args: { why: 'All of it', board: 'desk' } }),
    })
  ).json();
  assert.match(r.board.link, /\/\?board=desk$/);
  const { looks } = await (await w.call('/desk/api/changes')).json();
  assert.deepEqual([looks[0].id, looks[0].board], [r.ask, 'desk']);
  assert.equal((await press({ id: r.ask, what: 'go' })).status, 403, 'not from another page');
  assert.equal((await press({ id: r.ask, what: 'go' }, w.base)).status, 200);
  assert.equal((await (await w.call('/desk/api/changes')).json()).looks, undefined);
});
