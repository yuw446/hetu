import { test } from 'node:test';
import assert from 'node:assert/strict';
import { routes } from '../../desk/cords/route.js';
import { makeSteady, plain, stretch } from '../../desk/boards/steady.js';
import { heldTo, makeSides, MOST, shownSockets, stackSockets } from '../../desk/cords/sides.js';
import {
  CONTROLS,
  MAX_CONTROLS,
  dropControls,
  plugged,
  portsOf,
  refusal,
  safeControls,
  stepOf,
  stepsIn,
  withControl,
} from '../../desk/cords/patch.js';
import { LAYOUT_VERSION, keepLook, migrate } from '../../desk/boards/layout.js';
import { merge } from '../../desk/boards/merge.js';
import { cordPaths } from '../../desk/boards/map.js';
import { DatabaseSync } from 'node:sqlite';
import { makeDesk } from '../../src/boards/desk.js';
import { makeMade } from '../../src/custom/made.js';

const pane = (id, app, more = {}) => ({ id, app, x: 0, y: 0, w: 336, h: 288, ...more });
const cord = (from, out, to, into) => ({ from, out, to, in: into });
const ATTACK = CONTROLS.env.find((c) => c.name === 'at-attack'),
  RAIN = { name: 'at-rain', type: 'number', label: 'Rain' };
const driven = () => ({
  panes: [pane('sl', 'slider'), pane('env', 'env', { y: 400, controls: [ATTACK], sockets: true })],
  cables: [cord('sl', 'level', 'env', 'at-attack')],
});
const slider = portsOf(pane('sl', 'slider')).out[0].name;

test('a cord to a control arrives from the left, straight along the grid and around the cards', () => {
  const cards = [
      { x: 0, y: 0, w: 288, h: 144 },
      { x: 480, y: 0, w: 336, h: 288 },
    ],
    inside = (p, q, c) =>
      Math.max(p.x, q.x) > c.x &&
      Math.min(p.x, q.x) < c.x + c.w &&
      Math.max(p.y, q.y) > c.y &&
      Math.min(p.y, q.y) < c.y + c.h;
  for (const b of [
    { x: 460, y: 100, side: true },
    { x: 460, y: 220, side: true },
    { x: -20, y: 60, side: true },
  ]) {
    const [w] = routes(cards, [{ from: 'a', to: 'b', a: { x: 24, y: 144 }, b }]);
    assert.deepEqual(w.at(-1), { x: b.x, y: b.y });
    assert.ok(w.at(-2).y === b.y && w.at(-2).x < b.x, 'from the left');
    assert.ok(w[1].y > w[0].y, 'leaves downwards');
    w.slice(1).forEach((q, i) => {
      assert.ok(q.x === w[i].x || q.y === w[i].y);
      assert.ok(!cards.some((c) => inside(w[i], q, c)), JSON.stringify(w));
    });
  }
});
test('cords from the side keep apart, next to ones from above', () => {
  const cards = [
      { x: 0, y: 0, w: 288, h: 144 },
      { x: 480, y: 200, w: 336, h: 288 },
    ],
    a = { x: 24, y: 144 };
  const ways = routes(cards, [
    { from: 's', to: 'x', a, b: { x: 460, y: 276, side: true } },
    { from: 's', to: 'x', a, b: { x: 460, y: 276, side: true } },
    { from: 's', to: 'y', a, b: { x: 504, y: 200 } },
  ]);
  assert.ok(Math.abs(ways[0].at(-1).y - ways[1].at(-1).y) >= 4);
  assert.ok(ways[2].at(-2).y < ways[2].at(-1).y);
});
test('a cord keeps its way while its card moves, and takes a new one when it arrives by another side', () => {
  const steady = makeSteady(),
    cards = [
      { x: 0, y: 0, w: 288, h: 144 },
      { x: 480, y: 0, w: 336, h: 288 },
    ];
  let now = 0;
  const step = (b) => {
    const cords = [{ key: 'k', from: 'a', to: 'b', a: { x: 24, y: 144 }, b }];
    now += 16;
    return steady.step({ cords, cards, find: () => routes(cards, cords), now, moving: true })[0].points;
  };
  step({ x: 460, y: 100, side: true });
  const moved = step({ x: 463, y: 107, side: true });
  assert.deepEqual(moved.at(-1), { x: 463, y: 107 });
  assert.equal(moved.at(-2).y, 107);
  moved.slice(1).forEach((q, i) => assert.ok(q.x === moved[i].x || q.y === moved[i].y));
  const above = step({ x: 504, y: 0 });
  assert.equal(above.at(-1).x, 504);
  assert.equal(above.at(-2).x, 504);
});

