// Which card is selected, for an agent (src/boards/picked.js): what the page may say, and what the agent hears.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { makeDesk } from '../../src/boards/desk.js';
import { makeMade } from '../../src/custom/made.js';
import { makePicked } from '../../src/boards/picked.js';
import { bootAuth } from '../helpers.js';

const E = 'fran@example.com',
  ADMIN = 'a'.repeat(40);
function boot(runs = []) {
  const db = new DatabaseSync(':memory:'),
    desk = makeDesk({ db }),
    made = makeMade({ db, desk });
  let at = 1.8e12;
  const a = made.tool(E, 'board_add_card', { kind: 'webcam' }).card,
    b = made.tool(E, 'board_add_card', {
      kind: 'capture',
      cords: [{ from: a, out: 'video', to: 'this', in: 'video' }],
    }).card;
  const picked = makePicked({
      desk,
      made,
      ai: { state: () => ({ cards: runs.map((r) => ({ ...r, card: b })) }) },
      now: () => at,
    }),
    board = desk.list(E)[0].id;
  return {
    desk,
    made,
    picked,
    a,
    b,
    board,
    later: (ms) => {
      at += ms;
    },
    tell: (x) => picked.tell(E, { board, how: 'used', cards: [], ...x }),
    ask: () => picked.tool(E),
  };
}

test('an agent hears which card is selected, what it is plugged into, and what went wrong', async () => {
  const w = boot([
    { state: 'idle', problem: 'The key was refused.', answer: 'secret words', ask: 'more', answeredAt: 1.7e12 },
  ]);
  assert.equal((await w.ask()).state, 'unknown');
  assert.equal(w.picked.heard(E), true, 'the page is asked to say');
  w.tell({
    cards: [w.b],
    faults: { [w.b]: 'Hetu noted: TypeError in the Capture card, at video.js:12.' },
    unsaved: true,
    page: { width: 1280.4, height: 800, phone: false, zoom: 80, browser: 'Safari' },
  });
  assert.equal(w.picked.heard(E), false);
  const r = await w.ask(),
    [c] = r.cards;
  assert.equal(r.state, 'selected');
  assert.equal(r.board.id, w.board);
  assert.match(r.how, /last card/);
  assert.equal(c.id, w.b);
  assert.equal(c.kind, 'capture');
  assert.deepEqual(c.fed_by, [{ card: w.a, kind: 'webcam', out: 'video', into: 'video' }]);
  assert.deepEqual(c.feeds, []);
  assert.equal(c.run.problem, 'The key was refused.');
  assert.match(c.fault, /TypeError/);
  assert.deepEqual([r.desk.width, r.desk.zoom, r.desk.in_view_now], [1280, 80, true]);
  assert.ok(r.desk.unsaved);
  assert.ok(!JSON.stringify(r).includes('secret words'), 'not what a card answered');
});

test('when something came to a webhook stays on the desk', async () => {
  const w = boot(),
    h = 'h',
    board = w.desk.list(E)[0];
  w.desk.put(E, board.id, {
    name: board.name,
    version: board.version,
    layout: { ...board.layout, panes: [...board.layout.panes, { id: h, app: 'hook', x: 0, y: 900, w: 360, h: 336 }] },
  });
  const picked = makePicked({
    desk: w.desk,
    made: w.made,
    ai: { state: () => ({ cards: [{ card: h, state: 'idle', answeredAt: 1.7e12 }] }) },
    now: () => 1.8e12,
  });
  picked.tell(E, { board: w.board, how: 'used', cards: [h] });
  const [c] = (await picked.tool(E)).cards;
  assert.equal(c.kind, 'webhook');
  assert.equal(c.run, undefined);
});

