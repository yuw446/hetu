import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { gzipSync } from 'node:zlib';
import { DatabaseSync } from 'node:sqlite';
import { makeDesk } from '../../src/boards/desk.js';
import { makeMade } from '../../src/custom/made.js';
import { makeParts } from '../../src/custom/made-parts.js';
import { MOST } from '../../src/custom/card-saves.js';
import { MB, READS, SAVES } from '../../desk/custom/room.js';
import { MAX_TEXT } from '../../desk/cords/patch.js';
import { kindsIn } from '../../src/people/allowance.js';
import fs from 'node:fs';

const E = 'fran@example.com',
  KEY = '0123456789abcdef';
function boot(more = {}) {
  const db = new DatabaseSync(':memory:'),
    clock = { at: Date.UTC(2026, 11, 26) },
    now = () => clock.at,
    desk = makeDesk({ db, now }),
    made = makeMade({ db, desk, now, ...more }),
    a = made.tool(E, 'artifact_make', { name: 'Fonts', code: '<p>1</p>', outlets: [{ name: 'font', type: 'text' }] });
  assert.equal(a.status, 200, a.message);
  const save = (value, card = a.card) =>
    made.keep(E, card, { state: JSON.stringify(value), by: 'you', version: 1, turn: made.turnOf(E, card) });
  return { db, clock, made, a, save };
}

test('the limits agree where they are written twice', () => {
  assert.equal(SAVES, MAX_TEXT, 'a card gives out as much as a cord carries');
  const frame = fs.readFileSync(new URL('../../desk/custom/made-frame.js', import.meta.url), 'utf8');
  assert.equal(Number(/const MAX = ([\d_]+);/.exec(frame)[1].replaceAll('_', '')), SAVES);
});

test('a card saves and gives out up to 200,000 characters, and an agent is told how it begins', () => {
  const b = boot(),
    long = 'x'.repeat(SAVES - 2);
  assert.equal(b.save(long).status, 200);
  assert.equal(b.save(long + 'x').status, 400);
  assert.equal(b.made.keep(E, b.a.card, { out: { name: 'font', text: 'y'.repeat(SAVES) } }).status, 200);
  assert.equal(b.made.card(E, b.a.card).state, long);
  assert.equal(b.made.outsOf(E, b.a.card).font.length, READS, 'an AI reads the beginning');
  const got = b.made.tool(E, 'artifact_get', { artifact: b.a.artifact, for: 'look' }).cards[0];
  assert.equal(got.state, null);
  assert.equal(got.state_begins.length, READS);
  assert.equal(got.state_characters, SAVES);
  assert.deepEqual(got.outs_characters, { font: SAVES });
  assert.ok(JSON.stringify(got).length < 3 * READS);
  assert.match(b.made.tool(E, 'artifact_show', { card: b.a.card }).message, /more than a card in a chat/);
});

test('a card in a chat still saves 16,000', () => {
  const b = boot(),
    view = b.made.tool(E, 'artifact_show', { artifact: b.a.artifact }).view;
  assert.ok(view);
  assert.equal(b.save('x'.repeat(READS - 2), view).status, 200);
  assert.equal(b.save('x'.repeat(READS), view).status, 400);
});

test('without room a large save is refused only when it grows', () => {
  let no = '';
  const b = boot({ full: () => no });
  assert.equal(b.save('x'.repeat(50_000)).status, 200);
  no = 'Full.';
  const r = b.save('x'.repeat(50_001));
  assert.deepEqual([r.status, r.error], [413, 'Full.']);
  assert.equal(b.made.card(E, b.a.card).state.length, 50_000, 'what was there stays');
  assert.equal(b.save('x'.repeat(40_000)).status, 200);
  assert.equal(b.save('small').status, 200);
});