test('over six, the sockets with a cord stay and the rest go behind one tab', () => {
  const all = Array.from({ length: 16 }, (_, i) => ({ name: `at-${i}` })),
    names = (s) => [s.tabs.length, s.rest.length];
  assert.deepEqual(names(shownSockets(all, new Set(['at-3']), false)), [0, 16], 'put away');
  assert.deepEqual(names(shownSockets(all.slice(0, MOST), new Set(), true)), [6, 0]);
  assert.deepEqual(
    shownSockets(all, new Set(['at-3', 'at-9']), true).tabs.map((c) => c.name),
    ['at-3', 'at-9'],
  );
  assert.deepEqual(names(shownSockets(all, new Set(all.map((c) => c.name)), true)), [5, 11]);
});
test('sockets are level with their controls, never on each other, and stay on the card', () => {
  assert.deepEqual(stackSockets([100, 200], [22, 22], 0, 300), [100, 200]);
  const near = stackSockets([150, 150, 150, 150], [22, 22, 22, 22], 0, 300);
  near.slice(1).forEach((y, i) => assert.ok(y - near[i] >= 24));
  assert.ok(Math.abs((near[0] + near[3]) / 2 - 150) <= 2);
  const low = stackSockets([290, 290], [22, 22], 0, 300);
  assert.ok(low[1] + 11 <= 300);
  const full = stackSockets([10, 20, 30], [22, 22, 22], 50, 90);
  assert.ok(full[0] - 11 >= 50, 'on a short card they start at the top');
});

test('a cord goes into a control of the right kind, takes the last one’s place, and stays on its own board', () => {
  const l = {
      panes: [pane('sl', 'slider'), pane('s2', 'slider'), pane('btn', 'button'), pane('env', 'env')],
      cables: [],
    },
    c = cord('sl', slider, 'env', 'at-attack');
  assert.notEqual(refusal(l, c), '', 'not known yet');
  const w = withControl(l, 'env', ATTACK);
  assert.equal(refusal(w, c), '');
  assert.equal(l.panes[3].controls, undefined);
  assert.match(refusal(w, cord('btn', 'trigger', 'env', 'at-attack')), /takes number/);
  w.cables = plugged(w, c);
  assert.deepEqual(plugged(w, cord('s2', slider, 'env', 'at-attack')), [cord('s2', slider, 'env', 'at-attack')]);
  const nested = { panes: [pane('sl', 'slider'), pane('b.env', 'env', { controls: [ATTACK] })], cables: [] };
  assert.match(refusal(nested, cord('sl', slider, 'b.env', 'at-attack')), /board of its own/);
});
test('what a custom card says of its controls is checked', () => {
  assert.deepEqual(
    safeControls([
      RAIN,
      RAIN,
      { name: 'rain', type: 'number' },
      { name: 'at-Bad', type: 'number' },
      { name: 'at-x', type: 'video' },
      null,
      { name: 'at-go', type: 'trigger', label: 'x'.repeat(99) },
    ]).map((c) => [c.name, c.label.length]),
    [
      ['at-rain', 4],
      ['at-go', 40],
    ],
  );
  assert.equal(
    safeControls(Array.from({ length: 99 }, (_, i) => ({ name: `at-${i}`, type: 'number' }))).length,
    MAX_CONTROLS,
  );
  assert.deepEqual(safeControls([RAIN], 'env'), [], 'a built-in card has only its own');
  assert.deepEqual(safeControls([RAIN], 'note'), []);
});

