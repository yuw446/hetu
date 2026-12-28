import { test } from 'node:test';
import assert from 'node:assert/strict';
import { madeRoom, freeRoom } from '../../desk/boards/room.js';
import { frameOf, roomsOf } from '../../desk/boards/folder.js';

const pane = (id, x, y, w = 240, h = 192, more = {}) => ({ id, app: 'note', x, y, w, h, ...more }),
  board = (...panes) => ({ panes, cables: [], deck: [] });
const after = (l, how) => {
  const at = madeRoom(l, how);
  return { ...l, panes: l.panes.map((p) => ({ ...p, ...at.get(p.id) })) };
};
const places = (l) => Object.fromEntries(l.panes.map((p) => [p.id, [p.x, p.y]]));
/** One card at another size, and those round it after that. */
const sized = (l, id, w, h) => {
  const p = l.panes.find((x) => x.id === id),
    was = { x: p.x, y: p.y, w: p.w, h: p.h };
  return after({ ...l, panes: l.panes.map((x) => (x.id === id ? { ...x, w, h } : x)) }, { id, was });
};
const closed = (l, id) => {
  const { x, y, w, h, folder } = l.panes.find((p) => p.id === id);
  return after({ ...l, panes: l.panes.filter((p) => p.id !== id) }, { id, was: { x, y, w, h }, home: folder ?? null });
};
const lies = (l) => {
  const r = roomsOf(l).filter((x) => !x.frame);
  return r.some((a, i) =>
    r.some((b, k) => k > i && a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h),
  );
};
const grid = () => board(...[0, 1, 2].flatMap((r) => [0, 1, 2].map((c) => pane(`${r}${c}`, c * 288, r * 240))));

test('a card that gets taller pushes only what’s under it, and gives it back', () => {
  const l = grid(),
    t = sized(l, '01', 240, 288),
    at = places(t);
  assert.deepEqual(
    [at['11'], at['21']],
    [
      [288, 336],
      [288, 576],
    ],
  );
  for (const id of ['00', '01', '02', '10', '12', '20', '22']) assert.deepEqual(at[id], places(l)[id]);
  assert.deepEqual(places(sized(t, '01', 240, 192)), places(l));
});
test('a card that gets wider pushes only what’s beside it, and gives it back', () => {
  const l = grid(),
    t = sized(l, '10', 336, 192),
    at = places(t);
  assert.deepEqual(
    [at['11'], at['12'], at['20'], at['21']],
    [
      [384, 240],
      [672, 240],
      [0, 480],
      [288, 480],
    ],
  );
  assert.deepEqual(places(sized(t, '10', 240, 192)), places(l));
});
test('one that grows both ways clears what was at its corner too', () =>
  assert.equal(lies(sized(grid(), '00', 480, 384)), false));
test('growing into free room moves nothing', () => {
  const l = board(pane('a', 0, 0), pane('far', 0, 600), pane('side', 600, 0));
  assert.deepEqual(places(sized(l, 'a', 480, 480)), places(l));
});
test('closing one brings up what stood right under it, as far as its neighbours let it', () => {
  assert.deepEqual(places(closed(grid(), '11'))['21'], [288, 240]);
  const l = board(pane('a', 0, 0), pane('b', 0, 240), pane('beside', 288, 0, 240, 384), pane('wide', 0, 480, 528, 192));
  assert.deepEqual(places(closed(l, 'b')).wide, [0, 432], 'the tall one beside it holds it');
});
test('closing one in a row, with nothing under it, closes the row', () => {
  const l = board(pane('a', 0, 0), pane('b', 288, 0), pane('c', 576, 0), pane('far', 2000, 0));
  assert.deepEqual(places(closed(l, 'b')), { a: [0, 0], c: [288, 0], far: [2000, 0] });
});
test('a new card on others: those before it stay, the rest make room', () => {
  const l = board(pane('a', 0, 0), pane('b', 0, 240), pane('c', 0, 480), pane('new', 24, 168)),
    at = places(after(l, { id: 'new', was: null }));
  assert.deepEqual(at.a, [0, 0]);
  assert.deepEqual(at.new, [24, 240]);
  assert.deepEqual(at.b, [0, 480]);
  assert.deepEqual(at.c, [0, 720]);
  assert.equal(madeRoom(board(pane('a', 0, 0), pane('new', 600, 0)), { id: 'new', was: null }).size, 0);
});
test('one put into a cord stays, and what was there goes on', () =>
  assert.deepEqual(
    places(
      after(board(pane('a', 0, 0), pane('b', 0, 240), pane('c', 0, 480), pane('new', 0, 240)), {
        id: 'new',
        was: null,
        first: true,
      }),
    ),
    { a: [0, 0], b: [0, 480], c: [0, 720], new: [0, 240] },
  ));
