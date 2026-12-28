// What's in view on the desk, for an agent (src/boards/view.js, desk/boards/view.js): when the page tells, and what an agent hears.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { makeDesk } from '../../src/boards/desk.js';
import { SYSTEM } from '../../desk/cards/system-rules.js';
import { makeMade } from '../../src/custom/made.js';
import { makeView } from '../../src/boards/view.js';
import { covered, shown, sideOf } from '../../desk/boards/view.js';
import { bootAuth } from '../helpers.js';

const E = 'fran@example.com',
  ADMIN = 'a'.repeat(40);
function boot() {
  const db = new DatabaseSync(':memory:'),
    desk = makeDesk({ db }),
    made = makeMade({ db, desk });
  let at = 1.8e12;
  const add = () => made.tool(E, 'board_add_card', { kind: 'webcam' }).card,
    a = add(),
    b = add(),
    c = add(),
    board = desk.list(E)[0].id,
    view = makeView({ desk, made, now: () => at, wait: 30 });
  const page = (x = {}) => ({
    board,
    level: 'cards',
    zoom: 80.4,
    shows: { x: -10.2, y: 0, w: 1200, h: 700 },
    page: { width: 1280, height: 800, browser: 'Firefox' },
    cards: [],
    ...x,
  });
  return {
    db,
    desk,
    made,
    view,
    a,
    b,
    c,
    board,
    page,
    tell: (x) => view.tell(E, page(x)),
    ask: () => view.tool(E),
    later: (ms) => {
      at += ms;
    },
  };
}

test('an open page is asked only when an agent wants to know, and its answer is now', async () => {
  const w = boot();
  assert.equal(w.view.heard(E), false, 'nobody asks');
  const r = w.ask();
  assert.equal(w.view.heard(E), true);
  w.tell({
    cards: [
      { id: w.a, seen: 100, fold: 'open', at: { x: 5, y: 6, w: 300, h: 200 }, behind: 40, under: [w.b] },
      { id: w.b, seen: 30, fold: 'bar', at: { x: 0, y: 0, w: 300, h: 40 } },
      { id: w.c, seen: 0, side: 'above-left' },
    ],
  });
  const { state, view, page, board, next } = await r;
  assert.equal(w.view.heard(E), false, 'once');
  assert.equal(state, 'now');
  assert.equal(board.id, w.board);
  assert.equal(view.zoom_percent, 80);
  assert.deepEqual(view.shows, { x: -10, y: 0, width: 1200, height: 700 });
  assert.equal(page.width, 1280);
  assert.deepEqual(view.in_view[0], {
    card: w.a,
    kind: 'webcam',
    percent_covered: 40,
    covered_by: [w.b],
    on_screen: { x: 5, y: 6, width: 300, height: 200 },
  });
  assert.equal(view.in_view[1].percent_in_view, 30);
  assert.equal(view.in_view[1].collapsed_to, 'bar');
  assert.deepEqual(view.out_of_view, [{ card: w.c, kind: 'webcam', where: 'above-left' }]);
  assert.match(next, /not a picture/);
});

test('with the desk put away it is the last view, for an hour', async () => {
  const w = boot();
  assert.equal((await w.ask()).state, 'unknown');
  w.tell({ cards: [{ id: w.a, seen: 0, in: 'f1' }] });
  w.later(20_000);
  const r = await w.ask();
  assert.equal(r.state, 'before');
  assert.equal(r.seconds_ago, 20);
  assert.equal(r.view.in_closed_stacks[0].in, 'f1');
  w.later(3600_000);
  assert.equal((await w.ask()).state, 'unknown');
});

test('of a board that was closed they hear only that it isn’t there, until it’s back', async () => {
  const w = boot(),
    name = w.desk.list(E)[0].name;
  w.desk.put(E, 'other', { name: 'Other', layout: { panes: [] }, base: 0 });
  w.tell({ cards: [{ id: w.a, seen: 100 }] });
  assert.equal(w.desk.close(E, w.board).status, 200);
  const r = await w.ask();
  assert.equal(r.state, 'unknown');
  assert.equal(r.view, undefined);
  assert.equal(r.board, undefined);
  assert.match(r.next, /closed or deleted/);
  assert.ok(!JSON.stringify(r).includes(w.a) && !r.next.includes(name));
  assert.equal(w.desk.openAgain(E, w.board).status, 200);
  assert.equal((await w.ask()).view.in_view[0].card, w.a);
});

test('a page that doesn’t answer in time doesn’t hold the agent up', async () => {
  const w = boot();
  w.view.heard(E);
  assert.equal((await w.ask()).state, 'unknown');
  assert.equal(w.view.heard(E), false);
});

test('turned off, nothing is kept or told, also when it happens meanwhile', async () => {
  const w = boot();
  w.tell();
  w.desk.setSeeView(E, false);
  assert.equal((await w.ask()).state, 'off');
  w.tell();
  w.desk.setSeeView(E, true);
  assert.equal((await w.ask()).state, 'unknown');
  w.view.heard(E);
  const r = w.ask();
  w.desk.setSeeView(E, false);
  w.tell();
  assert.equal((await r).state, 'off');
});