test('a board keeps its cords into controls, and only controls that have one', () => {
  const l = migrate(driven());
  assert.equal(l.v, LAYOUT_VERSION);
  assert.equal(l.cables.length, 1);
  assert.equal(l.panes[1].controls.length, 1);
  assert.equal(l.panes[1].sockets, true);
  assert.deepEqual(migrate(l), l);
  const out = migrate({ ...driven(), cables: [] });
  assert.equal(out.panes[1].controls, undefined);
  assert.equal(out.panes[1].sockets, true);
  const lost = driven();
  delete lost.panes[1].controls;
  assert.equal(migrate(lost).cables.length, 0, 'a cord into nothing');
  const d = driven();
  d.cables = [];
  dropControls(d);
  assert.equal(d.panes[1].controls, undefined);
});
test('a page from before controls doesn’t take their cords away', () => {
  const stored = migrate(driven()),
    old = { ...structuredClone(stored), v: 30, cables: [] };
  delete old.panes[1].controls;
  delete old.panes[1].sockets;
  const kept = migrate(keepLook(old, stored));
  assert.deepEqual(kept.cables, stored.cables);
  assert.deepEqual(kept.panes[1].controls, [ATTACK]);
  assert.equal(kept.panes[1].sockets, true);
  assert.equal(
    migrate(keepLook({ ...old, panes: old.panes.slice(1) }, stored)).cables.length,
    0,
    'its slider was closed there',
  );
  assert.equal(migrate(keepLook({ ...old, v: 32 }, stored)).cables.length, 0, 'a new page means it');
});
test('two devices each plug into a control of one card, and both cords stay', () => {
  const base = migrate({ panes: [pane('sl', 'slider'), pane('m', 'made', { made: 'abc123', y: 400 })], cables: [] });
  const with1 = (c) => {
    const l = structuredClone(base);
    l.panes[1].controls = [c];
    l.cables = [cord('sl', slider, 'm', c.name)];
    return l;
  };
  const m = migrate(merge(base, with1(RAIN), with1({ name: 'at-wind', type: 'number', label: 'Wind' })));
  assert.deepEqual(m.cables.map((c) => c.in).sort(), ['at-rain', 'at-wind']);
});
test('a trigger goes into one pad, and a number doesn’t', () => {
  const pad = CONTROLS.pads[0],
    l = withControl({ panes: [pane('btn', 'button'), pane('sl', 'slider'), pane('p', 'pads')], cables: [] }, 'p', pad);
  assert.equal(CONTROLS.pads.length, 16);
  assert.equal(refusal(l, cord('btn', 'trigger', 'p', pad.name)), '');
  assert.match(refusal(l, cord('sl', slider, 'p', pad.name)), /takes trigger/);
});

