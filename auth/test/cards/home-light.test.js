// A card's light on a real one at home: which addresses it may go to, and what the light's page is sent.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fadeAt, hueOf, lightAddress, makeCalm, makeHomeLight, message, spread } from '../../desk/cards/home-light.js';
import { safeLight } from '../../desk/cords/signals.js';
import { refusal, wild } from '../../desk/cords/patch.js';
import { migrate } from '../../desk/boards/layout.js';

test('only an address at home is taken', () => {
  assert.deepEqual(lightAddress(' wled.local/touch.htm '), {
    url: 'http://wled.local/touch.htm',
    origin: 'http://wled.local',
    host: 'wled.local',
  });
  assert.equal(lightAddress('http://LightBar.local:8080').origin, 'http://lightbar.local:8080');
  for (const yes of [
    '192.168.1.20',
    '10.0.0.4/x',
    '172.16.0.1',
    '172.31.255.1',
    '169.254.3.4',
    'localhost:8099/touch.htm',
    '127.0.0.1',
  ])
    assert.ok(lightAddress(yes), yes);
  for (const no of [
    '',
    null,
    'example.com',
    'https://wled.local',
    'javascript:alert(1)',
    'http://a@wled.local',
    'http://wled.local@example.com',
    'wled.local.example.com',
    '8.8.8.8',
    '172.32.0.1',
    '192.169.1.1',
    '100.64.0.1',
    '134744072',
    '0x08080808',
    '[::1]',
    'local',
    '.local',
    'file:///etc/passwd',
  ])
    assert.equal(lightAddress(no), null, String(no));
});

/** The page and the light's windows, with a clock of their own. */
function desk({ blocked = false } = {}) {
  let told = null,
    time = 1000,
    beat = null,
    next = null,
    runs = true,
    plugged = true,
    hear = null;
  const got = [],
    wins = [];
  const page = {
    addEventListener: (_, fn) => {
      hear = fn;
    },
    open: () => {
      if (blocked) return null;
      const win = {
        closed: false,
        opener: {},
        location: '',
        postMessage: (m, to) => {
          got.push({ ...m, to });
          told?.(m.light);
        },
      };
      wins.push(win);
      return win;
    },
  };
  const h = makeHomeLight(
    {},
    {
      page,
      from: () => (plugged ? 'sim' : null),
      runs: () => runs,
      now: () => time,
      every: (fn) => {
        beat = fn;
        return 1;
      },
      never: () => {
        beat = null;
      },
      later: (fn) => {
        next = { fn, at: time + 50 };
      },
    },
  );
  const pass = (ms) => {
    for (const end = time + ms; time < end;) {
      time++;
      if (next && next.at <= time) {
        const { fn } = next;
        next = null;
        fn();
      }
      if (time % 1000 === 0) beat?.();
    }
  };
  return {
    h,
    wins,
    got,
    pass,
    tell: (fn) => {
      told = fn;
    },
    time: () => time,
    is: (id = 'c') => h.is(id),
    answer: (e) =>
      hear({
        source: wins.at(-1),
        origin: 'http://wled.local',
        data: { hetu: 'light', v: 1, here: { name: 'WLED', blocks: 80 } },
        ...e,
      }),
    beat: (n = 1) => {
      for (; n > 0; n--) {
        time += 1000;
        beat?.();
      }
    },
    gone: (v) => {
      runs = !v;
    },
    unplug: () => {
      plugged = false;
      h.take('c', null);
    },
  };
}
const L = { v: 1, bar: 0, points: [{ level: 0.5 }], fade: 2, bend: 0, age: 0 },
  sent = (light) => ({ ...message(light), to: 'http://wled.local' });

test('light alone starts nothing: only a press opens the window', () => {
  const d = desk();
  assert.equal(d.h.take('c', L), true);
  d.beat(3);
  assert.equal(d.wins.length, 0);
  assert.deepEqual(d.got, []);
  assert.equal(d.is().on, false);
});

