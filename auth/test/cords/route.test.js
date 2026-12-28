import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  routes,
  bends,
  corners,
  roundPath,
  portSlots,
  wordSlots,
  wordWidth,
  closedSlots,
  portWidth,
  bumpWidth,
  socketsAt,
  withRoom,
  portGap,
} from '../../desk/cords/route.js';

const card = (x, y, w = 336, h = 216) => ({ x, y, w, h });
const cord = (cards, i, j) => ({
  from: `p${i}`,
  to: `p${j}`,
  a: { x: cards[i].x + 24, y: cards[i].y + cards[i].h },
  b: { x: cards[j].x + 24, y: cards[j].y },
});
const segments = (pts) => pts.slice(1).map((q, i) => [pts[i], q]);
const crosses = ([p, q], c) =>
  Math.max(p.x, q.x) > c.x &&
  Math.min(p.x, q.x) < c.x + c.w &&
  Math.max(p.y, q.y) > c.y &&
  Math.min(p.y, q.y) < c.y + c.h;

function check(cards, pairs) {
  const cords = pairs.map(([i, j]) => cord(cards, i, j)),
    ways = routes(cards, cords);
  ways.forEach((w, k) => {
    for (const [p, end] of [
      [w[0], cords[k].a],
      [w.at(-1), cords[k].b],
    ]) {
      assert.equal(p.y, end.y);
      assert.ok(Math.abs(p.x - end.x) <= 45, 'inside the port');
    }
    for (const s of segments(w)) {
      assert.ok(s[0].x === s[1].x || s[0].y === s[1].y, 'only straight along the grid');
      if (ways.length === 1) for (const p of s) assert.ok(p.x % 12 === 0 && p.y % 12 === 0, 'corners on a lane');
      assert.ok(!cards.some((c) => crosses(s, c)), `goes around the cards: ${JSON.stringify(w)}`);
    }
    assert.ok(w[1].y > w[0].y, 'leaves downwards');
    assert.ok(w.at(-2).y < w.at(-1).y, 'arrives from above');
  });
  // No two cords ever lie on each other, or closer than a few pixels side by side.
  ways.forEach((w, k) =>
    ways.slice(k + 1).forEach((v) => {
      for (const [p, q] of segments(w))
        for (const [r, t] of segments(v))
          for (const [on, along] of [
            ['x', 'y'],
            ['y', 'x'],
          ]) {
            if (p[on] !== q[on] || r[on] !== t[on]) continue;
            const shared =
              Math.min(Math.max(p[along], q[along]), Math.max(r[along], t[along])) -
              Math.max(Math.min(p[along], q[along]), Math.min(r[along], t[along]));
            if (shared > 0) assert.ok(Math.abs(p[on] - r[on]) >= 4, `apart: ${JSON.stringify([w, v])}`);
          }
    }),
  );
  return ways;
}

test("straight down when the inlet is right below, one step across when it isn't", () => {
  assert.equal(check([card(0, 0), card(0, 312)], [[0, 1]])[0].length, 2);
  const [w] = check([card(0, 0), card(192, 312)], [[0, 1]]);
  assert.equal(w.length, 4);
  assert.ok(
    w.every((p) => p.x % 24 === 0 && p.y % 24 === 0),
    'on the grid itself when there is room',
  );
});

test('around cards: beside, above, in between, and through a gap one step wide', () => {
  check([card(0, 0), card(0, 600), card(-100 + 4, 300)], [[0, 1]]);
  check([card(0, 600), card(0, 0)], [[0, 1]]);
  check([card(0, 0), card(600, 0)], [[0, 1]]);
  check(
    [card(0, 0), card(360, 0), card(0, 240), card(360, 240)],
    [
      [0, 3],
      [1, 2],
      [2, 1],
    ],
  );
});

const crossings = (w, v) =>
  segments(w).reduce(
    (n, [p, q]) =>
      n +
      segments(v).filter(
        ([r, t]) =>
          (p.x === q.x) !== (r.x === t.x) &&
          Math.max(p.x, q.x) > Math.min(r.x, t.x) &&
          Math.min(p.x, q.x) < Math.max(r.x, t.x) &&
          Math.max(p.y, q.y) > Math.min(r.y, t.y) &&
          Math.min(p.y, q.y) < Math.max(r.y, t.y),
      ).length,
    0,
  );