test('a cord gives both cards, several give each, and nothing says so', async () => {
  const w = boot(),
    cord = { from: w.a, out: 'video', to: w.b, in: 'video' };
  w.tell({ how: 'cord', cards: [w.a, w.b], cord });
  let r = await w.ask();
  assert.deepEqual(r.cord, cord);
  assert.equal(r.cards.length, 2);
  w.tell({ how: 'chosen', cards: [w.a, w.b] });
  r = await w.ask();
  assert.match(r.how, /chose/);
  assert.equal(r.cord, undefined);
  w.tell({});
  r = await w.ask();
  assert.equal(r.state, 'nothing');
  assert.equal(r.board.id, w.board);
  w.tell({ cards: ['p-gone'] });
  assert.match((await w.ask()).next, /gone/);
  w.tell({ board: 'b-gone', cards: ['p-gone'] });
  assert.equal((await w.ask()).state, 'nothing');
});

test('an old selection says how old, and saying the same again does not make it new', async () => {
  const w = boot();
  w.tell({ cards: [w.a] });
  w.later(700_000);
  w.tell({ cards: [w.a] });
  let r = await w.ask();
  assert.equal(r.seconds_ago, 700);
  assert.match(r.next, /old/);
  w.later(60_000);
  r = await w.ask();
  assert.equal(r.desk.in_view_now, false);
  assert.ok(r.desk.last_in_view);
});

test('a card that feedback reaches keeps its problem to the desk', async () => {
  const w = boot([{ state: 'idle', problem: 'About a ticket' }]);
  w.desk.privateCards = () => new Set([w.b]);
  w.tell({ cards: [w.b] });
  assert.ok(!JSON.stringify(await w.ask()).includes('ticket'));
});

test('what is not a selection is refused', () => {
  const w = boot();
  for (const b of [
    null,
    {},
    { board: '<b>' },
    { board: w.board },
    { board: w.board, cards: 'x' },
    { board: w.board, cards: [{}] },
    { board: w.board, how: 'constructor', cards: [] },
  ])
    assert.equal(w.picked.tell(E, b).status, 400);
});

test('over the web: the owner’s own page tells, and the MCP’s address asks', async (t) => {
  const w = await bootAuth(t, { env: { OWNER_EMAILS: E, SIGNIN_EMAILS: E, APP_HETU_EMAILS: E }, adminToken: ADMIN }),
    body = { board: 'desk', how: 'used', cards: [] };
  assert.equal((await w.call('/desk/api/picked', { method: 'POST', body, headers: { origin: w.base } })).status, 401);
  await w.call('/login?rd=/');
  assert.equal((await w.call('/desk/api/picked', { method: 'POST', body })).status, 403, 'not from another page');
  assert.equal(
    (await (await w.call('/desk/api/changes?quiet')).json()).pick,
    undefined,
    'a hidden tab that only looks after its boards isn’t asked',
  );
  assert.equal((await (await w.call('/desk/api/changes')).json()).pick, true);
  assert.equal((await w.call('/desk/api/picked', { method: 'POST', body, headers: { origin: w.base } })).status, 200);
  assert.equal((await (await w.call('/desk/api/changes')).json()).pick, undefined);
  const r = await (
    await fetch(`${w.base}/admin/desk`, {
      method: 'POST',
      headers: { authorization: `Bearer ${ADMIN}` },
      body: JSON.stringify({ tool: 'board_selected' }),
    })
  ).json();
  assert.equal(r.state, 'nothing');
});

test('someone who isn’t an owner is never asked, and can’t tell', async (t) => {
  const w = await bootAuth(t, { env: { OWNER_EMAILS: 'other@example.com', SIGNIN_EMAILS: E, APP_HETU_EMAILS: E } });
  await w.call('/login?rd=/');
  assert.equal((await (await w.call('/desk/api/changes')).json()).pick, undefined);
  assert.equal(
    (
      await w.call('/desk/api/picked', {
        method: 'POST',
        body: { board: 'desk', cards: [] },
        headers: { origin: w.base },
      })
    ).status,
    403,
  );
});
