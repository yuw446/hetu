// The pinned boards and the ones that run, at the top of the boards' bar (desk/boards/shelf.js): the rules, where they're kept, and what an agent does with them.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { MOST_PINS, makePins, pinnedTo } from '../../desk/boards/shelf-rules.js';
import { placeOf } from '../../desk/boards/shelf-carry.js';
import { makePinsKept } from '../../src/boards/pins-kept.js';
import { makeDesk } from '../../src/boards/desk.js';
import { makeMade } from '../../src/custom/made.js';
import { makeView } from '../../src/boards/view.js';

const E = 'fran@example.com';

test('a board is pinned last, before another, moved, or taken out', () => {
  assert.deepEqual(pinnedTo(['a', 'b'], { board: 'c', on: true }), ['a', 'b', 'c']);
  assert.deepEqual(pinnedTo(['a', 'b'], { board: 'c', on: true, before: 'b' }), ['a', 'c', 'b']);
  assert.deepEqual(pinnedTo(['a', 'b'], { board: 'a', on: true }), ['a', 'b'], 'one that’s there stays');
  assert.deepEqual(pinnedTo(['a', 'b'], { board: 'a', on: true, before: null }), ['b', 'a']);
  assert.deepEqual(pinnedTo(['a', 'b'], { board: 'a', on: false }), ['b']);
});

test('what’s pressed shows at once, and an older answer of the server doesn’t undo it', () => {
  const p = makePins(['a']);
  p.put({ board: 'b', on: true }, 10);
  assert.deepEqual(p.list(), ['a', 'b']);
  assert.equal(p.hear(['a'], 11), false, 'while it’s being saved');
  p.saved(['a', 'b'], 20);
  assert.equal(p.next(), null);
  assert.equal(p.hear(['a'], 15), false, 'asked before it was saved');
  assert.equal(p.hear(['b'], 21), true);
  assert.deepEqual(p.list(), ['b']);
  p.put({ board: 'c', on: true }, 30);
  p.saved(null, 31);
  assert.deepEqual(p.list(), ['b'], 'refused');
});

test('a row in hand takes the place whose middle it passed', () => {
  const spans = [0, 1, 2].map((i) => ({ from: i * 40, to: i * 40 + 38 }));
  assert.equal(placeOf(spans, 0, 10), 0);
  assert.equal(placeOf(spans, 0, 25), 1);
  assert.equal(placeOf(spans, 0, 80), 2);
  assert.equal(placeOf(spans, 2, -80), 0);
});

test('the account keeps them: only good ids, at most twelve, and without boards that are gone', () => {
  const db = new DatabaseSync(':memory:');
  makeDesk({ db });
  let there = Array.from({ length: 14 }, (_, i) => `b${i}`);
  const pins = makePinsKept(db, Date.now, () => there);
  assert.deepEqual(pins.of(E), {});
  for (const bad of [null, {}, { board: 'b1' }, { board: 'a b', on: true }, { board: 'b1', on: true, before: 3 }])
    assert.equal(pins.set(E, bad), 'bad', JSON.stringify(bad));
  for (let i = 0; i < MOST_PINS; i++) assert.equal(pins.set(E, { board: `b${i}`, on: true }), '');
  assert.equal(pins.set(E, { board: 'b12', on: true }), 'full');
  assert.equal(pins.set(E, { board: 'b3', on: true, before: 'b0' }), '', 'moving one needs no room');
  assert.equal(pins.list(E)[0], 'b3');
  assert.deepEqual(pins.of('other@example.com'), {});
  there = ['b1', 'b2'];
  assert.equal(pins.set(E, { board: 'b2', on: true, before: 'b1' }), '');
  assert.deepEqual(pins.list(E), ['b2', 'b1']);
});

test('an agent pins boards and sees which are pinned, and the desk keeps them', () => {
  const db = new DatabaseSync(':memory:'),
    desk = makeDesk({ db }),
    made = makeMade({ db, desk });
  desk.list(E);
  for (const [id, name] of [
    ['one', 'One'],
    ['two', 'Two'],
  ])
    assert.equal(desk.put(E, id, { name, position: 3, layout: { panes: [], cables: [] } }).status, 200);
  const pin = (a) => made.tool(E, 'board_pin', a);
  assert.equal(pin({}).status, 400);
  assert.deepEqual(pin({ board: 'One' }).all_pinned, [{ id: 'one', name: 'One' }]);
  assert.deepEqual(
    pin({ board: 'Two', before: 'One' }).all_pinned.map((x) => x.id),
    ['two', 'one'],
  );
  assert.equal(pin({ board: 'Two', before: 'Two' }).status, 400);
  assert.deepEqual(desk.settings(E).pins, ['two', 'one']);
  const marked = made.tool(E, 'board_get', {}).boards.filter((b) => b.pinned);
  assert.deepEqual(marked.map((b) => b.id).sort(), ['one', 'two']);
  assert.equal(pin({ board: 'Two', pinned: false }).pinned, false);
  assert.deepEqual(desk.settings(E).pins, ['one']);
});

test('board_view says which boards run in the background, as the open page has it', async () => {
  const db = new DatabaseSync(':memory:'),
    desk = makeDesk({ db }),
    made = makeMade({ db, desk }),
    view = makeView({ desk, made, wait: 30 }),
    board = desk.list(E)[0].id;
  desk.put(E, 'waves', { name: 'Waves', position: 3, layout: { panes: [], cables: [] } });
  const tell = (behind) => {
    view.heard(E); // a page is open
    const r = view.tool(E);
    view.tell(E, { board, level: 'cards', zoom: 100, page: { width: 900, height: 700 }, cards: [], behind });
    return r;
  };
  assert.deepEqual((await tell(['waves', 'gone', 7])).running_in_background, [{ id: 'waves', name: 'Waves' }]);
  assert.equal((await tell([])).running_in_background, undefined);
});