test('cords into one card arrive side by side without crossing; cords with nothing in common keep apart', () => {
  const join = check(
    [card(0, 0), card(384, 0), card(192, 312)],
    [
      [0, 2],
      [1, 2],
    ],
  );
  assert.equal(join[1].at(-1).x - join[0].at(-1).x, portGap(), 'the one from the left on the left');
  for (const [cards, pairs] of [
    [
      [card(0, 0), card(384, 0), card(768, 312)],
      [
        [0, 2],
        [1, 2],
      ],
    ],
    [
      [card(768, 0), card(384, 0), card(0, 312)],
      [
        [0, 2],
        [1, 2],
      ],
    ],
    [
      [card(0, 0), card(384, 312), card(768, 312)],
      [
        [0, 1],
        [0, 2],
      ],
    ],
    [
      [card(768, 0), card(384, 312), card(0, 312)],
      [
        [0, 1],
        [0, 2],
      ],
    ],
    [
      [card(0, 0), card(384, 0), card(768, 0), card(384, 400 + 8)],
      [
        [0, 3],
        [1, 3],
        [2, 3],
      ],
    ],
  ]) {
    const ways = check(cards, pairs);
    ways.forEach((w, i) => ways.slice(i + 1).forEach((v) => assert.equal(crossings(w, v), 0, JSON.stringify([w, v]))));
  }
  const [p, q] = check(
    [card(0, 0), card(480, 0), card(480, 312), card(0, 312)],
    [
      [0, 2],
      [1, 3],
    ],
  );
  const across = (w) =>
    segments(w)
      .filter(([a, b]) => a.y === b.y)
      .map(([a]) => a.y);
  assert.ok(!across(p).some((y) => across(q).includes(y)));
});

test('cards lying on each other still get a cord', () => {
  const cards = [card(0, 0), card(48, 48)];
  assert.ok(routes(cards, [cord(cards, 0, 1)])[0].length >= 2);
});

test('corners are rounded, less so where a run is short', () => {
  assert.equal(
    roundPath([
      { x: 0, y: 0 },
      { x: 0, y: 48 },
      { x: 96, y: 48 },
    ]),
    'M0 0L0 36A12 12 0 0 0 12 48L96 48',
  );
  assert.equal(
    roundPath([
      { x: 0, y: 0 },
      { x: 0, y: 12 },
      { x: 96, y: 12 },
    ]),
    'M0 0L0 6A6 6 0 0 0 6 12L96 12',
  );
});

const G = portGap();
const at = (...n) => n.map(([x, y]) => ({ x, y }));
test('cords that turn side by side turn around the same middle, both ways round, however many', () => {
  for (const many of [2, 3, 6])
    for (const side of [1, -1]) {
      // Down, across and down again: the innermost at the first corner is the outermost at the second.
      const ways = Array.from({ length: many }, (_, i) =>
        at(
          [side * i * G, 0],
          [side * i * G, 200 - i * G],
          [side * (400 + i * G), 200 - i * G],
          [side * (400 + i * G), 400],
        ),
      );
      const all = bends(ways).map((r, i) => corners(ways[i], r));
      for (const c of [0, 1]) for (const w of all) assert.deepEqual(w[c].mid, all[0][c].mid, 'one middle');
      assert.deepEqual(
        all.map((w) => w[0].rx).sort((a, b) => a - b),
        Array.from({ length: many }, (_, i) => 12 + G * i),
      );
      for (const w of all) for (const c of w) assert.equal(c.rx, c.ry, 'a circle');
    }
});
test('where a run is short, a bundle gets tighter together and its corners still fit', () => {
  const ways = [at([0, 0], [0, 26], [200, 26]), at([G, 0], [G, 26 - G], [200, 26 - G])],
    [a, b] = bends(ways).map((r, i) => corners(ways[i], r)[0]);
  assert.ok(Math.abs(a.mid.x - b.mid.x) < 0.02 && Math.abs(a.mid.y - b.mid.y) < 0.02);
  assert.ok(b.rx < 12 && b.rx > 8);
  for (const over of [4, 8, 14, 24, 40, 80]) {
    const list = Array.from({ length: 4 }, (_, i) =>
      at([i * G, 0], [i * G, 100 - i * G], [i * G + over, 100 - i * G], [i * G + over, 200]),
    );
    bends(list).forEach((r, i) => {
      const [p, q] = corners(list[i], r);
      assert.ok(p.to.x <= q.from.x + 0.02, `${over}: the corners don't run over each other`);
    });
  }
  assert.deepEqual(
    bends([at([0, 0], [0, 100], [100, 100]), at([-5, 60], [5, 60], [5, 160])])[0],
    [{ rx: 12, ry: 12 }],
    'one that only passes by changes nothing',
  );
  assert.ok(!/NaN/.test(roundPath(at([0, 0], [0, 20], [0, 10], [50, 10], [50, 10]))));
});

