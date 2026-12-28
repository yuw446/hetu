// All of a person's boards together hold so much and no more (MAX_DESK_BYTES), however a board comes or grows. The server reads them into its memory at once.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { makeDesk } from '../../src/boards/desk.js';
import { makeMade } from '../../src/custom/made.js';
import { makeMoves } from '../../src/boards/moves.js';
import { makePatches } from '../../src/cards/patches.js';
import { makeBoardFiles } from '../../src/boards/boardfile.js';
import { makeOurs } from '../../src/boards/ours.js';
import { bytesOf } from '../../desk/boards/grow-rules.js';
import { MAX_DESK_BYTES, migrate } from '../../desk/boards/layout.js';
import { OPEN_ENV, bootAuth } from '../helpers.js';

const E = 'marigold@example.com',
  FULL = /hold as much as they can/;
/** n cards that take room, 40 of them about 27 KB. about: what fills them. */
const cards = (id, n, about = 'word '.repeat(40)) =>
  Array.from({ length: n }, (_, i) => ({
    id: `p-${id}-${i}`,
    app: 'made',
    made: '0123456789abcdef',
    x: i * 24,
    y: 0,
    w: 240,
    h: 240,
    ports: { in: ['a', 'b', 'c', 'd'].map((name) => ({ name, type: 'text', label: name, about })), out: [] },
  }));
const layoutOf = (panes) => migrate({ panes, deck: panes.map((p) => p.id), cables: [] });
const size = (db) => db.prepare('SELECT SUM(octet_length(layout)) AS n FROM desk_boards WHERE email = ?').get(E).n;

function boot() {
  const clock = { at: Date.UTC(2026, 11, 26) },
    db = new DatabaseSync(':memory:'),
    desk = makeDesk({ db, now: () => clock.at }),
    made = makeMade({ db, desk });
  desk.list(E);
  const files = makeBoardFiles({ db, desk, made, patches: makePatches({ db, desk }) }),
    on = (id) => desk.list(E).find((b) => b.id === id);
  /** Fill the desk, so that not even a card more fits. */
  const fill = () => {
    for (const n of [40, 1])
      for (let i = 0; ; i++) {
        const r = desk.put(E, `full-${n}-${i}`, {
          name: `Full ${n} ${i}`,
          position: 1,
          layout: layoutOf(cards(`${n}-${i}`, n)),
        });
        if (r.status !== 200) {
          assert.deepEqual([r.status, FULL.test(r.error)], [413, true]);
          break;
        }
      }
    assert.ok(size(db) <= MAX_DESK_BYTES && size(db) > MAX_DESK_BYTES - 3000);
  };
  return { clock, db, desk, made, files, on, fill, ours: makeOurs({ db, desk, made, files }) };
}

test('a new board and a save that makes one bigger are refused; someone else’s boards don’t count', () => {
  const { db, desk, on, fill } = boot();
  fill();
  const was = size(db),
    b = on('desk');
  assert.equal(desk.put(E, 'new', { name: 'New', layout: layoutOf(cards('new', 5)) }).status, 413);
  assert.equal(on('new'), undefined);
  assert.equal(desk.put(E, 'desk', { ...b, layout: layoutOf(cards('more', 5)) }).status, 413);
  assert.deepEqual([on('desk'), size(db)], [b, was], 'as it was');
  assert.equal(desk.put('friend@example.com', 'new', { name: 'New', layout: layoutOf(cards('new', 5)) }).status, 200);
});

test('a save that makes a board smaller, or no bigger, always goes through, also above the limit', () => {
  const { db, desk, on, fill } = boot();
  fill();
  // From before there was a limit
  const add = db.prepare(
    "INSERT INTO desk_boards (email, id, name, position, layout, ai, version, updated_at) VALUES (?, ?, 'Old', 9, ?, '', 1, 1)",
  );
  for (let i = 0; i < 5; i++) add.run(E, `old-${i}`, JSON.stringify(layoutOf(cards(`old-${i}`, 40))));
  assert.ok(size(db) > MAX_DESK_BYTES + 3 * 40_000);
  const b = on('old-0');
  assert.equal(desk.put(E, 'old-0', { ...b, name: 'Renamed' }).status, 200);
  const less = { ...on('old-0'), layout: layoutOf(b.layout.panes.slice(1)) };
  assert.equal(desk.put(E, 'old-0', less).status, 200);
  assert.equal(on('old-0').layout.panes.length, 39);
  assert.equal(desk.put(E, 'old-0', { ...on('old-0'), layout: b.layout }).status, 413, 'but it can’t grow again');
  assert.equal(desk.remove(E, 'old-1').status, 200);
});