test('an agent can’t plug into a control, not even one that has a cord', () => {
  const E = 'fran@example.com',
    db = new DatabaseSync(':memory:'),
    desk = makeDesk({ db }),
    made = makeMade({ db, desk }),
    here = () => desk.list(E).find((b) => b.id === 'desk');
  const l = driven();
  l.panes.push(pane('s2', 'slider', { y: 800 }));
  assert.equal(desk.put(E, 'desk', { ...here(), layout: l }).status, 200);
  for (const into of ['at-attack', 'at-decay'])
    assert.match(
      made.tool(E, 'board_cords', { board: 'desk', plug: [cord('s2', 'level', 'env', into)] }).message,
      /Only Fran plugs something into a control/,
      into,
    );
  assert.deepEqual(
    here().layout.cables.map((c) => [c.from, c.in]),
    [['sl', 'at-attack']],
    'the cord that was there stays',
  );
});
test('a control’s name from a card’s code is one plain line that a board file takes', () => {
  const label = (v) => safeControls([{ ...RAIN, label: v }])[0].label;
  assert.equal(label('Rain\n\u202Ein\u2028 a\u200B cup'), 'Rain in a cup');
  assert.equal(label('\u200E\n'), 'rain');
  assert.equal(label(`${'x'.repeat(39)} y`), 'x'.repeat(39));
  assert.equal(label(label('a\tb')), 'a b');
});
test('on a small map a cord into a control arrives at the card’s left side too', () => {
  const l = driven(),
    rooms = l.panes.map(({ id, x, y, w, h }) => ({ id, x, y, w, h })),
    [d] = cordPaths(l, rooms, [{ from: 'sl', to: 'env', out: 'sl level', in: 'env at-attack' }]);
  const [x, y] = d
    .match(/-?[\d.]+/g)
    .slice(-2)
    .map(Number);
  assert.deepEqual([x, y], [0, 472]);
});

test('from far away a cord ends where its socket closed up to', () => {
  const layout = {
    panes: [
      { id: 's', app: 'slider', x: 0, y: 0, w: 288, h: 168 },
      { id: 'f', app: 'filter', x: 480, y: 0, w: 336, h: 288 },
    ],
    cables: [{ from: 's', out: 'level', to: 'f', in: 'amount' }],
  };
  const to = (closed) =>
    Number(
      cordPaths(layout, layout.panes, [{ from: 's', to: 'f', out: 's level', in: 'f amount' }], false, closed)[0]
        .match(/-?[\d.]+/g)
        .at(-2),
    );
  assert.deepEqual([to(false), to(true)], [480 + 72, 480 + 24]);
});
test('a cord that moves a control many times a second leaves its socket’s button alone', () => {
  // Just enough of a page to count what is made and taken away.
  let made = 0,
    swaps = 0;
  const el = (tag, attrs = {}, ...kids) => {
    made++;
    const node = {
      tag,
      style: {},
      dataset: {},
      classList: { toggle() {} },
      children: kids.flat(),
      textContent: '',
      isConnected: false,
      attrs,
      title: attrs.title || '',
      setAttribute(k, v) {
        attrs[k] = v;
      },
      getAttribute: (k) => attrs[k] ?? null,
      replaceChildren(...now) {
        swaps++;
        this.children = now;
      },
      append(...more) {
        this.children.push(...more);
        for (const x of more) x.isConnected = true;
      },
      remove() {
        this.isConnected = false;
      },
      querySelector(q) {
        return this.children.find((x) => x.attrs?.class === q.slice(1));
      },
    };
    return node;
  };
  let value = 0,
    label = 'Baseline',
    at = null;
  const pressed = [];
  const sides = makeSides(
    { el, icon: () => el('svg'), kindMark: () => el('svg'), isLive: () => true },
    {
      layout: () => ({ cables: [{ from: 'w', out: 'level', to: 'c', in: 'at-base' }] }),
      controls: () => [{ name: 'at-base', type: 'number', label, value }],
      inside: () => new Map(at ? [['at-base', at]] : []),
      bar: () => false,
      press: (p) => pressed.push(p),
      list() {},
      menu() {},
    },
  );
  const card = el('article'),
    pane = (more) => ({ id: 'c', w: 300, h: 300, sockets: true, ...more });
  sides.show(card, pane());
  const root = card.children[0],
    [tab, socket] = root.children,
    first = { made, swaps };
  for (value = 0.1; value < 1; value += 0.1) sides.show(card, pane()); // its slider is folded away, so its place isn't known
  assert.deepEqual({ made, swaps }, first, 'nothing is made anew');
  at = { x: 0, y: 200, w: 10, h: 10 };
  label = 'Lowest';
  sides.show(card, pane());
  assert.deepEqual({ made, swaps }, first);
  assert.equal(root.children[1], socket);
  assert.equal(socket.querySelector('.side-name').textContent, 'Lowest');
  assert.equal(socket.title, 'Lowest (number)');
  assert.equal(parseFloat(socket.style.top) + parseFloat(socket.style.height) / 2, 205, 'it moves to its control');
  socket.title = '';
  socket.dataset.tip = 'Lowest (number)';
  value = 0.5;
  sides.show(card, pane());
  assert.equal(socket.title, '', 'the tip that play mode put by stays put by');
  label = 'Floor';
  sides.show(card, pane());
  assert.deepEqual([socket.title, socket.dataset.tip], ['', 'Floor (number)']);
  const now = pane({ x: 5 });
  sides.show(card, now);
  tab.attrs.onclick({ currentTarget: tab });
  assert.equal(pressed[0], now, 'a press gets the card as it is now');
});