test('the light goes to that address only, at each change and again each second, with its age', () => {
  const d = desk();
  assert.equal(d.h.play('c', 'wled.local/touch.htm'), true);
  assert.equal(d.wins[0].opener, null, 'the light’s page can’t move the desk');
  assert.equal(d.wins[0].location, 'http://wled.local/touch.htm');
  d.h.take('c', L);
  d.beat();
  assert.deepEqual(d.got, [sent(L), sent({ ...L, age: 1 })]);
  d.answer({ origin: 'http://example.com' });
  d.answer({ source: {} });
  assert.equal(d.is().here, false, 'an answer from elsewhere doesn’t count');
  d.answer();
  assert.deepEqual(d.is(), { on: true, here: true, bad: '', note: '', blocks: 80 });
  d.h.stop('c');
  assert.equal(d.got.at(-1).light, null);
  assert.equal(d.is().on, false);
});

test('without a cord it says nothing, and plays on with the next one', () => {
  const d = desk();
  d.h.play('c', 'wled.local');
  d.h.take('c', L);
  d.unplug();
  const n = d.got.length;
  d.gone(true);
  d.beat(9);
  assert.equal(d.got.length, n);
  assert.ok(d.is().on);
  d.h.take('c', L);
  assert.equal(d.got.length, n + 1);
});

test('it ends with the window, the card before it or its own card, and says so', () => {
  const a = desk();
  a.h.play('c', 'wled.local');
  a.wins[0].closed = true;
  a.beat();
  assert.match(a.is().bad, /window was closed/);
  assert.ok(!a.is().on);
  const b = desk();
  b.h.play('c', 'wled.local');
  b.answer();
  b.gone(true);
  b.beat(2);
  b.gone(false);
  b.beat();
  assert.ok(b.is().on, 'a card that starts anew plays on');
  b.gone(true);
  b.beat(3);
  assert.ok(!b.is().on);
  assert.match(b.is().bad, /stopped/);
  const c = desk();
  c.h.play('c', 'wled.local');
  c.beat(25);
  assert.match(c.is().bad, /doesn’t answer/);
  c.answer();
  assert.equal(c.is().bad, '');
  c.h.keep(new Set());
  assert.equal(c.got.at(-1).light, null);
  assert.equal(c.is(), null);
});

test('one light plays from one card at a time', () => {
  const d = desk();
  d.h.play('c', 'wled.local');
  d.h.play('d', 'wled.local/x');
  assert.ok(!d.is('c').on);
  assert.match(d.is('c').bad, /another card/);
  assert.ok(d.is('d').on);
});

test('a wrong address or a blocked window is said', () => {
  const a = desk();
  assert.equal(a.h.play('c', 'example.com'), false);
  assert.match(a.is().bad, /home address/);
  assert.equal(a.wins.length, 0);
  const d = desk({ blocked: true });
  assert.equal(d.h.play('c', 'wled.local'), false);
  assert.match(d.is().bad, /pop-ups/);
  assert.ok(!d.is().on);
});

test('its picture follows the points and the fade', () => {
  const row = spread(
    [
      { at: 0, level: 0 },
      { at: 1, level: 1 },
    ],
    5,
  ).map(([v]) => v);
  assert.deepEqual(row, [0, 0.25, 0.5, 0.75, 1]);
  assert.deepEqual(
    spread([{ level: 1 }], 3).map(([v]) => v),
    [1, 1, 1],
  );
  assert.deepEqual(
    [fadeAt({ fade: 2, bend: 0 }, 1), fadeAt({ fade: 0, bend: 0 }, 0), fadeAt({ fade: 1, bend: 1 }, 0.5)],
    [0.5, 1, 0.0625],
  );
  const [r, g, b] = hueOf({ xy: [0.64, 0.33] });
  assert.ok(r === 1 && g < 0.1 && b < 0.1);
  assert.ok(hueOf({ cct: 6500 })[2] > hueOf({ cct: 2700 })[2]);
});

