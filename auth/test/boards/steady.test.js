import { test } from 'node:test';
import assert from 'node:assert/strict';
import { routes } from '../../desk/cords/route.js';
import { makeSteady, stretch, cost, plain } from '../../desk/boards/steady.js';

const card = (x, y, w = 336, h = 216) => ({ x, y, w, h });
const ends = (cards, i, j) => ({
  a: { x: cards[i].x + 24, y: cards[i].y + cards[i].h },
  b: { x: cards[j].x + 24, y: cards[j].y },
});
const straight = (w) => w.slice(1).every((q, i) => q.x === w[i].x || q.y === w[i].y);
const shape = (w) => w.map((p) => `${Math.round(p.x)},${Math.round(p.y)}`).join(' ');

/** Drag card m along a path of [x, y], a step each 16 ms, then let go. Answers how often the way changed, and every frame. */
function dragged(cards, pairs, m, path, { wobble = 0 } = {}) {
  const steady = makeSteady(),
    frames = [];
  let now = 0,
    changes = 0,
    last = null;
  const draw = (moving) => {
    const cords = pairs.map(([i, j]) => ({ key: `${i} ${j}`, from: i, to: j, ...ends(cards, i, j) }));
    const out = steady.step({ cords, cards, find: () => routes(cards, cords), now, moving });
    const fades = out.map((o) => !!o.old);
    fades.forEach((f, k) => {
      if (f && !last?.[k]) changes++;
    });
    last = fades;
    frames.push({ out, cords });
    now += 16;
  };
  draw(false);
  path.forEach(([x, y], n) => {
    cards[m].x = x + (n % 2 ? wobble : 0);
    cards[m].y = y;
    draw(true);
  });
  const moving = changes;
  while (steady.busy() || now < 100) draw(false);
  for (let i = 0; i < 40; i++) draw(false);
  return { changes: moving, frames, cards, pairs };
}

test('stretching a way keeps it straight, leaving down and arriving from above', () => {
  for (const w of [
    [
      [0, 0],
      [0, 100],
    ],
    [
      [0, 0],
      [0, 50],
      [90, 50],
      [90, 100],
    ],
    [
      [0, 0],
      [0, 12],
      [200, 12],
      [200, -300],
      [300, -300],
      [300, -288],
    ],
  ].map((l) => l.map(([x, y]) => ({ x, y })))) {
    const s = stretch(w, { x: 7, y: 5 }, { x: -11, y: 9 });
    assert.ok(straight(s), shape(s));
    assert.deepEqual(s[0], { x: w[0].x + 7, y: w[0].y + 5 });
    assert.deepEqual(s.at(-1), { x: w.at(-1).x - 11, y: w.at(-1).y + 9 });
    assert.ok(s[1].y > s[0].y && s.at(-2).y < s.at(-1).y);
  }
  assert.equal(
    stretch(
      [
        { x: 0, y: 0 },
        { x: 0, y: 100 },
      ],
      { x: 0, y: 90 },
      { x: 5, y: 0 },
    ),
    null,
    'no room left',
  );
});

test('crossing a card costs more than going past it', () => {
  const w = [
    { x: 0, y: 0 },
    { x: 0, y: 500 },
  ];
  assert.ok(cost(w, [card(-50, 100)]) > cost(w, [card(50, 100)]));
});

test("a hand that trembles where two ways are as good doesn't make a cord jump", () => {
  // The lower card right under a third one: going round it left or right is a toss-up.
  const cards = [card(0, 0), card(0, 720), card(-168, 340)];
  const { changes } = dragged(
    cards,
    [[0, 1]],
    1,
    Array.from({ length: 200 }, () => [0, 720]),
    { wobble: 9 },
  );
  assert.equal(changes, 0);
});

test("dragging a card across the board changes a cord's way a few times, not all the time", () => {
  const start = () => [card(0, 0), card(480, 0), card(960, 0), card(480, 480)];
  const path = Array.from({ length: 240 }, (_, i) => [480 - i * 5, 480 - i * 3]);
  const { changes, frames } = dragged(
    start(),
    [
      [0, 3],
      [1, 3],
      [3, 2],
    ],
    3,
    path,
  );
  // What it did before: the best way at every step.
  const cards = start();
  let before = 0;
  const was = [];
  for (const [x, y] of path) {
    Object.assign(cards[3], { x, y });
    routes(
      cards,
      [
        [0, 3],
        [1, 3],
        [3, 2],
      ].map(([i, j]) => ({ from: i, to: j, ...ends(cards, i, j) })),
    ).forEach((w, k) => {
      if (was[k] && was[k] !== w.length) before++;
      was[k] = w.length;
    });
  }
  assert.ok(changes <= 9, `${changes} changes`);
  assert.ok(changes < before || before === 0, `${changes}, and ${before} before`);
  for (const { out, cords } of frames)
    out.forEach((o, k) => {
      assert.ok(straight(o.points) || o.points.length > 2, shape(o.points));
      assert.equal(o.points[0].y, cords[k].a.y);
      assert.equal(o.points.at(-1).y, cords[k].b.y);
      assert.ok(
        Math.abs(o.points[0].x - cords[k].a.x) <= 17 && Math.abs(o.points.at(-1).x - cords[k].b.x) <= 17,
        'on its ports',
      );
    });
});