test('in play mode the ports in use close up to the left, and the others keep their middles', () => {
  const counts = [0, 1, 0, 1],
    { at } = portSlots(counts);
  assert.deepEqual(closedSlots(counts, [], at), { at: [24, 24, 120, 72], ends: [0, 48, 48, 96] });
  assert.deepEqual(closedSlots([1, 1], [], [24, 72]), portSlotsOf([1, 1]), 'with all in use nothing moves');
  assert.deepEqual(closedSlots([0, 0], [], [24, 72]), { at: [24, 72], ends: [0, 0] });
});
const portSlotsOf = (counts) => {
  const { at, ends } = portSlots(counts);
  return { at, ends };
};
test('a port widens for its cords, and the ones after it move along on the grid', () => {
  assert.deepEqual(portSlots([0, 1, 0]), { at: [24, 72, 120], ends: [48, 96, 144], width: 144 });
  assert.equal(portWidth(1), 22);
  for (const counts of [[3], [4, 4], [6, 0, 6], [0, 9, 1, 2], [20, 20]]) {
    const { at, width } = portSlots(counts),
      half = counts.map((n) => portWidth(n) / 2);
    at.forEach((x, i) => {
      assert.equal(x % 24, 0);
      if (i) assert.ok(x - half[i] - (at[i - 1] + half[i - 1]) >= 8, 'room between two ports');
      assert.ok(x - half[i] >= 2 && x + half[i] <= width - 2, 'on the card');
    });
  }
  const ways = check(
    [...Array.from({ length: 7 }, (_, i) => card(i * 264, 0)), card(792, 480)],
    Array.from({ length: 7 }, (_, i) => [i, 7]),
  )
    .map((w) => w.at(-1).x)
    .sort((a, b) => a - b);
  ways.slice(1).forEach((x, i) => assert.ok(x - ways[i] >= portGap() - 0.01, 'no two bumps touch'));
  const two = routes(
    [card(0, 0), card(360, 0), card(720, 0), card(1080, 0), card(1440, 0), card(1800, 0), card(720, 264)],
    [0, 1, 2, 3, 4, 5].map((i) =>
      cord([card(0, 0), card(360, 0), card(720, 0), card(1080, 0), card(1440, 0), card(1800, 0), card(720, 264)], i, 6),
    ),
  )
    .map((w) => w.at(-1).x)
    .sort((a, b) => a - b);
  two.slice(1).forEach((x, i) => assert.ok(x - two[i] >= portGap() - 0.01, 'nor under a low gap'));
});