test('it takes light at the end of Touch and simulator’s circle, and no address goes in the board', () => {
  const T = { name: 'touch', type: 'touch', label: 'T' },
    G = { name: 'light', type: 'light', label: 'L' };
  const panes = [
    { id: 't', app: 'made', ports: { in: [G], out: [T] } },
    { id: 's', app: 'made', ports: { in: [T], out: [G] } },
    { id: 'c', app: 'homelight', at: 'wled.local', on: true },
  ];
  const l = {
      panes,
      cables: [
        { from: 't', out: 'touch', to: 's', in: 'touch' },
        { from: 's', out: 'light', to: 't', in: 'light' },
      ],
    },
    cord = { from: 's', out: 'light', to: 'c', in: 'light' };
  assert.equal(refusal(l, cord), '');
  assert.deepEqual(wild({ ...l, cables: [...l.cables, cord] }), []);
  const p = migrate({ v: 48, panes, cables: [] }).panes.find((x) => x.id === 'c');
  assert.ok(!('at' in p) && !('on' in p));
});

// ---------- flashing ----------
const at = (...rows) => rows.map(([at, level, xy]) => ({ at, level, ...(xy ? { xy } : {}) }));
const dark = { points: at([0, 0], [1, 0]) },
  full = { points: at([0, 1], [1, 1]) },
  RED = [0.64, 0.33],
  BLUE = [0.15, 0.06];
const spot = (x, wide = 0.04) => ({
  points: at([0, 0.02], [Math.max(0.001, x - wide), 0.02], [x, 1], [Math.min(0.999, x + wide), 0.02], [1, 0.02]),
});
/**
 * What a strip of 20 blocks shows of the messages it gets, worked out apart from the card's own count and looked at each 5 ms. It answers the most
 * flashes in any one second, of the whole strip and of one block, in red, green or blue. A flash is up and down again by a tenth of full light.
 */
function strip(d) {
  const N = 20,
    seen = Array.from({ length: 3 * N + 3 }, () => []);
  let go = null;
  const rgb = ({ level, xy }) => (xy ? hueOf({ xy }).map((v) => v ** 2.2 * level) : [level, level, level]);
  const lay = (pts) =>
    Array.from({ length: N }, (_, i) => {
      const x = (i + 0.5) / N,
        j = pts.findIndex((p) => (p.at ?? 1) >= x),
        b = pts[j < 0 ? pts.length - 1 : j],
        a = j > 0 ? pts[j - 1] : b,
        k = a === b ? 0 : (x - a.at) / (b.at - a.at);
      return rgb({ level: a.level + (b.level - a.level) * k, xy: (k < 0.5 ? a : b).xy });
    });
  const shows = () => {
    if (!go) return lay(dark.points);
    const k = fadeAt(go.l, go.l.age + (d.time() - go.t) / 1000);
    return go.to.map((c, i) => c.map((v, j) => (go.from[i][j] ** (1 / 2.8) * (1 - k) + v ** (1 / 2.8) * k) ** 2.8));
  };
  let same = '';
  d.tell((l) => {
    if (!l) return;
    const { age, ...rest } = l;
    if (JSON.stringify(rest) === same) return;
    same = JSON.stringify(rest);
    go = { from: l.from ? lay(l.from) : shows(), to: lay(l.points), l, t: d.time() };
  });
  const look = () => {
    const now = shows().flat();
    [0, 1, 2].forEach((j) => now.push(now.filter((_, i) => i < 3 * N && i % 3 === j).reduce((a, b) => a + b) / N));
    now.forEach((v, i) => seen[i].push([d.time(), v]));
  };
  const most = (list) => {
    let ref = list[0][1],
      way = 0;
    const swings = [];
    for (const [t, v] of list) {
      const s = Math.sign(v - ref);
      if (s === way) ref = v;
      else if (Math.abs(v - ref) >= 0.1) {
        way = s;
        ref = v;
        swings.push(t);
      }
    }
    return Math.max(0, ...swings.map((t) => swings.filter((x) => x >= t && x < t + 995).length)) / 2;
  };
  return {
    run: (ms) => {
      for (let i = 0; i < ms; i += 5) {
        d.pass(5);
        look();
      }
    },
    whole: () => Math.max(...seen.slice(-3).map(most)),
    block: () => Math.max(...seen.slice(0, -3).map(most)),
    now: () => shows().map((c) => c[0]),
  };
}
/** Play lights in turns, one each `every` ms. between(n): what else happens before the nth. */
function flicker(lights, { every = 35, ms = 6000, between = () => {} } = {}) {
  const d = desk(),
    s = strip(d);
  d.h.play('c', 'wled.local');
  for (let n = 0; n * every < ms; n++) {
    between(d, n);
    d.h.take('c', safeLight(lights[n % lights.length]));
    s.run(every);
  }
  return { d, s };
}

