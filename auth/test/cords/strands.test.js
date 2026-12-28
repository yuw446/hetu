import { test } from 'node:test';
import assert from 'node:assert/strict';
import { routes, roundPath } from '../../desk/cords/route.js';
import { alongWay, closestTo, cordsBox, strands } from '../../desk/cords/strands.js';

const TUBE = { live: true, wide: 5.5 },
  LINE = { live: false, wide: 2 };
const P = (...n) => n.reduce((l, v, i) => (i % 2 ? ((l.at(-1).y = v), l) : [...l, { x: v }]), []);
const card = (x, y, w = 336, h = 216) => ({ x, y, w, h });
const cord = (cards, i, j, live = false, wide = live ? 3 : 2) => ({
  from: `p${i}`,
  to: `p${j}`,
  live,
  wide,
  a: { x: cards[i].x + 24, y: cards[i].y + cards[i].h },
  b: { x: cards[j].x + 24, y: cards[j].y },
});
/** The closest two cords run side by side, and whether any two touch there as they're drawn. */
function closest(ways, looks) {
  let near = Infinity;
  ways.forEach((w, k) =>
    ways.forEach((v, n) => {
      if (n <= k) return;
      for (let i = 1; i < w.length; i++)
        for (let j = 1; j < v.length; j++)
          for (const [on, along] of [
            ['x', 'y'],
            ['y', 'x'],
          ]) {
            const [p, q, r, t] = [w[i - 1], w[i], v[j - 1], v[j]];
            if (Math.abs(p[on] - q[on]) > 0.01 || Math.abs(r[on] - t[on]) > 0.01) continue;
            if (
              Math.min(Math.max(p[along], q[along]), Math.max(r[along], t[along])) -
                Math.max(Math.min(p[along], q[along]), Math.min(r[along], t[along])) <=
              2
            )
              continue;
            const d = Math.abs(p[on] - r[on]);
            near = Math.min(near, d);
            assert.ok(d >= (looks[k].width + looks[n].width) / 2 + 0.4, `cords ${k} and ${n} touch: ${d}`);
          }
    }),
  );
  return near;
}

test('streams side by side are whole; only the one underneath breaks off where another crosses it', () => {
  const [a, b] = strands([P(0, 0, 0, 100), P(8, 0, 8, 100)], [TUBE, TUBE]);
  assert.deepEqual([a.width, a.core, a.clip, b.clip], [5.5, 1.98, '', '']);
  const [under, over] = strands([P(0, 50, 100, 50), P(40, 0, 40, 100)], [TUBE, TUBE]);
  assert.equal(over.clip, '');
  assert.deepEqual(under.gaps, [[35.25, 44.75]], 'as wide as the cord above, and 2px on either side');
  assert.equal(
    strands([P(0, 50, 100, 50), P(40, 0, 40, 100), P(48, 0, 48, 100)], [TUBE, TUBE, TUBE])[0].gaps.length,
    1,
    'one break for two side by side',
  );
  assert.equal(
    strands([P(0, 0, 0, 50, 100, 50), P(10, 0, 10, 40, 100, 40)], [TUBE, TUBE])
      .map((x) => x.clip)
      .join(''),
    '',
    'turning together is not crossing',
  );
});

test('a gap follows the curve of the cord above, as far from it on both sides of the cord underneath', () => {
  // The one above comes down and turns right round (100, 40), 12px out from it; the one underneath runs across that bend.
  const ways = [P(0, 46, 90, 46), P(88, 0, 88, 52, 200, 52)],
    round = [[], [{ rx: 12, ry: 12 }]],
    [under, over] = strands(ways, [{ live: true, wide: 4 }, LINE], [false, true], round);
  assert.equal(over.clip, '');
  const cut = under.clip
    .split('Z')[0]
    .slice(1)
    .split('L')
    .map((p) => p.split(' ').map(Number))
    .filter(([x]) => x > 60);
  assert.equal(cut.length, 7);
  assert.ok(Math.max(...cut.map(([x]) => x)) - Math.min(...cut.map(([x]) => x)) > 0.5, 'its end is slanted');
});

test('cords have their full room where there is some, across lanes too', () => {
  const cards = [card(0, 0), card(360, 0), card(720, 0), card(0, 480), card(360, 480), card(720, 480)];
  const cords = [
      [0, 5],
      [0, 4],
      [1, 5],
      [1, 3],
      [2, 3],
      [2, 4],
    ].map(([i, j]) => cord(cards, i, j, true)),
    ways = routes(cards, cords);
  assert.ok(closest(ways, strands(ways, cords)) >= 4.9);
});

test('through a gap one step wide, cords stay as thick as they are and none touch: only the board between them gives way', () => {
  for (const many of [2, 4, 6]) {
    const cards = [
      ...Array.from({ length: many }, (_, i) => card(i * 360, 0)),
      card(-3000, 480, 3000 + 360 * 2, 216),
      card(360 * 2 + 24, 480, 5000, 216),
      ...Array.from({ length: many }, (_, i) => card(i * 360, 960)),
    ];
    const cords = Array.from({ length: many }, (_, i) => cord(cards, i, many + 2 + i, true, i % 2 ? 3 : 4)),
      ways = routes(cards, cords),
      looks = strands(ways, cords);
    closest(ways, looks);
    assert.deepEqual(
      looks.map((x) => x.width),
      cords.map((c) => c.wide),
    );
    assert.ok(ways.every((w) => !/NaN/.test(roundPath(w))));
  }
});