test('without room a large text a card gives out is refused only when it grows', () => {
  let no = '';
  const b = boot({ full: () => no }),
    out = (n) => b.made.keep(E, b.a.card, { out: { name: 'font', text: '字'.repeat(n) } }).status;
  assert.equal(out(50_000), 200);
  no = 'Full.';
  assert.deepEqual([out(50_001), out(50_000), out(40_000), out(100)], [413, 200, 200, 200]);
  assert.equal(b.made.outsOf(E, b.a.card).font.length, 100);
});

test('large older saves are fewer, and the newest of before and back stay', () => {
  const b = boot(),
    noise = () => crypto.randomBytes(75_000).toString('base64');
  b.save(noise());
  for (let i = 0; i < 2; i++)
    b.made.keep(E, b.a.card, { state: JSON.stringify(noise()), by: 'itself', version: 1, turn: 0 });
  const r = b.made.tool(E, 'artifact_update', { artifact: b.a.artifact, code: '<p>2</p>', from_version: 1 });
  assert.equal(r.status, 200, r.message);
  for (let i = 0; i < 40; i++) {
    b.clock.at += 3 * 60_000;
    assert.equal(b.save(noise()).status, 200);
  }
  const rows = b.db.prepare('SELECT n, by, size FROM desk_made_data ORDER BY n').all();
  assert.ok(rows.reduce((n, x) => n + x.size, 0) <= MOST + 2 * 76_000);
  assert.ok(rows.length > 10 && rows.length < 30, String(rows.length));
  assert.equal(rows.filter((x) => x.by === 'before').length, 1);
  assert.equal(b.made.savesOf(E, b.a.card).saves[0].now, true);
});

test('parts of a save come together in any order, each person’s apart', async () => {
  const p = makeParts(),
    gz = gzipSync(JSON.stringify({ state: '"hello"' })),
    half = [gz.subarray(0, 9), gz.subarray(9)];
  assert.deepEqual(await p.take(E, KEY, 1, 2, half[1]), { status: 200, more: true });
  assert.deepEqual(await p.take('ann@example.com', KEY, 0, 2, half[0]), { status: 200, more: true });
  assert.deepEqual(await p.take(E, KEY, 0, 2, half[0]), { status: 200, body: { state: '"hello"' } });
});

test('parts that are wrong, late, too many or too large are refused', async () => {
  let t = 0;
  const p = makeParts({ now: () => t });
  for (const [k, n, of] of [
    ['x', 0, 1],
    [KEY, 2, 2],
    [KEY, 0, 21],
    [KEY, NaN, 2],
    [KEY, 0.5, 2],
    [KEY, -1, 2],
  ])
    assert.equal((await p.take(E, k, n, of, Buffer.from('a'))).status, 400);
  assert.equal((await p.take(E, KEY, 0, 1, Buffer.from('not packed'))).status, 400);
  assert.equal((await p.take(E, KEY, 0, 1, gzipSync(Buffer.alloc(3_000_000)))).status, 413, 'a bomb');
  const gz = gzipSync('{}');
  await p.take(E, KEY, 0, 2, gz.subarray(0, 5));
  t = 61_000;
  assert.deepEqual(await p.take(E, KEY, 1, 2, gz.subarray(5)), { status: 200, more: true }, 'the first has gone');
  // Three wait at once: a fourth takes the place of the oldest.
  const q = makeParts(),
    key = (i) => String(i).repeat(16);
  for (const i of [1, 2, 3, 4]) await q.take(E, key(i), 0, 2, gz.subarray(0, 5));
  assert.equal((await q.take(E, key(1), 1, 2, gz.subarray(5))).more, true);
  assert.deepEqual((await q.take(E, key(4), 1, 2, gz.subarray(5))).body, {});
});