test('in an open stack its frame grows, and what’s round the stack makes room', () => {
  const l = board(
    { id: 'f', app: 'folder', open: true, x: 0, y: 0, w: 240, h: 192 },
    pane('a', 24, 72, 240, 192, { folder: 'f' }),
    pane('b', 24, 312, 240, 192, { folder: 'f' }),
    pane('out', 0, 576),
  );
  const t = sized(l, 'a', 240, 288);
  assert.deepEqual(places(t).b, [24, 408]);
  assert.equal(places(t).out[1] - 576, frameOf(t, 'f').h - frameOf(l, 'f').h);
  assert.equal(lies({ ...t, panes: t.panes.filter((p) => !p.folder || p.id === 'f') }), false);
  assert.ok(places(closed(l, 'a')).out[1] < 576);
});
test('collapsed, only its height counts', () => {
  const l = grid(),
    t = after(
      { ...l, panes: l.panes.map((p) => (p.id === '00' ? { ...p, w: 336, collapsed: true } : p)) },
      { id: '00', was: { x: 0, y: 0, w: 264, h: 192 }, tall: true },
    );
  assert.deepEqual(places(t), { ...places(l), 10: [0, 96], 20: [0, 336] });
});
test('nothing goes under what can’t move', () =>
  assert.deepEqual(
    places(
      after(board(pane('a', 0, 0, 240, 384), pane('b', 0, 240)), {
        id: 'a',
        was: { x: 0, y: 0, w: 240, h: 192 },
        avoid: [{ x: 0, y: 440, w: 300, h: 300 }],
      }),
    ).b,
    [0, 240],
  ));
test('any tidy board: nothing ends up on anything else, and all stay on the grid', () => {
  let seed = 7;
  const rnd = (n) => (seed = (seed * 48271) % 2147483647) % n;
  for (let k = 0; k < 400; k++) {
    const l = board();
    let x = 0;
    for (let c = 0; c < 4; c++) {
      let y = rnd(4) * 24,
        w = 0;
      for (let r = 0; r < 4; r++) {
        const p = pane(`${c}${r}`, x + rnd(3) * 24, y, 192 + rnd(8) * 24, 144 + rnd(8) * 24);
        l.panes.push(p);
        y += p.h + 24 + rnd(4) * 24;
        w = Math.max(w, p.x + p.w - x);
      }
      x += w + 24 + rnd(3) * 24;
    }
    const id = l.panes[rnd(16)].id,
      how = rnd(3),
      t =
        how === 0
          ? sized(l, id, 192 + rnd(16) * 24, 144 + rnd(16) * 24)
          : how === 1
            ? closed(l, id)
            : after({ ...l, panes: [...l.panes, pane('new', rnd(50) * 24, rnd(50) * 24)] }, { id: 'new', was: null });
    assert.equal(lies(t), false, `${k} ${how} ${id}`);
    assert.ok(t.panes.every((p) => p.x % 24 === 0 && p.y % 24 === 0));
  }
});
test('growing where nothing may move: only into the room that’s free', () => {
  const l = board(pane('a', 0, 0, 240, 192), pane('b', 0, 312, 240, 192), pane('c', 480, 0, 240, 192)),
    to = (l2, w, h, avoid) => freeRoom(l2, 'a', { w, h }, avoid);
  assert.deepEqual(to(l, 600, 600), { w: 456, h: 288 });
  assert.deepEqual(to(l, 288, 240), { w: 288, h: 240 });
  assert.deepEqual(to(board(pane('a', 0, 0, 240, 192)), 600, 600), { w: 600, h: 600 });
  assert.deepEqual(
    to(board(pane('a', 0, 0, 240, 192), pane('b', 0, 204, 240, 192)), 240, 600),
    { w: 240, h: 192 },
    'never less than it has',
  );
  assert.deepEqual(to(board(pane('a', 0, 0, 240, 192)), 240, 600, [{ x: 0, y: 408, w: 100, h: 100 }]), {
    w: 240,
    h: 384,
  });
});
test('growing in an open stack stops where its frame would reach the next card', () => {
  const l = board(
      { id: 'f', app: 'folder', open: true, x: 0, y: 0, w: 240, h: 192 },
      pane('a', 24, 72, 240, 192, { folder: 'f' }),
    ),
    f = frameOf(l, 'f'),
    size = { w: 240, h: 480 };
  assert.deepEqual(freeRoom(l, 'a', size), size);
  assert.deepEqual(freeRoom({ ...l, panes: [...l.panes, pane('out', 0, f.y + f.h + 48)] }, 'a', size), {
    w: 240,
    h: 192,
  });
});
