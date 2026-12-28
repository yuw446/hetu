import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  BOARDS,
  EDGES,
  contrast,
  dashesOf,
  dotsOf,
  edged,
  gapsOf,
  lengthOf,
  restOf,
  isEdge,
  isEdgeColour,
  shades,
} from '../../desk/cards/edge.js';
import { COLOURS } from '../../desk/cards/dress.js';
import { keepLook, migrate, LAYOUT_VERSION } from '../../desk/boards/layout.js';
import { did } from '../../desk/boards/history.js';
import { lineAt, LEAVES, MAX_SCALE } from '../../desk/boards/camera.js';
import { deskFile } from '../source.js';

test('a card’s dots are always the same, and another card’s are others', () => {
  assert.deepEqual(dotsOf('p-k3x9a2mq'), [6, 1, 4, 3, 2, 4, 6], 'borders people know by sight would change');
  assert.deepEqual(dotsOf('p-board.p-k3x9a2mq'), dotsOf('p-k3x9a2mq'), 'the same inside a board card');
  const ids = Array.from({ length: 2000 }, (_, i) => `p-${i.toString(36)}`),
    all = new Set(ids.map((id) => dotsOf(id).join()));
  assert.ok(all.size > 1980, `${all.size} of 2000 differ`);
  for (const id of ids) for (const n of dotsOf(id)) assert.ok(n >= 1 && n <= 6);
  for (let i = 0; i < 7; i++) assert.equal(new Set(ids.map((id) => dotsOf(id)[i])).size, 6);
});
test('the dashes come round to the same length, so filled and open dots stay on each other', () => {
  for (const groups of [
    [1, 2, 3, 4, 5, 6, 7],
    [7, 7, 7, 7, 7, 7, 7],
    [2, 2, 2, 2, 2, 2, 2],
    [1, 1, 1, 1, 1, 1, 1],
    dotsOf('p-1'),
  ]) {
    const { all, open, line } = dashesOf(groups),
      sum = (m) => m.dash.reduce((a, b) => a + b, 0),
      whole = groups.reduce((a, n) => a + n * 10 + 10, 0);
    for (const m of [all, open, line].filter(Boolean)) {
      assert.ok(Math.abs(sum(m) - whole) < 1e-9);
      assert.equal(m.dash.length % 2, 0);
      assert.ok(m.dash.every((n) => n >= 0));
    }
    assert.equal(
      all.dash.length / 2,
      groups.reduce((a, b) => a + b, 0),
    );
    assert.equal(
      (open?.dash.length || 0) / 2,
      groups.filter((n) => n % 2).reduce((a, b) => a + b, 0),
    );
    assert.equal((line?.dash.length || 0) / 2, groups.filter((n) => n > 1).length);
  }
});
/** Where the strokes of some dashes start, over an edge of this length. */
const starts = ({ dash, from }) =>
  dash
    .filter((_, i) => i % 2 === 0)
    .map((_, i) => +(from + dash.slice(0, 2 * i).reduce((a, b) => a + b, 0)).toFixed(6));