// ---------- the room a card asks for (made-room.js) ----------
const piece = (name, value) => ({ name, value: JSON.stringify(value) });
test('nothing goes into a card’s room before a yes, and then as much as was given', async () => {
  const b = boot(),
    { room } = b.made,
    { card } = b.a;
  assert.equal((await room.set(E, card, piece('one', 1))).status, 403);
  for (const mb of [0, 21, 1.5, '5', undefined]) assert.equal(room.give(E, card, mb, b.a.artifact).status, 400);
  assert.equal(room.give(E, 'nobody', 5, b.a.artifact).status, 404);
  const { status, most, used, n } = room.give(E, card, 1, b.a.artifact);
  assert.deepEqual([status, most, used, n], [200, MB, 0, 0]);
  const long = 'x'.repeat(SAVES - 2);
  for (let i = 0; i < 4; i++) assert.equal((await room.set(E, card, piece(`p${i}`, long))).status, 200);
  const no = await room.set(E, card, piece('p4', long));
  assert.deepEqual([no.status, no.error], [413, 'This card’s 1 MB are full.']);
  assert.equal((await room.set(E, card, piece('p3', 'small'))).status, 200, 'in place of a larger one');
  assert.equal((await room.set(E, card, piece('p4', long))).status, 200);
  assert.equal((await room.set(E, card, piece('p5', `${long}x`))).status, 413);
  assert.equal(JSON.parse((await room.get(E, card, 'p4')).value), long);
  assert.equal((await room.get(E, card, 'none')).value, null);
  assert.deepEqual(
    room.list(E, card).pieces.map((x) => x.name),
    ['p0', 'p1', 'p2', 'p3', 'p4'],
  );
  for (const name of ['', '<b>', 'a\nb', 'x'.repeat(101), 7])
    assert.equal((await room.set(E, card, piece(name, 1))).status, 400);
  assert.equal((await room.set(E, card, piece('字 1.a/b:c-d_é', 1))).status, 200);
  assert.equal((await room.get('other@example.com', card, 'p4')).status, 404, 'it’s nobody else’s');
});

test('two pieces that come at once don’t go over what was given', async () => {
  const b = boot(),
    { room } = b.made;
  room.give(E, b.a.card, 1, b.a.artifact);
  const all = await Promise.all(
    Array.from({ length: 8 }, (_, i) => room.set(E, b.a.card, piece(`p${i}`, 'x'.repeat(190_000)))),
  );
  assert.equal(all.filter((r) => r.status === 200).length, 5);
  assert.ok(room.about(E, b.a.card).used <= MB);
});

test('taking the room back deletes nothing and lets nothing new in', async () => {
  const b = boot(),
    { room } = b.made,
    { card } = b.a;
  room.give(E, card, 2, b.a.artifact);
  await room.set(E, card, piece('one', 'kept'));
  assert.equal(room.end(E, card).most, 0);
  assert.equal((await room.set(E, card, piece('two', 1))).status, 403);
  assert.equal((await room.get(E, card, 'one')).value, '"kept"');
  assert.equal(room.drop(E, card, 'one').n, 0);
});

test('new code keeps the room, and code from a file, another artifact or taking back its code end it', async () => {
  const b = boot(),
    { room } = b.made,
    { card, artifact } = b.a;
  room.give(E, card, 2, b.a.artifact);
  await room.set(E, card, piece('one', 'kept'));
  assert.equal(b.made.tool(E, 'artifact_update', { artifact, code: '<p>2</p>', from_version: 1 }).status, 200);
  assert.equal(room.about(E, card).most, 2 * MB);
  const strange = b.made.takeIn(E, { name: 'Strange', code: '<p>theirs</p>', hosts: [], inlets: [] });
  assert.ok(strange.artifact);
  assert.equal(b.made.tool(E, 'artifact_update', { artifact, code: '<p>theirs</p>', from_version: 2 }).status, 200);
  assert.ok(b.made.get(E, artifact).held);
  assert.equal(room.about(E, card).most, 0);
  assert.equal((await room.get(E, card, 'one')).value, '"kept"');
  // Another artifact on the same card reads nothing of it.
  b.db.prepare('UPDATE desk_made_rooms SET made = ?').run('other');
  assert.equal((await room.get(E, card, 'one')).value, null);
  room.give(E, card, 1, b.a.artifact);
  assert.equal(room.about(E, card).n, 0);
});