test('a socket right across from a crowded one stays on its card, and its cord steps over', () => {
  const box = (x, y) => ({ x, y, w: 240, h: 168 }),
    into = { x: 24, y: 480 };
  const cards = [...Array(6)].map((_, i) => box(i * 264, 0)).concat(box(0, 480));
  const cords = [...Array(6)].map((_, i) => ({ from: `c${i}`, to: 'x', a: { x: i * 264 + 24, y: 168 }, b: into }));
  const ways = routes(cards, cords);
  ways.forEach((w, i) => {
    assert.ok(Math.abs(w[0].x - cords[i].a.x) <= 8.01, `cord ${i} leaves ${w[0].x - cords[i].a.x} from its socket`);
    assert.equal(w.length % 2, 0);
    w.slice(1).forEach((q, k) =>
      assert.ok(Math.abs(q.x - w[k].x) < 0.01 || Math.abs(q.y - w[k].y) < 0.01, 'straight runs'),
    );
  });
});

/** Cords between cards, with their sockets where the desk puts them. cards: id → [x, y, w, h, inlets, outlets]. cords: [from, outlet, to, inlet]. small: the minimized ones. */
function wire(all, list, small = []) {
  const cards = {},
    count = (id, side, i) =>
      list.filter(([f, o, t, n]) => (side === 'out' ? f === id && o === i : t === id && n === i)).length;
  for (const [id, [x, y, w, h, ins, outs]] of Object.entries(all)) {
    const at = (side, n) => portSlots(Array.from({ length: n }, (_, i) => count(id, side, i))),
      slots = { in: at('in', ins), out: at('out', outs) },
      bar = small.includes(id);
    cards[id] = { x, y, w: bar ? Math.max(240, slots.in.width, slots.out.width) : w, h: bar ? 48 : h, slots };
  }
  const cords = list.map(([f, o, t, i]) => ({
    from: f,
    to: t,
    a: { x: cards[f].x + cards[f].slots.out.at[o], y: cards[f].y + cards[f].h },
    b: { x: cards[t].x + cards[t].slots.in.at[i], y: cards[t].y },
  }));
  return { cards, cords, ways: routes(Object.values(cards), cords) };
}
/** Sideways steps shorter than 40px with a long straight run (over 60px) on both sides. */
const midway = (w) =>
  w.slice(1, -2).filter((p, i) => {
    const o = w[i],
      q = w[i + 2],
      z = w[i + 3],
      far = (a, b) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y),
      on = Math.abs(p.x - q.x) < 0.01 ? 'x' : 'y';
    return far(p, q) < 40 && far(o, p) > 60 && far(q, z) > 60 && Math.sign(p[on] - o[on]) === Math.sign(z[on] - q[on]);
  });

test('a crowded board: cords keep one line midway, sockets stay on their cards, and nothing runs through a card', () => {
  const all = {
    t: [-408, 144, 720, 432, 4, 2],
    r: [-600, 672, 480, 336, 1, 2],
    s: [-72, 672, 480, 336, 1, 2],
    y: [-360, 1080, 480, 432, 2, 1],
    l: [552, 168, 480, 336, 5, 4],
    a: [1056, 192, 480, 288, 6, 2],
    b: [-960, 192, 480, 288, 6, 2],
    c: [1056, 504, 480, 288, 6, 2],
    e: [1056, -120, 480, 288, 6, 2],
    f: [-960, -120, 480, 288, 6, 2],
    g: [552, 816, 480, 288, 6, 2],
    k: [1056, 816, 480, 288, 6, 2],
  };
  const list = [
    ['t', 0, 'r', 0],
    ['r', 0, 't', 2],
    ['t', 1, 's', 0],
    ['s', 0, 't', 3],
    ['r', 0, 'y', 0],
    ['s', 0, 'y', 1],
    ...['a', 'b', 'c', 'k'].map((x) => ['l', 0, x, 0]),
    ...['a', 'b', 'c'].flatMap((x) => ['e', 'f', 'g', 'k'].map((z) => [x, 0, z, 0])),
    ['e', 0, 'k', 0],
    ['f', 0, 'k', 0],
    ['g', 0, 'k', 0],
    ['k', 0, 'l', 2],
    ['y', 0, 'a', 0],
    ['y', 0, 'b', 0],
    ['y', 0, 'c', 0],
  ];
  for (const small of [[], ['l'], ['a', 'c'], Object.keys(all)]) {
    const { cards, cords, ways } = wire(all, list, small),
      ports = new Map();
    ways.forEach((w, m) => {
      for (const [p, end, id] of [
        [w[0], cords[m].a, cords[m].from],
        [w.at(-1), cords[m].b, cords[m].to],
      ]) {
        const k = `${id} ${end.x} ${end.y}`;
        if (!ports.has(k)) ports.set(k, { card: cards[id], x: end.x, at: [] });
        ports.get(k).at.push(p.x - end.x);
      }
      for (const s of segments(w)) {
        assert.ok(Math.abs(s[0].x - s[1].x) < 0.01 || Math.abs(s[0].y - s[1].y) < 0.01, 'straight runs');
        assert.ok(!Object.values(cards).some((c) => crosses(s, c)), 'goes around the cards');
      }
    });
    // As wide as the desk draws them (drawCords in desk.js).
    for (const { card: c, x, at } of ports.values())
      assert.ok(
        x - Math.max(portWidth(at.length), 2 * Math.max(...at.map(Math.abs)) + 14) / 2 >= c.x,
        'a wide socket starts on its card',
      );
    if (!small.length) assert.deepEqual(ways.flatMap(midway), []);
  }
});