test('the whole strip flashes once a second at most in the usual patterns, and a block three times', () => {
  const half = (a, b, more = {}) => ({
      points: at([0, a, more.a], [0.499, a, more.a], [0.501, b, more.b], [1, b, more.b]),
    }),
    all = (xy) => ({ points: at([0, 1, xy], [1, 1, xy]) });
  const tries = {
    'dark and full': [[dark, full]],
    'slower': [[dark, full], { every: 150 }],
    'with fades': [
      [
        { ...dark, fade: 0.1 },
        { ...full, fade: 0.1, bend: 0.5 },
      ],
      { every: 100 },
    ],
    'from another light': [
      [
        { ...full, from: dark.points },
        { ...full, from: dark.points, fade: 0.03 },
      ],
    ],
    'a jump back in one fade': [
      [
        { ...dark, from: full.points, fade: 0.3 },
        { ...dark, from: full.points, fade: 0.31 },
      ],
      { every: 200 },
    ],
    'two halves in turns': [[half(0, 1), half(1, 0)]],
    'red and blue': [[all(RED), all(BLUE)]],
    'red and dark': [[all(RED), dark]],
    'halves of red and blue': [[half(1, 1, { a: RED, b: BLUE }), half(1, 1, { a: BLUE, b: RED })]],
    'one block': [[spot(0.525, 0.03), dark]],
    'stopped and started': [
      [dark, full],
      {
        between: (d, n) => {
          if (n % 3 === 2) {
            d.h.stop('c');
            d.h.play('c', 'wled.local');
          }
        },
      },
    ],
    'its cord pulled': [
      [dark, full],
      {
        between: (d, n) => {
          if (n % 2) d.h.take('c', null);
        },
      },
    ],
    'the card closed and put back': [
      [dark, full],
      {
        between: (d, n) => {
          if (n % 4 === 3) {
            d.h.keep(new Set());
            d.h.play('c', 'wled.local');
          }
        },
      },
    ],
  };
  for (const [name, [lights, how]] of Object.entries(tries)) {
    const { s } = flicker(lights, how);
    assert.ok(s.whole() <= 1, `${name}: the whole strip ${s.whole()} times`);
    assert.ok(s.block() <= 3, `${name}: a block ${s.block()} times`);
  }
  assert.ok(flicker([dark, full]).s.whole() === 1, 'and it isn’t simply dark');
  assert.ok(flicker([half(0, 1), half(1, 0)]).s.block() <= 1, 'halves count as the whole strip');
});

test('parts that take turns, or change at random, never bring the whole strip over two flashes a second', () => {
  let seed = 11;
  const next = () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
  const parts = (levels, fade) => ({
    fade,
    points: levels.flatMap((level, i) => [
      { at: i / levels.length + 1e-4, level },
      { at: (i + 1) / levels.length - 1e-4, level },
    ]),
  });
  for (const n of [4, 5, 10])
    for (const every of [40, 120])
      for (const fade of [0, 0.1])
        for (const [name, lights] of [
          [
            'in turn',
            Array.from({ length: n }, (_, k) =>
              parts(
                Array.from({ length: n }, (_, i) => (i === k ? 1 : 0.02)),
                fade,
              ),
            ),
          ],
          [
            'at random',
            Array.from({ length: 60 }, () =>
              parts(
                Array.from({ length: n }, () => (next() < 0.5 ? 0 : next())),
                fade,
              ),
            ),
          ],
        ]) {
          const { s } = flicker(lights, { every, ms: 4000 }),
            said = `${n} parts ${name}, each ${every} ms, fade ${fade}`;
          assert.ok(s.whole() <= 2, `${said}: the whole strip ${s.whole()} times`);
          assert.ok(s.block() <= 3, `${said}: a block ${s.block()} times`);
        }
});