const INKS = { name: 'at-inks', type: 'list', label: 'Colors' },
  made = (id, more = {}) => pane(id, 'made', { made: 'abc123', ...more });
const giver = {
  ports: {
    in: [],
    out: [
      { name: 'step', type: 'text', label: 'Step' },
      { name: 'level', type: 'number', label: 'Level' },
    ],
  },
};
const stepped = () => ({
  panes: [made('st', giver), made('m', { made: 'def456', x: 600, controls: [INKS] })],
  cables: [cord('st', 'step', 'm', 'at-inks')],
});
const press = (total, more = {}) => JSON.stringify({ kind: 'step', step: 1, total, from: 'a1', at: 1000, ...more });

test('a list takes steps from custom cards only, from several at once, and no built-in card has one', () => {
  const l = withControl(
    {
      panes: [
        made('st', giver),
        made('s2', giver),
        pane('n', 'note', { piece: 'abc' }),
        pane('btn', 'button'),
        made('m', { made: 'def456' }),
      ],
      cables: [],
    },
    'm',
    INKS,
  );
  assert.equal(refusal(l, cord('st', 'step', 'm', 'at-inks')), '');
  for (const c of [
    cord('n', 'text', 'm', 'at-inks'),
    cord('btn', 'trigger', 'm', 'at-inks'),
    cord('st', 'level', 'm', 'at-inks'),
  ])
    assert.match(refusal(l, c), /goes on by steps/, c.from + c.out);
  l.cables = plugged(l, cord('st', 'step', 'm', 'at-inks'));
  assert.equal(plugged(l, cord('s2', 'step', 'm', 'at-inks')).length, 2);
  for (const app of Object.keys(CONTROLS)) assert.deepEqual(safeControls([INKS], app), [], app);
});
test('only a step is a step', () => {
  assert.deepEqual(stepOf(press(4)), { step: 1, total: 4, from: 'a1', at: 1000 });
  for (const t of [
    '',
    'hello',
    '3',
    'null',
    '[]',
    '{',
    press(1.5),
    press('4'),
    press(1e12),
    press(1, { step: 0.5 }),
    press(1, { from: '' }),
    press(1, { from: 'a b' }),
    press(1, { from: 'x'.repeat(41) }),
    press(1, { at: null }),
    press(1, { kind: 'go' }),
    press(1, { more: 'x'.repeat(400) }),
    undefined,
    4,
  ])
    assert.equal(stepOf(t), null, String(t).slice(0, 60));
});
test('no press is lost and none is done twice', () => {
  const seen = new Map(),
    at = (list, now = 1100) => stepsIn(list, seen, now);
  assert.equal(at([press(7)]), 1, 'just pressed');
  assert.equal(at([press(7)]), 0, 'the same text again');
  assert.equal(at([press(10)]), 3, 'two presses between were never seen');
  assert.equal(at([press(8, { step: -2 })]), -2);
  assert.equal(at([press(8), press(5, { from: 'b2', step: 5 })]), 5, 'a second card');
  assert.equal(at([press(9), press(4, { from: 'b2' })]), 0, 'one on, one back');
  assert.equal(stepsIn([press(7)], new Map(), 60_000), 0, 'an old press, when a board opens');
  assert.equal(at(['words']), 0);
});
test('a board keeps a cord into a list, also from a page that doesn’t know lists', () => {
  const l = migrate(stepped());
  assert.equal(l.cables.length, 1);
  assert.deepEqual(l.panes[1].controls, [INKS]);
  assert.deepEqual(migrate(l), l);
  const old = { ...structuredClone(l), v: 58, cables: [] };
  delete old.panes[1].controls;
  const kept = migrate(keepLook(old, l));
  assert.deepEqual(kept.cables, l.cables);
  assert.deepEqual(kept.panes[1].controls, [INKS]);
  assert.equal(
    migrate(keepLook({ ...old, panes: old.panes.slice(1) }, l)).cables.length,
    0,
    'the card that steps was closed there',
  );
  assert.equal(migrate(keepLook({ ...old, v: 59 }, l)).cables.length, 0, 'a new page means it');
});