test('two cords that change sides under minimized cards turn only where they have to', () => {
  const { ways } = wire(
    {
      c: [0, 0, 342, 336, 1, 1],
      d: [408, 0, 345, 336, 1, 1],
      e: [0, 408, 348, 336, 1, 1],
      f: [408, 408, 351, 336, 1, 1],
    },
    [
      ['c', 0, 'e', 0],
      ['d', 0, 'e', 0],
      ['c', 0, 'f', 0],
    ],
    ['c', 'd'],
  );
  assert.deepEqual(
    ways.map((w) => w.length),
    [2, 4, 4],
  );
});

test('on a very small map, cords that share an end are one line that branches', () => {
  const cards = [
      { x: 0, y: 0, w: 240, h: 144 },
      { x: 0, y: 600, w: 240, h: 144 },
      { x: 480, y: 600, w: 240, h: 144 },
      { x: 960, y: 600, w: 240, h: 144 },
    ],
    a = { x: 24, y: 144 };
  const cords = [1, 2, 3].map((i) => ({ from: 'a', to: `to${i}`, a, b: { x: cards[i].x + 24, y: 600 } })),
    ways = routes(cards, cords, true);
  ways.forEach((w, i) => {
    assert.deepEqual([w[0], w.at(-1)], [a, cords[i].b]);
    for (const s of segments(w)) assert.ok(!cards.some((c) => crosses(s, c)), 'round the cards');
  });
  assert.equal(new Set(ways.slice(1).map((w) => w[1].y)).size, 1, 'they turn off on one line');
  assert.ok(
    routes(cards, cords).some((w) => w[0].x !== a.x),
    'on the board itself they lie side by side',
  );
});

test('names show at the sockets of one edge, not anywhere on the card', () => {
  const card = { x: 100, y: 100, w: 300, h: 200 },
    rooms = { in: 96, out: 48 },
    at = (x, y, was) => socketsAt(card, rooms, { x, y }, was);
  assert.equal(at(124, 98), 'in');
  assert.equal(at(124, 302), 'out');
  assert.equal(at(250, 200), null, 'the middle of the card');
  assert.equal(at(124, 120), null, 'its title');
  assert.equal(at(350, 98), null, 'the top edge, away from the sockets');
  assert.equal(at(250, 302), null, 'the bottom edge, away from the sockets');
  assert.equal(socketsAt(card, { in: 0, out: 48 }, { x: 124, y: 98 }), null, 'a card without inlets');
  // Once they show, a little further is still there; much further isn't.
  assert.equal(at(124, 70), null);
  assert.equal(at(124, 70, 'in'), 'in');
  assert.equal(at(124, 50, 'in'), null);
  assert.equal(at(124, 116), null);
  assert.equal(at(124, 116, 'in'), 'in');
  // A card folded to its bar has both edges close by: the nearer one counts.
  const bar = { ...card, h: 24 };
  assert.equal(socketsAt(bar, rooms, { x: 124, y: 104 }, 'out'), 'in');
  assert.equal(socketsAt(bar, rooms, { x: 124, y: 120 }), 'out');
});

