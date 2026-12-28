// Hetu Room: where cards stand, back and forward in it, and a card's menu in plain words.
import test from 'node:test';
import assert from 'node:assert/strict';
import { standing, nextPlace, isPutAway } from '../../client-room/standing.js';
import { makeTrail } from '../../client-room/trail.js';
import { inWords, itemAt } from '../../desk/boards/in-room.js';

const card = (id, x, y, w = 384, h = 300, more = {}) => ({ id, x, y, w, h, bar: 40, app: 'made', in: '', ...more });
const board = [
  ...Array.from({ length: 14 }, (_, i) =>
    card(`c${i}`, (i % 5) * 500, Math.floor(i / 5) * 400, 288 + (i % 3) * 200, 200 + (i % 4) * 150),
  ),
  card('s1', 700, 100, 288, 168, { in: 'stack' }),
  card('s2', 700, 300, 288, 216, { in: 'stack' }),
  card('note', 0, 0, 900, 700, { app: 'note' }),
  card('shut1', 0, 0, 240, 48),
  card('shut2', 0, 60, 240, 48),
];
const angle = (p) => Math.atan2(p.z, p.x),
  half = (p) => p.w / 2 / Math.hypot(p.x, p.z);

test('every open card gets one place, and no two of them overlap', () => {
  const { places } = standing(board);
  assert.deepEqual(
    places.map((p) => p.id).sort(),
    board
      .filter((c) => !isPutAway(c))
      .map((c) => c.id)
      .sort(),
  );
  for (const [i, a] of places.entries())
    for (const b of places.slice(i + 1)) {
      const beside = Math.abs(angle(a) - angle(b)) >= half(a) + half(b) - 1e-6,
        above = Math.abs(a.y - b.y) >= (a.h + b.h) / 2 - 1e-6;
      assert.ok(beside || above, `${a.id} and ${b.id}`);
    }
});
test('cards stand on no floor and keep their shape', () => {
  for (const p of standing(board).places) {
    const c = board.find((x) => x.id === p.id);
    assert.ok(p.y - p.h / 2 > 0.1, p.id);
    assert.ok(Math.abs(p.w / p.h - c.w / c.h) < 1e-6, p.id);
  }
});
test('a stack stays in one column, notes are to the right, closed cards on the shelf', () => {
  const { places, shelf } = standing(board),
    of = (id) => places.find((p) => p.id === id);
  assert.equal(angle(of('s1')).toFixed(6), angle(of('s2')).toFixed(6));
  assert.ok(places.every((p) => p.id === 'note' || angle(p) < angle(of('note'))));
  assert.deepEqual(
    shelf.all.map((x) => x.id),
    ['shut1', 'shut2'],
  );
  assert.equal(standing(board.filter((c) => !isPutAway(c))).shelf, null);
});
test('the same board stands the same way, whatever order its cards come in', () => {
  const by = (r) => r.places.toSorted((a, b) => (a.id < b.id ? -1 : 1));
  assert.deepEqual(by(standing(board)), by(standing(board.toReversed())));
});
test('a new card goes past the others, which stay', () => {
  const { places } = standing(board),
    p = nextPlace(places, card('new', 0, 0));
  assert.ok(places.every((q) => angle(q) + half(q) < angle(p) - half(p)));
  assert.deepEqual(standing([]), { places: [], shelf: null });
  assert.ok(Math.abs(nextPlace([], card('new', 0, 0)).z) < 1e-9);
});

test('back and forward return to where you stood, and skip a board that’s gone', () => {
  const t = makeTrail();
  assert.equal(t.ahead(-1), null);
  t.go(null, { board: 'a', x: 0 });
  t.go({ x: 1 }, { board: 'b', x: 0 });
  t.go({ x: 2 }, { board: 'c', x: 0 });
  assert.deepEqual(
    t.step(-1, { x: 3 }, (p) => p.board !== 'b'),
    { board: 'a', x: 1 },
  );
  assert.deepEqual(t.step(1, null), { board: 'b', x: 2 });
  t.go(null, { board: 'd', x: 0 });
  assert.equal(t.ahead(1), null);
});

test('a menu in plain words, and only what was shown can be chosen', () => {
  const go = () => {},
    items = [
      null,
      { label: 'Fill the window', onSelect: go },
      { label: 'Duplicate', onSelect: go },
      'sep',
      { label: 'Off', disabled: true, onSelect: go },
      { label: 'More', items: () => [{ label: 'Deep', onSelect: go, danger: true }] },
      { label: 'Size', row: [{ label: 'S', onSelect: go }] },
      { hint: true, label: 'Only words' },
    ];
  const said = inWords(items);
  assert.deepEqual(
    said.map((x) => x.label || x),
    ['Duplicate', 'sep', 'Off', 'More', 'Size', 'Only words'],
  );
  assert.ok(!JSON.stringify(said).includes('onSelect'));
  assert.equal(itemAt(items, said[0].way).label, 'Duplicate');
  assert.equal(itemAt(items, [5, 0]).label, 'Deep');
  assert.equal(itemAt(items, [6, 0]).label, 'S');
  for (const way of [[3], [4], [7], [2, 0], [99], [5, 9]]) assert.equal(itemAt(items, way), null, String(way));
});