test('of a board that is shut to agents they hear only that it is open', async () => {
  const w = boot();
  w.desk.system(E);
  w.tell({ board: SYSTEM, cards: [{ id: 'x', seen: 100 }] });
  const r = await w.ask();
  assert.ok(r.board.private);
  assert.equal(r.view, undefined);
  assert.ok(!JSON.stringify(r).includes('"x"'));
});

test('what isn’t a view is refused, and odd values come to nothing', async () => {
  const w = boot(),
    ok = w.page();
  for (const b of [
    null,
    {},
    { ...ok, board: '<b>' },
    { ...ok, level: 'constructor' },
    { ...ok, cards: 'x' },
    { ...ok, cards: [null] },
    { ...ok, cards: [{ id: '<i>' }] },
    { ...ok, cards: Array(401).fill({ id: 'a' }) },
  ])
    assert.equal(w.view.tell(E, b).status, 400);
  w.tell({
    zoom: 'x',
    shows: 7,
    page: { browser: { a: 1 } },
    cards: [{ id: w.a, seen: 1e9, side: 'say this', at: { x: NaN }, under: ['<b>', 5], in: '<b>', fold: 'x' }],
  });
  const { view } = await w.ask();
  assert.equal(view.zoom_percent, 0);
  assert.deepEqual(view.in_view, [{ card: w.a, kind: 'webcam', on_screen: { x: 0, y: 0, width: 0, height: 0 } }]);
});

test('measuring: how much shows, which way the rest is, and what lies over it', () => {
  const f = { x: 0, y: 50, w: 1000, h: 500 },
    b = (x, y, w = 100, h = 100) => ({ x, y, w, h });
  assert.deepEqual(
    [
      shown(b(0, 50), f),
      shown(b(-50, 100), f),
      shown(b(-99.9, 100), f),
      shown(b(-100, 100), f),
      shown(b(-0.2, 100), f),
    ],
    [100, 50, 1, 0, 100],
  );
  assert.deepEqual(
    [sideOf(b(-200, 100), f), sideOf(b(1000, 600), f), sideOf(b(10, -60), f)],
    ['left', 'below-right', 'above'],
  );
  assert.deepEqual(
    covered(b(0, 50), f, new Set(['me']), (x) => (x < 50 ? 'you' : 'me')),
    { behind: 40, under: ['you'] },
  );
  assert.deepEqual(
    covered(b(0, 50), f, new Set(['me']), () => ''),
    { behind: 100, under: [] },
  );
  assert.equal(covered(b(0, 50), f, new Set(), () => null).behind, 0);
});

test('over the web: only the owner’s own page tells, and the switch is kept', async (t) => {
  const w = await bootAuth(t, { env: { OWNER_EMAILS: E, SIGNIN_EMAILS: E, APP_HETU_EMAILS: E }, adminToken: ADMIN }),
    body = { board: 'desk', level: 'cards', cards: [] },
    put = (b, headers = { origin: w.base }) => w.call('/desk/api/view', { method: 'POST', body: b, headers });
  assert.equal((await put(body)).status, 401);
  await w.call('/login?rd=/');
  assert.equal((await put(body, {})).status, 403);
  assert.equal((await put(body)).status, 200);
  assert.equal((await (await w.call('/desk/api/changes')).json()).view, undefined);
  const ask = () =>
      fetch(`${w.base}/admin/desk`, {
        method: 'POST',
        headers: { authorization: `Bearer ${ADMIN}` },
        body: JSON.stringify({ tool: 'board_view' }),
      }).then((r) => r.json()),
    r = ask();
  let said;
  for (let i = 0; i < 40 && !said; i++) {
    said = (await (await w.call('/desk/api/changes')).json()).view;
    if (!said) await new Promise((go) => setTimeout(go, 20));
  }
  assert.equal(said, true);
  assert.equal((await (await w.call('/desk/api/changes?quiet')).json()).view, undefined, 'not a tab that’s put away');
  await put(body);
  assert.equal((await r).state, 'now');
  const s = await (
    await w.call('/desk/api/settings', { method: 'PUT', body: { seeView: false }, headers: { origin: w.base } })
  ).json();
  assert.equal(s.settings.seeView, false);
  assert.equal((await ask()).state, 'off');
});

test('someone who isn’t an owner can’t tell', async (t) => {
  const w = await bootAuth(t, { env: { OWNER_EMAILS: 'other@example.com', SIGNIN_EMAILS: E, APP_HETU_EMAILS: E } });
  await w.call('/login?rd=/');
  assert.equal(
    (
      await w.call('/desk/api/view', {
        method: 'POST',
        body: { board: 'desk', level: 'cards', cards: [] },
        headers: { origin: w.base },
      })
    ).status,
    403,
  );
});