test('a cord being looked at is whole where a faint one crosses it', () => {
  const across = [
      { x: 0, y: 50 },
      { x: 100, y: 50 },
    ],
    down = [
      { x: 50, y: 0 },
      { x: 50, y: 100 },
    ];
  const [a, b] = strands([across, down], [LINE, LINE], [true, false]);
  assert.equal(a.clip, '');
  assert.notEqual(b.clip, '');
});

test('the drawing has a box that holds every cord, and that seldom changes', () => {
  const at = (...p) => p.map(([x, y]) => ({ x, y })),
    holds = (r, ways) =>
      ways.flat().every((p) => p.x - 20 >= r.x && p.y - 20 >= r.y && p.x + 20 <= r.x + r.w && p.y + 20 <= r.y + r.h);
  const ways = [at([-700, -456], [-700, 30], [90, 30]), at([1536, 100], [1536, 960])],
    room = cordsBox(ways);
  assert.ok(holds(room, ways));
  assert.deepEqual(cordsBox([at([-703, -450], [-703, 30], [90, 30]), ways[1]]), room);
  assert.ok(holds(cordsBox([at([480, 0], [480, 480])]), [at([480, 0], [480, 480])]), 'on the edge of a step');
  assert.deepEqual(cordsBox([]), { x: 0, y: 0, w: 1, h: 1 });
});

test('a cord that runs up and down lies over one that runs across, whichever was plugged in first', () => {
  const across = P(0, 50, 100, 50),
    down = P(40, 0, 40, 100),
    plain = [LINE, LINE];
  const [a, b] = strands([across, down], plain),
    [d, c] = strands([down, across], plain);
  assert.deepEqual([a, b], [c, d]);
  assert.equal(b.clip, '');
  assert.notEqual(a.clip, '');
});

test('the same cords are laid and cut the same, in whatever order they were plugged in', () => {
  const cards = [card(0, 0), card(360, 0), card(720, 0), card(0, 480), card(360, 480), card(720, 480)];
  const cords = [
      [0, 5],
      [0, 4],
      [1, 5],
      [1, 3],
      [2, 3],
      [2, 4],
      [4, 0],
    ].map(([i, j]) => cord(cards, i, j)),
    ways = routes(cards, cords),
    looks = strands(ways, cords);
  for (const order of [
    [6, 5, 4, 3, 2, 1, 0],
    [3, 0, 6, 2, 5, 1, 4],
  ]) {
    const again = routes(
      cards,
      order.map((i) => cords[i]),
    );
    assert.deepEqual(
      again,
      order.map((i) => ways[i]),
    );
    const inPlace = order.map((_, i) => again[order.indexOf(i)]);
    assert.deepEqual(strands(inPlace, cords), looks);
  }
});

test('of cords side by side, the closest one is meant, in a bend too', () => {
  const ways = [P(0, 0, 0, 107, 200, 107), P(7, 0, 7, 100, 200, 100)];
  assert.deepEqual(
    [
      [-5, 50],
      [3, 50],
      [4, 50],
      [12, 50],
      [100, 108],
      [100, 99],
      [12, 95],
    ].map(([x, y]) => closestTo({ x, y }, ways)),
    [0, 0, 1, 1, 0, 1, 1],
  );
  assert.equal(closestTo({ x: 0, y: 0 }, []), -1);
});

test('there is about the same bit of board between any two cords from one socket, single lines or tubes', () => {
  const cards = [card(0, 0), card(360, 360), card(720, 360), card(1080, 360)];
  for (const [live, wide] of [
    [false, 1.25],
    [false, 2],
    [true, 3],
    [true, 4],
  ]) {
    const cords = [1, 2, 3].map((j) => cord(cards, 0, j, live, wide)),
      ways = routes(cards, cords),
      xs = ways.map((w) => w[0].x).sort((a, b) => a - b);
    xs.slice(1).forEach((x, i) =>
      assert.ok(Math.abs(x - xs[i] - wide - 2) < 0.01, `${x - xs[i]} from one to the next, ${wide} thick`),
    );
  }
});

test('a way comes in straight pieces and bends that follow on each other, from its start to its end', () => {
  const list = alongWay(P(0, 0, 0, 60, 80, 60, 80, 20), [
    { rx: 12, ry: 12 },
    { rx: 8, ry: 8 },
  ]);
  assert.equal(list.length, 5);
  assert.deepEqual(
    [list[0].from, list[0].start, list.at(-1).to, list.at(-1).end],
    [{ x: 0, y: 0 }, 0, { x: 80, y: 20 }, 1],
  );
  for (let i = 1; i < list.length; i++) {
    assert.deepEqual(list[i].from, list[i - 1].to);
    assert.equal(list[i].start, list[i - 1].end);
  }
  assert.ok(list.every((p) => p.end > p.start && !/NaN/.test(p.d)));
  assert.equal(alongWay(P(0, 0, 0, 60)).length, 1);
});

test('looks kept from before are the same as looks worked out anew, while a card is dragged', () => {
  const kept = [],
    had = [];
  let same = 0;
  for (let step = 0; step < 12; step++) {
    const cards = [card(0, 0), card(480, 0), card(0, 480), card(480 + step * 7, 480), card(1200, 480)],
      cords = [cord(cards, 0, 3, true), cord(cards, 1, 2), cord(cards, 0, 2, true), cord(cards, 1, 4)],
      ways = routes(cards, cords),
      looks = strands(ways, cords, [], undefined, kept);
    assert.deepEqual(looks, strands(ways, cords));
    same += looks.filter((x, k) => x === had[k]).length;
    had.splice(0, had.length, ...looks);
  }
  assert.ok(same > 0, 'nothing was kept');
  const one = strands([P(0, 0, 0, 90)], [LINE], [], undefined, kept);
  assert.equal(one.length, 1);
  assert.equal(kept.length, 1);
});