test('once the card is let go, every cord is on its best way', () => {
  const { frames, cards, pairs } = dragged(
    [card(0, 0), card(480, 480), card(960, 0)],
    [
      [0, 1],
      [1, 2],
    ],
    1,
    Array.from({ length: 60 }, (_, i) => [480 + i * 12, 480 - i * 4]),
  );
  const best = routes(
    cards,
    pairs.map(([i, j]) => ({ from: i, to: j, ...ends(cards, i, j) })),
  );
  assert.deepEqual(
    frames.at(-1).out.map((o) => shape(o.points)),
    best.map(shape),
  );
  assert.ok(frames.at(-1).out.every((o) => o.alpha === 1 && !o.old));
});

test('while a stack folds, the ways are found once, for where the cards arrive, and end there', () => {
  const steady = makeSteady(),
    pairs = [
      [0, 1],
      [0, 2],
    ],
    from = [card(0, 0), card(500, 600), card(1000, 100)],
    to = [card(0, 0), card(60, 420), card(700, 500)],
    cordsOf = (cards) => pairs.map(([i, j]) => ({ key: `${i} ${j}`, from: i, to: j, ...ends(cards, i, j) }));
  let looks = 0;
  const finder = (cards) => () => (looks++, routes(cards, cordsOf(cards)));
  steady.step({ cords: cordsOf(from), cards: from, find: finder(from), now: 0, moving: false });
  looks = 0;
  let now = 16;
  for (let i = 1; i <= 15; i++, now += 16) {
    const cards = from.map((c, k) => card(c.x + ((to[k].x - c.x) * i) / 15, c.y + ((to[k].y - c.y) * i) / 15)),
      cords = cordsOf(cards),
      out = steady.step({
        cords,
        cards,
        find: finder(cards),
        now,
        moving: true,
        goal: { cards: to, cords: cordsOf(to), find: finder(to) },
      });
    // Two cords in one socket lie a little to either side of its middle.
    out.forEach(({ points }, k) => {
      const [first, last] = [points[0], points.at(-1)];
      assert.ok(Math.hypot(first.x - cords[k].a.x, first.y - cords[k].a.y) < 4, 'starts at its socket');
      assert.ok(Math.hypot(last.x - cords[k].b.x, last.y - cords[k].b.y) < 4, 'ends at its socket');
    });
  }
  assert.equal(looks, 1);
  while (steady.busy() && now < 5000)
    steady.step({ cords: cordsOf(to), cards: to, find: finder(to), now: (now += 16), moving: false });
  assert.equal(looks, 1, 'and not again once they are there');
  const last = steady.step({ cords: cordsOf(to), cards: to, find: finder(to), now: now + 16, moving: false });
  assert.deepEqual(
    last.map((x) => shape(x.points)),
    routes(to, cordsOf(to)).map(shape),
  );
});

test('where finding the ways takes long, cards that glide don’t wait for it: it comes once they stand still', () => {
  const steady = makeSteady(),
    from = [card(0, 0), card(500, 600)],
    to = [card(0, 0), card(500, 900)],
    cordsOf = (cards) => [{ key: 'c', from: 0, to: 1, ...ends(cards, 0, 1) }];
  let looks = 0;
  const finder = (cards) => () => {
    looks++;
    for (const t = performance.now(); performance.now() - t < 12;);
    return routes(cards, cordsOf(cards));
  };
  steady.step({ cords: cordsOf(from), cards: from, find: finder(from), now: 0, moving: false });
  looks = 0;
  let now = 16;
  for (let i = 1; i <= 10; i++, now += 16) {
    const cards = [from[0], card(500, 600 + 30 * i)],
      cords = cordsOf(cards),
      goal = { cards: to, cords: cordsOf(to), find: finder(to) },
      [{ points }] = steady.step({ cords, cards, find: finder(cards), now, moving: true, goal });
    assert.ok(straight(points));
    assert.deepEqual([points[0].y, points.at(-1).y], [cords[0].a.y, cords[0].b.y], 'it stays in its sockets');
  }
  assert.equal(looks, 0);
  const last = steady.step({ cords: cordsOf(to), cards: to, find: finder(to), now: now + 1000, moving: false });
  assert.equal(looks, 1);
  assert.equal(last.length, 1);
});

test('a cord always has a plain way along the grid', () => {
  for (const b of [
    { x: 300, y: 400 },
    { x: 300, y: 5 },
    { x: -200, y: -300 },
    { x: 300, y: 50, side: true },
  ]) {
    const w = plain({ x: 0, y: 0 }, b);
    assert.ok(straight(w));
    assert.equal(w.length % 2, b.side ? 1 : 0);
  }
});

test('a cord that slides over to its new way while its card glides stays in its sockets', () => {
  const steady = makeSteady(),
    at = (x) => [card(0, 0), card(300 + x, 500)],
    cords = (cards) => [{ key: 'c', from: 0, to: 1, ...ends(cards, 0, 1) }],
    step = (x, goal, now) => {
      const cards = at(x),
        find = (l) => () => routes(l, cords(l));
      const [{ points }] = steady.step({
        cords: cords(cards),
        cards,
        find: find(cards),
        now,
        moving: !!goal,
        goal: goal && { cards: at(goal), cords: cords(at(goal)), find: find(at(goal)) },
      });
      return [points[0].x - 24, points.at(-1).x - (324 + x)];
    };
  step(0, 0, 0);
  for (const [i, x] of [15, 28, 36, 40].entries()) assert.deepEqual(step(x, 40, 16 * (i + 1)).map(Math.round), [0, 0]);
});