test('dots by a socket are left out, and all the others stay where they are', () => {
  const size = { w: 480, h: 300 },
    length = lengthOf(size),
    groups = dotsOf('p-k3x9a2mq'),
    out = (gaps) => (s) => gaps.some(([from, to]) => [s, s + length].some((x) => x > from && x < to));
  const whole = dashesOf(groups, length),
    gaps = gapsOf(size, [
      { side: 'top', at: 119, wide: 22 },
      { side: 'left', at: 76, wide: 48 },
    ]),
    some = dashesOf(groups, length, out(gaps));
  assert.equal(gaps.length, 2);
  assert.deepEqual(
    starts(some.all),
    starts(whole.all).filter((s) => !out(gaps)(s)),
  );
  assert.deepEqual(
    starts(some.open),
    starts(whole.open).filter((s) => !out(gaps)(s)),
  );
  assert.ok(starts(some.all).length < starts(whole.all).length);
  // A line only joins dots that are there.
  const dots = starts(some.all);
  starts(some.line).forEach((from, i) => {
    for (let s = from; s <= from + some.line.dash[2 * i] + 1e-6; s += 10)
      assert.ok(
        dots.some((x) => Math.abs(x - s) < 1e-5),
        `a dot at ${s}`,
      );
  });
  for (const m of [some.all, some.open, some.line])
    assert.ok(Math.abs(m.dash.reduce((a, b) => a + b, 0) - length) < 1e-6);
});
test('a gap is where its socket is, on each side', () => {
  const size = { w: 300, h: 200 },
    length = lengthOf(size),
    bend = 7 * Math.PI,
    of = (side, at) => gapsOf(size, [{ side, at, wide: 22 }])[0];
  const near = (a, b) =>
    assert.ok(
      a.every((x, i) => Math.abs(x - b[i]) < 1e-6),
      `${a} is ${b}`,
    );
  assert.ok(Math.abs(length - (2 * 286 + 2 * 186 + 4 * bend)) < 1e-6);
  near(of('top', 150), [126, 160]);
  near(of('right', 100), [286 + bend + 76, 286 + bend + 110]);
  near(of('bottom', 150), [286 + 186 + 2 * bend + 126, 286 + 186 + 2 * bend + 160]);
  near(of('left', 100), [2 * 286 + 186 + 3 * bend + 76, 2 * 286 + 186 + 3 * bend + 110]);
  assert.ok(of('top', 23)[0] > length - 5, 'the first socket’s starts before the corner is over');
});
test('a row of sockets has one gap, and sockets far apart have their own', () => {
  const size = { w: 480, h: 300 },
    row = (...at) =>
      gapsOf(
        size,
        at.map((x) => ({ side: 'top', at: x, wide: 22 })),
      );
  assert.equal(row(23, 71, 119).length, 1);
  assert.equal(row(23, 71, 263).length, 2);
  assert.deepEqual(row(119, 71, 23), row(23, 71, 119));
  assert.deepEqual(row(), []);
});
test('what’s left of a plain border ends short of the gaps', () => {
  const rest = restOf(
    [
      [90, 130],
      [380, 420],
    ],
    400,
    2.5,
  ); // the second goes on past the start
  assert.deepEqual(starts(rest), [132.5, 22.5 + 400]);
  assert.deepEqual([rest.dash[0], rest.dash[2]], [245, 65]);
  assert.equal(
    rest.dash.reduce((a, b) => a + b, 0),
    400,
  );
  assert.equal(restOf([[0, 399]], 400, 2.5), null);
});
test('a board keeps a border from the set and nothing else, also when a page from before saves it', () => {
  const of = (edge) => migrate({ v: LAYOUT_VERSION, panes: [{ id: 'a', app: 'mic', edge }] }).panes[0].edge;
  for (const name of Object.keys(EDGES)) assert.equal(of(name), name);
  for (const odd of ['red', 'constructor', '', 5, null, ['id']]) {
    assert.equal(of(odd), undefined);
    assert.equal(isEdge(odd), false);
  }
  const stored = migrate({ panes: [{ id: 'a', app: 'mic', edge: 'id' }] }),
    sent = (v) => keepLook({ v, panes: [{ id: 'a', app: 'mic' }] }, stored).panes[0].edge;
  assert.equal(sent(30), 'id');
  assert.equal(sent(LAYOUT_VERSION), undefined, 'taken away on purpose');
});
test('a border keeps a colour cards can have or any other, and only while there is a border', () => {
  const of = (x) => migrate({ v: LAYOUT_VERSION, panes: [{ id: 'a', app: 'mic', ...x }] }).panes[0].edgeColour;
  for (const c of ['teal', '#12ab9f']) assert.equal(of({ edge: 'id', edgeColour: c }), c);
  for (const c of ['grey', 'constructor', '#FFF', '#12AB9F', 'red;x', '', 5, null, ['teal']]) {
    assert.equal(of({ edge: 'id', edgeColour: c }), undefined);
    assert.equal(isEdgeColour(c), false);
  }
  assert.equal(of({ edgeColour: 'teal' }), undefined);
  const stored = migrate({ panes: [{ id: 'a', app: 'mic', edge: 'id', edgeColour: 'teal' }] });
  assert.equal(
    keepLook({ v: 30, panes: [{ id: 'a', app: 'mic' }] }, stored).panes[0].edgeColour,
    'teal',
    'a page from before borders',
  );
});
test('any colour can be seen on a light board and on a dark one, and one that can already stays as it is', () => {
  const css = fs.readFileSync(new URL('../../desk/guide/card.css', import.meta.url), 'utf8');
  assert.deepEqual(
    [...new Set([...css.matchAll(/--bg: (#[0-9a-f]{6})/g)].map((m) => m[1]))],
    BOARDS,
    'the boards’ backgrounds',
  );
  const steps = ['00', '40', '80', 'c0', 'ff'];
  for (const r of steps)
    for (const g of steps)
      for (const b of steps)
        shades(`#${r}${g}${b}`).forEach((c, i) =>
          assert.ok(contrast(c, BOARDS[i]) >= 3, `#${r}${g}${b} on ${BOARDS[i]}`),
        );
  assert.deepEqual(shades('#3a70bd'), ['#3a70bd', '#3a70bd']);
  for (const both of Object.values(COLOURS)) both.forEach((c, i) => assert.ok(contrast(c, BOARDS[i]) >= 3));
});
test('choosing a colour and a border', () => {
  const after = (card, change) => {
    edged(card, change);
    return card;
  };
  assert.deepEqual(
    after({}, { colour: 'teal' }),
    { edgeColour: 'teal', edge: 'thick' },
    'a colour alone shows on a thick one',
  );
  assert.deepEqual(after({}, { colour: undefined }), {}, 'grey alone is no border');
  assert.deepEqual(after({ edge: 'id', edgeColour: 'teal' }, { colour: undefined }), { edge: 'id' });
  assert.deepEqual(after({ edge: 'id', edgeColour: 'teal' }, { edge: 'double' }), {
    edge: 'double',
    edgeColour: 'teal',
  });
  assert.deepEqual(after({ edge: 'id', edgeColour: 'teal' }, { colour: 'teal', edge: undefined }), {});
});
test('a new border is told of in the board’s history', () =>
  assert.equal(did({ kind: 'set', sets: [{ key: 'edge', was: null, now: 'id' }] }), 'New border'));
test('so is its colour', () =>
  assert.equal(
    did({
      kind: 'set',
      sets: [
        { key: 'edge', was: null, now: 'id' },
        { key: 'edgeColour', was: null, now: 'teal' },
      ],
    }),
    'New border',
  ));

test('zoomed out, a line on the board still takes a whole pixel, and desk.css has a rule for each width', () => {
  const css = deskFile('desk.css'),
    widths = new Set();
  for (let s = LEAVES; s <= MAX_SCALE; s += 0.001) {
    const w = lineAt(s);
    widths.add(w);
    assert.ok(w * s >= 1 - 1e-9 && (s >= 1 ? w === 1 : w * s < 1.3), `${w} at ${s}`);
  }
  assert.equal(lineAt(0.05), lineAt(LEAVES)); // on the way to the shapes, which have lines of their own
  for (const w of widths)
    if (w !== 1)
      for (const what of ['.edge', '.pane::before'])
        assert.match(
          css,
          new RegExp(
            `\\.world\\[data-line="${w}"\\] [^{}]*${what.replaceAll('.', '\\.')}[^{}]*\\{ --line: ${w}px; \\}`,
          ),
          `${what} at ${w}`,
        );
});
