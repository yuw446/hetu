import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { makeDesk } from '../../src/boards/desk.js';
import { makeRecords } from '../../src/cards/records.js';
import { ASKS, KITCHEN, TRY, makeWelcome, welcomeLayout } from '../../src/boards/welcome.js';
import { MAX_BOARDS, migrate } from '../../desk/boards/layout.js';
import { refusal, plugged } from '../../desk/cords/patch.js';
import { pagesFor } from '../../desk/boards/welcome.js';
import { bootAuth } from '../helpers.js';

const E = 'new@example.com';
function boot() {
  const db = new DatabaseSync(':memory:'),
    desk = makeDesk({ db }),
    records = makeRecords({ db, desk });
  return { db, desk, records, welcome: makeWelcome({ db, desk, records }) };
}
const names = (desk) => desk.list(E).map((b) => b.name),
  withGuide = (b) => b.layout.panes.some((p) => p.app === 'guide');

test('someone new gets the board once, in front of an empty one of their own', () => {
  const { desk, records, welcome } = boot(),
    id = welcome.first('New@Example.com');
  const [first, own] = desk.list(E);
  assert.deepEqual([first.id, first.name, own.id, own.layout.panes.length], [id, 'Welcome', 'desk', 0]);
  const list = records.read(E, first.layout.panes.find((p) => p.app === 'records').id);
  assert.deepEqual(
    list.columns.map((c) => [c.name, c.kind]),
    [
      ['Try', 'text'],
      ['Done', 'tick'],
    ],
  );
  assert.deepEqual(
    list.rows.map((r) => [r.vals['f-name'], r.vals['f-done']]),
    TRY.map((t) => [t, false]),
  );
  assert.equal(welcome.first(E), '');
  assert.equal(desk.remove(E, id).status, 200);
  assert.equal(welcome.first(E), '', 'deleted, it stays away');
  assert.deepEqual(names(desk), ['Desk']);
});
test('a desk someone has used gets nothing by itself; one only looked at does', () => {
  const a = boot(),
    b = a.desk.list(E)[0];
  a.desk.put(E, b.id, { ...b, layout: { panes: [{ id: 'p-1', app: 'slider' }] } });
  assert.equal(a.welcome.first(E), '');
  assert.deepEqual(names(a.desk), ['Desk']);
  const two = boot();
  two.desk.list(E);
  assert.ok(two.welcome.first(E));
  assert.deepEqual(names(two.desk), ['Welcome', 'Desk']);
});
test('with AI, two Semantic cards wait on it, with their list and their prompts, and nothing runs', () => {
  const { db, desk, records } = boot(),
    saved = new Map(),
    welcome = makeWelcome({ db, desk, records, ai: { save: (e, card, { ask }) => saved.set(card, ask) } });
  welcome.first(E);
  const { panes, cables } = desk.list(E)[0].layout,
    cards = panes.filter((p) => p.app === 'ai'),
    list = panes.find((p) => p.title === 'In my kitchen');
  assert.deepEqual(
    cards.map((p) => saved.get(p.id)),
    ASKS,
  );
  assert.deepEqual(
    cards.map((p) => p.title),
    ASKS.map((a) => a.split('\n')[0]),
  );
  assert.ok(cards.every((p) => p.title.length <= 48));
  assert.deepEqual(
    records.read(E, list.id).rows.map((r) => r.vals['f-name']),
    KITCHEN,
  );
  assert.deepEqual(
    cables.slice(3).map((c) => [c.from, c.to]),
    [
      [list.id, cards[0].id],
      [cards[0].id, cards[1].id],
    ],
  );
  const plain = boot();
  plain.welcome.first(E);
  assert.ok(!plain.desk.list(E)[0].layout.panes.some((p) => p.app === 'ai'), 'without AI, not a chain that can’t run');
});
test('asked for, it opens the one that’s there, or makes a new one after the others', () => {
  const { desk, records, welcome } = boot(),
    id = welcome.first(E);
  assert.equal(welcome.show(E).board.id, id);
  desk.remove(E, id);
  const again = welcome.show(E).board;
  assert.notEqual(again.id, id);
  assert.ok(withGuide(again));
  assert.deepEqual(names(desk), ['Desk', 'Welcome']);
  assert.equal(records.read(E, again.layout.panes.find((p) => p.app === 'records').id).rows.length, TRY.length);
  desk.remove(E, again.id);
  for (let i = 1; i < MAX_BOARDS; i++) desk.put(E, `b-${i}`, { name: 'x', position: i, layout: {} });
  assert.equal(welcome.show(E).status, 400);
});
test('its cards are ones everyone can use, its cords fit, and nothing on it is on', () => {
  const { layout } = welcomeLayout();
  assert.deepEqual(migrate(layout), layout, 'saved as it is');
  let l = { ...layout, cables: [] };
  for (const c of layout.cables) {
    assert.equal(refusal(l, c), '');
    l = { ...l, cables: plugged(l, c) };
  }
  assert.equal(l.cables.length, 5);
  assert.equal(welcomeLayout({ chain: false }).layout.cables.length, 3);
  for (const p of layout.panes) {
    assert.ok(['guide', 'camera', 'slider', 'wave', 'filter', 'capture', 'records', 'ai'].includes(p.app));
    assert.equal(p.on, undefined);
  }
  const hit = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
  const all = welcomeLayout({ terms: true }).layout.panes;
  assert.deepEqual(all.map((p) => p.app).filter((a) => a === 'terms').length, 1);
  assert.ok(!layout.panes.some((p) => p.app === 'terms'), 'no card while there’s no notice');
  all.forEach((a, i) => all.slice(i + 1).forEach((b) => assert.ok(!hit(a, b), `${a.app} is on ${b.app}`)));
});
test('the guide says the same pages on a phone, in its own words', () => {
  assert.deepEqual(
    pagesFor(true).map((p) => p.title),
    pagesFor(false).map((p) => p.title),
  );
  assert.equal(pagesFor(false, false).length, pagesFor(false).length - 1, 'no page on AI without it');
  const mac = (phone) =>
    pagesFor(phone, true, true, true).filter((p) => !pagesFor(phone).some((x) => x.title === p.title));
  assert.deepEqual(
    [mac(false).length, mac(true).length],
    [2, 2],
    'a page on the client and one on connecting an AI, for who can have them',
  );
  for (const phone of [false, true]) {
    assert.match(mac(phone)[0].text.join(' '), /Hetu Client/);
    assert.doesNotMatch(JSON.stringify(pagesFor(phone)), /Mac|next page|Trust/);
  }
  assert.doesNotMatch(JSON.stringify(pagesFor(true, true, true, true)), /Drag|Double-click|Delete/);
});
test('signed in for the first time, the desk comes with it, and the menu asks for it from the desk page only', async (t) => {
  const a = await bootAuth(t, { records: true, welcome: true });
  await a.call('/login?rd=/');
  const state = async () => (await a.call('/desk/api/state')).json(),
    s = await state();
  assert.deepEqual([s.boards.map((b) => b.name), s.welcome], [['Welcome', 'Desk'], s.boards[0].id]);
  assert.equal((await state()).welcome, undefined);
  assert.equal((await a.call('/desk/api/welcome', { method: 'POST' })).status, 403);
  const r = await a.call('/desk/api/welcome', { method: 'POST', headers: { origin: a.base } });
  assert.equal((await r.json()).board.id, s.welcome);
});