test('a cord from a part of an answer leaves to the right, and arrives from above or at a control', () => {
  const cards = [
      { x: 0, y: 0, w: 336, h: 288 },
      { x: 480, y: 0, w: 336, h: 288 },
      { x: 0, y: 400, w: 336, h: 288 },
    ],
    a = { x: 356, y: 105, side: true },
    ends = [
      { x: 504, y: 0 },
      { x: 24, y: 400 },
      { x: 460, y: 220, side: true },
    ];
  const straight = (w) => w.slice(1).forEach((q, i) => assert.ok(q.x === w[i].x || q.y === w[i].y, JSON.stringify(w)));
  for (const b of ends) {
    const [w] = routes(cards, [{ from: 'a', to: 'b', a, b }]);
    assert.deepEqual(w[0], { x: a.x, y: a.y });
    assert.ok(w[1].x > w[0].x && w[1].y === w[0].y, 'to the right');
    straight(w);
    for (const by of [
      { x: 0, y: 40 },
      { x: 7, y: -30 },
    ]) {
      // Its row scrolls, or its card is dragged: the way goes along, or a plain one takes its place.
      const from = { ...a, x: a.x + by.x, y: a.y + by.y },
        moved = stretch(w, by, { x: 0, y: 0 }) || plain(from, b);
      assert.deepEqual([moved[0].x, moved[0].y, moved.at(-1).x, moved.at(-1).y], [from.x, from.y, b.x, b.y]);
      assert.ok(moved[1].x > moved[0].x && moved[1].y === moved[0].y);
      straight(moved);
    }
  }
  const both = routes(
    cards,
    ends.map((b, i) => ({ from: 'a', to: `${i}`, a, b })),
  );
  const at = both.map((w) => w[0].y).sort((x, y) => x - y);
  assert.ok(at[1] - at[0] >= 4 && at[2] - at[1] >= 4, 'side by side in one socket');
});
test('a socket is held at the edge of the list its row has left, and says which way it went', () => {
  assert.deepEqual(heldTo(150, 100, 200), { at: 150, away: '' });
  assert.deepEqual(heldTo(20, 100, 200), { at: 100, away: 'up' });
  assert.deepEqual(heldTo(400, 100, 200), { at: 200, away: 'down' });
});
test('on a small map a cord from a part of an answer starts at the card’s right side', () => {
  const l = {
      panes: [
        pane('a', 'api', { picks: [{ port: 'p1', name: 'temp', path: ['now', 'temp'] }] }),
        pane('n', 'note', { piece: 'x', x: 600 }),
      ],
      cables: [cord('a', 'p1', 'n', 'text')],
    },
    [d] = cordPaths(l, l.panes, [{ from: 'a', to: 'n', out: 'a p1', in: 'n text' }]);
  assert.equal(Number(d.match(/-?[\d.]+/)[0]), 336);
});