test('the newest light still gets there, and a finger isn’t slowed', () => {
  const { d, s } = flicker([dark, full], { ms: 1015 });
  s.run(1500);
  assert.ok(s.now().every((v) => v === 0 || v === 1));
  assert.equal(s.now()[0], d.got.at(-1).light.points[0].level);
  const last = desk(),
    l = strip(last);
  last.h.play('c', 'wled.local');
  for (const x of [full, dark, full, dark]) {
    last.h.take('c', safeLight(x));
    l.run(35);
  }
  last.h.take('c', safeLight({ points: [{ level: 0.6 }] }));
  l.run(1200);
  assert.ok(l.now().every((v) => Math.abs(v - 0.6) < 1e-6));
  // A finger along the strip and back in two seconds: each place goes out at once.
  const f = desk();
  f.h.play('c', 'wled.local');
  f.pass(1100);
  f.got.length = 0;
  let n = 0;
  for (let i = 0; i <= 60; i++) {
    const x = i <= 30 ? i / 30 : 2 - i / 30;
    f.h.take('c', safeLight(spot(0.1 + 0.8 * x)));
    n++;
    f.pass(33);
  }
  assert.ok(
    f.got.filter((m) => m.light.points.length === 5 && m.light.age === 0).length === n,
    `${f.got.length} of ${n}`,
  );
});

test('hold isn’t passed on, and when it’s over nothing more is sent', () => {
  const d = desk();
  d.h.play('c', 'wled.local');
  d.h.take('c', safeLight({ ...full, hold: 2 }));
  assert.ok(!('hold' in d.got[0].light));
  d.pass(3100);
  const n = d.got.length;
  d.pass(4000);
  assert.equal(d.got.length, n);
  d.h.take('c', safeLight(full));
  assert.equal(d.got.length, n + 1);
});

test('what was sent long ago doesn’t hold the next one back', () => {
  const c = makeCalm(10);
  let t = 0;
  for (const x of [full, dark, full, dark]) {
    assert.ok(c.try(safeLight(x), t));
    t += 1100;
  }
});

test('faint flicker from the dark is held back too, thin points on a longer strip as well, and a candle isn’t', () => {
  /** How often a light and a dark one really took turns in four seconds, on a strip counted at n blocks. */
  const turns = (n, bright, none) => {
    const c = makeCalm(n);
    let was = null,
      k = 0;
    for (let i = 0; i < 100; i++) {
      const x = i % 3 ? bright : none;
      if (c.try(safeLight(x), 2000 + i * 40)) {
        if (was && was !== x) k++;
        was = x;
      }
    }
    return k;
  };
  assert.ok(turns(80, { points: [{ level: 0.095 }] }, { points: [{ level: 0 }] }) <= 9);
  // 21 thin points between the places of 80 blocks: on a strip of 160 they light a quarter of it.
  const thin = (v) => ({
    points: Array.from({ length: 21 }, (_, i) => {
      const x = i / 20;
      return [
        { at: Math.max(0, x - 0.0055), level: 0 },
        { at: x, level: v },
        { at: Math.min(1, x + 0.0055), level: 0 },
      ];
    }).flat(),
  });
  assert.ok(turns(160, thin(1), thin(0)) <= 9);
  assert.ok(
    turns(80, thin(1), thin(0)) > 30,
    '80 places don’t see them, so it counts at the blocks the light says it has',
  );
  // A candle: around 0.3, a tenth up and down, five times a second.
  const candle = makeCalm(80);
  let held = 0,
    v = 0.3,
    to = 0.3,
    seed = 7;
  const next = () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
  for (let i = 0; i < 750; i++) {
    if (i % 5 === 0) to = 0.2 + 0.2 * next();
    v += (to - v) * 0.35;
    if (!candle.try(safeLight({ points: [{ level: v }] }), 2000 + i * 40)) held++;
  }
  assert.ok(held < 60, `${held} of 750 held`);
});