test('when every card shows its names, a row that would lie on another card or row stays away', () => {
  const a = { x: 0, y: 0, w: 300, h: 100 },
    b = { x: 0, y: 148, w: 300, h: 100 },
    c = { x: 400, y: 0, w: 300, h: 100 },
    d = { x: 400, y: 120, w: 300, h: 100 };
  const under = (of) => ({ x: of.x, y: of.y + of.h, w: 48, h: 34, of }),
    over = (of) => ({ x: of.x, y: of.y - 34, w: 48, h: 34, of });
  assert.deepEqual(withRoom([over(a), under(a), over(b), under(b), under(c), over(d)], [a, b, c, d]), [
    true,
    true,
    false,
    true,
    false,
    false,
  ]);
  assert.deepEqual(withRoom([under(a), { ...over(b), x: 100 }], [a, b]), [true, true], 'side by side in one gap');
});

test('cords that a narrow gap brings closer together stay that close, all the way', () => {
  // As on a board of Fran's: three lights and a wave share the 24px between two cards, then two of the lights go on together.
  const sim = { x: 456, y: 0, w: 360, h: 288 },
    room = { x: 0, y: 312, w: 1248, h: 400 },
    wave = { x: 864, y: 24, w: 240, h: 192 },
    one = { x: 1152, y: -744, w: 312, h: 336 },
    two = { x: 1464, y: -744, w: 312, h: 336 },
    left = { x: -192, y: -744, w: 312, h: 336 };
  const out = { x: 624, y: 288 },
    light = (to, card) => ({ from: 'sim', to, live: true, wide: 5, a: out, b: { x: card.x + 24, y: card.y } });
  const ways = routes(
    [sim, room, wave, one, two, left],
    [
      light('one', one),
      light('two', two),
      light('left', left),
      { from: 'wave', to: 'sim', wide: 5, a: { x: 888, y: 216 }, b: { x: 438, y: 77, side: true } },
    ],
  );
  const [a, b] = ways,
    up = (w) =>
      w
        .slice(1)
        .map((q, i) => [w[i], q])
        .filter(([p, q]) => p.x === q.x)
        .sort((s, t) => Math.abs(t[0].y - t[1].y) - Math.abs(s[0].y - s[1].y))[0][0].x,
    across = (w) => w[2].y;
  const under = Math.abs(across(a) - across(b)),
    beside = Math.abs(up(a) - up(b)),
    over = Math.abs(a.at(-2).y - b.at(-2).y);
  assert.ok(under >= 5.4 && under < 6.9, `under the card ${under}`);
  for (const gap of [beside, over]) assert.ok(Math.abs(gap - under) < 1, `${gap} apart, and ${under} under the card`);
});

test('a bundle that a narrow gap brought close together runs into its socket just as close', () => {
  const box = (x, y, w, h) => ({ x, y, w, h }),
    cards = [
      box(480, 0, 336, 240),
      box(480, 264, 336, 240),
      box(0, 264, 288, 192),
      box(0, 528, 288, 192),
      box(0, 792, 288, 192),
      box(888, 264, 288, 192),
      box(888, 528, 288, 192),
    ];
  const ways = routes(
    cards,
    [2, 3, 4, 5, 6].map((j) => ({
      from: 0,
      to: j,
      live: true,
      a: { x: 576, y: 240 },
      b: { x: cards[j].x + 24, y: cards[j].y },
    })),
  );
  const left = ways.slice(0, 3),
    tips = left.map((w) => w[0].x).sort((a, b) => a - b),
    runs = left.map((w) => w[1].y).sort((a, b) => a - b),
    gaps = (l) => l.slice(1).map((v, i) => v - l[i]);
  assert.ok(
    gaps(runs).every((g) => g < portGap(true) - 0.5),
    'they are squeezed below the card',
  );
  gaps(tips).forEach((g, i) =>
    assert.ok(Math.abs(g - gaps(runs)[i]) < 0.6, `${g} at the socket, ${gaps(runs)[i]} on the way`),
  );
  assert.deepEqual(
    ways.map((w) => w[0].y),
    Array(5).fill(240),
  );
});