test('what’s in it counts as its person’s, and goes with the card', async () => {
  let no = '';
  const b = boot({ full: () => no }),
    { room } = b.made,
    { card } = b.a,
    rows = () => b.db.prepare('SELECT COUNT(*) AS n FROM desk_made_store').get().n;
  room.give(E, card, 5, b.a.artifact);
  await room.set(E, card, piece('one', crypto.randomBytes(9000).toString('base64')));
  const kind = kindsIn(b.db, E).find((k) => k.id === 'card-room');
  assert.ok(kind.n === 1 && kind.bytes > 8000, JSON.stringify(kind));
  no = 'Full.';
  assert.deepEqual((({ status, error }) => [status, error])(await room.set(E, card, piece('two', 'x'))), [
    413,
    'Full.',
  ]);
  b.made.forget(E, card, false);
  assert.equal(rows(), 1, 'deleting older saves leaves it');
  b.made.forget(E, card, true);
  assert.equal(rows(), 0);
  assert.equal(room.about(E, card).most, 5 * MB, 'what they gave stays');
  no = '';
  await room.set(E, card, piece('one', 1));
  b.made.dropOlder(E, [card]);
  assert.equal(rows(), 0);
  assert.equal(room.about(E, card).most, 0);
  room.give(E, card, 5, b.a.artifact);
  await room.set(E, card, piece('one', 1));
  b.made.remove(E, b.a.artifact);
  assert.equal(rows(), 0);
});

test('no tool of an agent’s tells of a card’s room', async () => {
  const b = boot();
  b.made.room.give(E, b.a.card, 5, b.a.artifact);
  await b.made.room.set(E, b.a.card, piece('secret name', 'secret words'));
  for (const [tool, args] of [
    ['artifact_get', { artifact: b.a.artifact, for: 'look' }],
    ['artifact_list', {}],
  ])
    assert.doesNotMatch(JSON.stringify(b.made.tool(E, tool, args)), /secret/);
});

test('the yes is for the artifact that asked, and ends for a closed card too when other code comes in', async () => {
  const b = boot(),
    { room } = b.made,
    { card, artifact } = b.a,
    desk = makeDesk({ db: b.db, now: () => b.clock.at }),
    board = () => desk.list(E).find((x) => x.layout.panes.some((p) => p.id === card)),
    on = board(),
    put = (panes) => {
      const now = desk.list(E).find((x) => x.id === on.id),
        r = desk.put(E, on.id, { ...now, layout: { ...now.layout, panes } });
      assert.equal(r.status, 200, r.error);
    };
  assert.equal(room.give(E, card, 5, 'another').status, 409);
  assert.equal(room.give(E, card, 5).status, 409);
  assert.equal(room.give(E, card, 5, artifact).status, 200);
  put([]);
  assert.equal(room.about(E, card).most, 0, 'off its board it has none');
  b.made.takeIn(E, { name: 'Strange', code: '<p>theirs</p>', hosts: [], inlets: [] });
  const r = b.made.tool(E, 'artifact_update', { artifact, code: '<p>theirs</p>', from_version: 1 });
  assert.equal(r.status, 200, r.message);
  put(on.layout.panes);
  assert.equal(room.about(E, card).most, 0, 'nor back on it');
  assert.equal((await room.set(E, card, piece('one', 1))).status, 403);
});

test('taking back that a card’s code runs ends its room', () => {
  const b = boot(),
    { card, artifact } = b.a;
  b.made.room.give(E, card, 5, artifact);
  assert.equal(b.made.takeBack(E, artifact, b.made.get(E, artifact).stamp).status, 200);
  assert.equal(b.made.room.about(E, card).most, 0);
});