test('it’s counted in bytes, so letters that take more room count for more', () => {
  const { db, desk } = boot();
  let i = 0;
  while (
    desk.put(E, `b${i}`, { name: 'b', position: i, layout: layoutOf(cards(i, 40, '河图'.repeat(90))) }).status === 200
  )
    i++;
  assert.ok(size(db) <= MAX_DESK_BYTES);
  assert.ok(i < MAX_DESK_BYTES / bytesOf(null), `${i} boards`);
});

test('an agent’s new board, and its new card, are refused with why', async () => {
  const { desk, made, fill } = boot();
  fill();
  assert.match(desk.make(E, 'Its board', layoutOf(cards('its', 5)), 'Claude').error, FULL);
  assert.equal(desk.change(E, 'desk', (l) => void l.panes.push(...cards('its', 5))).status, 413);
  let said = '';
  for (let i = 0; i < 40 && !said; i++) {
    const r = await Promise.resolve(made.tool(E, 'board_add_card', { kind: 'slider', board: 'desk' })).catch((e) => e);
    if (r.status !== undefined && r.status !== 200) said = r.message;
  }
  assert.match(said, FULL);
});

test('a board from a file, and one that comes with Hetu, leave nothing behind when there’s no room', async () => {
  const { db, desk, made, ours, fill } = boot();
  fill();
  const was = [size(db), desk.list(E).length, made.list(E).length],
    r = await ours.open(E, 'music');
  assert.notEqual(r.status, 200);
  assert.match(r.error, FULL);
  assert.deepEqual([size(db), desk.list(E).length, made.list(E).length], was);
});

test('a closed board comes back once there’s room, and is kept until then', async () => {
  const { desk, ours, fill } = boot(),
    { board } = await ours.open(E, 'music');
  assert.equal(desk.close(E, board.id).status, 200);
  fill();
  const no = desk.openAgain(E, board.id);
  assert.deepEqual([no.status, FULL.test(no.error)], [413, true]);
  desk.remove(E, 'full-40-0');
  assert.equal(desk.openAgain(E, board.id).status, 200);
});

test('going back to a bigger version is refused, and the board stays as it is', () => {
  const { clock, desk, on, fill } = boot(),
    sliders = Array.from({ length: 35 }, (_, i) => ({ id: `s-${i}`, app: 'slider', x: i * 24, y: 0, w: 240, h: 96 }));
  clock.at += 3600_000;
  desk.put(E, 'desk', { ...on('desk'), layout: layoutOf(sliders) });
  const n = desk.history.list(E, 'desk').versions[0].n;
  clock.at += 3600_000;
  desk.put(E, 'desk', { ...on('desk'), layout: layoutOf([]) }, 'claude');
  fill();
  const r = desk.goBack(E, 'desk', n);
  assert.deepEqual([r.status, FULL.test(r.error), on('desk').layout.panes.length], [413, true, 0]);
  desk.remove(E, 'full-40-0');
  assert.equal(desk.goBack(E, 'desk', n).status, 200);
  assert.equal(on('desk').layout.panes.length, 35);
});

test('cards can move between boards on a full desk, since that takes no more room; a new board for them has to fit', () => {
  const { db, desk, made, on, fill } = boot();
  fill();
  const { move } = makeMoves({ db, desk, made }),
    from = on('full-40-0'),
    to = on('desk'),
    some = from.layout.panes.slice(0, 20).map((p) => p.id),
    was = size(db);
  const r = move(E, { board: from.id, version: from.version, cards: some, to: to.id, toVersion: to.version });
  assert.equal(r.status, 200, r.error);
  assert.deepEqual([on('desk').layout.panes.length, on(from.id).layout.panes.length], [20, 20]);
  assert.ok(size(db) - was < 500);
  // Above the limit already, a new board can't come, and the cards stay
  db.prepare('UPDATE desk_boards SET layout = ? WHERE email = ? AND id = ?').run(
    JSON.stringify(layoutOf(cards('grown', 40))),
    E,
    'full-1-0',
  );
  const b = on(from.id),
    no = move(E, { board: b.id, version: b.version, cards: [b.layout.panes[0].id], name: 'New' });
  assert.deepEqual([no.status, on(from.id).layout.panes.length], [413, 20]);
});

test('over the network, as a page saves and as boards changed offline come back: 413 with why', async (t) => {
  const w = await bootAuth(t, { env: OPEN_ENV, dev: 'fran@example.com' });
  await w.call('/login?rd=/');
  await w.call('/desk/api/state');
  const put = (id, n) =>
    w.call(`/desk/api/boards/${id}`, {
      method: 'PUT',
      headers: { origin: w.base },
      body: { name: id, layout: layoutOf(cards(id, n)) },
    });
  let r,
    i = 0;
  do r = await put(`b${i}`, 40);
  while (r.status === 200 && ++i < 200);
  assert.equal(r.status, 413);
  assert.match((await r.json()).error, FULL);
  const { boards } = await (await w.call('/desk/api/state')).json();
  assert.ok(!boards.some((b) => b.id === `b${i}`));
});