test('bumps get narrower only where cords plug in very close together', () => {
  assert.equal(bumpWidth([]), 4);
  assert.equal(bumpWidth([0]), 4);
  assert.equal(bumpWidth([7, 0, -7]), 4);
  assert.equal(bumpWidth([4, 0]), 3);
  assert.equal(bumpWidth([0, 0]), 1.25);
});

test('the lines of a bundle keep one gap through the bend into a socket', () => {
  const into = (gap, first = 246) =>
    [0, 1, 2].map((i) => at([600 + i * gap, 240], [600 + i * gap, first + i * gap], [300, first + i * gap]));
  for (const gap of [5, 7]) {
    const ways = into(gap),
      all = bends(ways).map((r, i) => corners(ways[i], r)[0]);
    all
      .slice(1)
      .forEach((c, i) =>
        assert.ok(
          Math.abs(c.rx - all[i].rx - gap) < 0.01 &&
            Math.abs(c.mid.x - all[0].mid.x) < 0.01 &&
            Math.abs(c.mid.y - all[0].mid.y) < 0.01,
          'around one middle',
        ),
      );
  }
  assert.equal(bends(into(5, 300))[0][0].rx, 12);
});

test('words go in as many sockets as fit, those with a cord first, and never make a card wider', () => {
  const words = ['Touch', 'MIDI', 'Fade curve', 'Presence', 'Envelope'].map(wordWidth),
    counts = [0, 0, 0, 0, 2],
    bare = portSlots(counts);
  assert.equal(wordWidth(''), 0);
  assert.ok(wordWidth('Wide words') > wordWidth('Thin'));
  const all = wordSlots(counts, [], words, 2000);
  assert.deepEqual(all.widths, words);
  for (let i = 1; i < 5; i++) assert.ok(all.at[i] - words[i] / 2 >= all.at[i - 1] + words[i - 1] / 2 + 8, 'none touch');
  assert.deepEqual(
    { ...wordSlots(counts, [], words, bare.width), widths: undefined },
    { ...portSlots(counts, [], wordSlots(counts, [], words, bare.width).widths), widths: undefined },
  );
  for (const room of [0, 240, 264, 312, 360, 480]) {
    const got = wordSlots(counts, [], words, room);
    assert.ok(got.width <= Math.max(room, bare.width));
    if (room > 300) assert.ok(got.widths[4], 'the one in use has its word');
  }
  assert.deepEqual(wordSlots(counts, [], [], 2000).at, bare.at, 'none without marks');
});

test('the inner corners of a bundle are as round where it leaves and enters a socket as further on, where there is room', () => {
  // As on a board of Fran's: five cords go down out of a card, up beside it, and one of them into the card next to it.
  const box = (x, y, w, h) => ({ x, y, w, h }),
    cards = [
      box(0, 168, 336, 480),
      box(0, -240, 360, 336),
      box(408, -192, 336, 600),
      box(-480, 168, 336, 300),
      box(-960, 168, 336, 300),
    ];
  const ways = routes(
      cards,
      [300, -456, -408, -936, -888].map((x, i) => ({
        from: 'b',
        to: `t${i}`,
        wide: 2,
        a: { x: 444, y: 408 },
        b: { x, y: 168 },
      })),
    ),
    round = bends(ways);
  for (const k of [0, 1, 2, 3])
    assert.ok(
      Math.abs(Math.min(...round.map((r) => r[k].rx)) - 12) < 0.05,
      `corner ${k}: ${round.map((r) => r[k].rx)}`,
    );
  // In a gap one step wide there's no room for that, and they still go through the middle of it.
  const [low] = routes(
    [box(0, 0, 336, 240), box(0, 264, 336, 240), box(-480, 600, 336, 240)],
    [{ from: 0, to: 2, wide: 2, a: { x: 24, y: 240 }, b: { x: -456, y: 600 } }],
  );
  assert.equal(low[1].y, 252);
});
