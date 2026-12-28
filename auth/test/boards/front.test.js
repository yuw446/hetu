import test from 'node:test';
import assert from 'node:assert/strict';
import {
  safeFront,
  safeNames,
  repointed,
  saidOf,
  boxesOf,
  withPiece,
  withoutPiece,
  pieceWith,
  movedPiece,
  pieceKey,
  laidOver,
  keepSheets,
  tellSheet,
} from '../../desk/boards/front-rules.js';
import { makeFolder, moveInto, facesOf, frontOf, shownOf, cornersOf, stackOf, tidy } from '../../desk/boards/folder.js';
import { migrate, keepLook, LAYOUT_VERSION } from '../../desk/boards/layout.js';
import { compose, partsOf } from '../../desk/boards/nest.js';
import { asSaved } from '../../desk/boards/sensitive.js';
import { wayOf, within } from '../../desk/boards/sheets.js';
import { refilled } from '../../desk/boards/front.js';
import { safeControls } from '../../desk/cords/patch.js';

const pane = (id, app, x, more = {}) => ({ id, app, x, y: 0, w: 360, h: 288, ...more });
const cord = (from, out, to, into) => ({ from, out, to, in: into });
/** oscillator → filter → volume, folded. */
const synth = (more = {}) => {
  const l = {
    panes: [pane('osc', 'osc', 0), pane('tone', 'tone', 400), pane('vol', 'volume', 800), pane('out', 'note', 1200)],
    deck: ['osc', 'tone', 'vol', 'out'],
    cables: [cord('osc', 'sound', 'tone', 'sound'), cord('tone', 'sound', 'vol', 'sound')],
  };
  Object.assign(makeFolder(l, ['osc', 'tone', 'vol'], 'f'), { w: 602, h: 442 }, more);
  return l;
};
const knob = (card, control, more = {}) => ({ card, control, type: 'number', ...more });
const FRONT = [
  { pieces: [{ card: 'osc', show: 'look' }, { card: 'tone' }] },
  { h: 60, pieces: [knob('tone', 'cutoff', { name: 'Brightness' }), knob('vol', 'level', { w: 200 })] },
];
const at = (l, id) => l.panes.find((p) => p.id === id);

test('a front keeps what it knows, once each, and drops the rest', () => {
  assert.deepEqual(safeFront(FRONT), FRONT);
  assert.deepEqual(
    safeFront([
      {
        h: 1,
        x: 2,
        pieces: [
          { card: 'a', show: 'all', evil: 1 },
          { card: 'a', show: 'look' },
          { card: 'NO' },
          { card: 'b', control: 'hit me', type: 'number' },
          { card: 'b', control: 'at-x', type: 'other' },
        ],
      },
      { pieces: [] },
    ]),
    [{ h: 44, pieces: [{ card: 'a' }] }],
  );
  assert.deepEqual(
    safeFront([{ pieces: [{ card: 'p', control: 'at-1', type: 'trigger', name: 'Harmless' }] }]),
    [{ pieces: [{ card: 'p', control: 'at-1', type: 'trigger' }] }],
    'a button keeps its own words',
  );
  assert.equal(safeFront([{ pieces: [1, null] }]), null);
  assert.equal(safeFront('x'), null);
  assert.deepEqual(
    safeNames([
      { face: 'out a image', name: '  The \n picture ' },
      { face: 'out a image', name: 'Again' },
      { face: 'nonsense', name: 'x' },
      { face: 'in a text', name: ' ' },
    ]),
    [{ face: 'out a image', name: 'The picture' }],
  );
});

test('pieces fill the box: sizes are kept, the rest share, and too much gives way', () => {
  const boxes = boxesOf(FRONT, 600, 400),
    last = boxes.at(-1);
  assert.deepEqual(
    boxes.map((b) => [b.x, b.y, b.w, b.h]),
    [
      [0, 0, 300, 340],
      [300, 0, 300, 340],
      [0, 340, 400, 60],
      [400, 340, 200, 60],
    ],
  );
  assert.deepEqual([last.row, last.at], [1, 1]);
  for (const [w, h] of [
    [240, 118],
    [600, 90],
    [2000, 1500],
  ])
    for (const rows of [
      FRONT,
      [{ h: 300, pieces: [{ card: 'a', w: 900 }] }],
      [{ pieces: [knob('a', 'tune')] }, { pieces: [knob('b', 'tune')] }],
    ]) {
      const all = boxesOf(rows, w, h);
      assert.ok(
        Math.abs(Math.max(...all.map((b) => b.y + b.h)) - h) < 0.01 &&
          Math.abs(Math.max(...all.map((b) => b.x + b.w)) - w) < 0.01,
        'no gap at the end, and nothing past it',
      );
      assert.ok(all.every((b) => b.w > 0 && b.h > 0));
    }
});

test('a folder shows its front, and without one the card it always showed', () => {
  const l = synth();
  assert.deepEqual(
    frontOf(l, at(l, 'f')).map((x) => [x.card, x.x, x.y, x.w, x.h]),
    [['vol', 0, 0, 600, 400]],
  );
  at(l, 'f').front = structuredClone(FRONT);
  assert.deepEqual(shownOf(l, at(l, 'f')), ['osc', 'tone']);
  assert.deepEqual(stackOf(l)[0].ids, ['f', 'osc', 'tone'], 'the phone has them in the same order');
  moveInto(l, 'tone', null);
  assert.deepEqual(
    at(l, 'f').front,
    [{ pieces: [{ card: 'osc', show: 'look' }] }, { h: 60, pieces: [knob('vol', 'level', { w: 200 })] }],
    'a card that’s taken out goes from it',
  );
  moveInto(l, 'osc', null);
  at(l, 'f').front = [{ pieces: [{ card: 'osc' }] }];
  tidy(l);
  assert.equal(at(l, 'f').front, undefined);
  assert.deepEqual(shownOf(l, at(l, 'f')), ['vol']);
});

test('sockets have names, and an outlet that’s used inside can show when it’s chosen', () => {
  const l = synth(),
    f = at(l, 'f'),
    out = () => facesOf(l, 'f').out.find((x) => x.card === 'tone');
  assert.equal(out().shown, false, 'not by itself');
  f.faces = ['out tone sound'];
  f.names = [{ face: 'out tone sound', name: 'Dry' }];
  assert.equal(out().shown, true);
  assert.equal(out().name, 'Dry');
  assert.ok(
    !facesOf(l, 'f').in.some((x) => x.card === 'tone' && x.port.name === 'sound'),
    'an inlet that’s taken inside isn’t offered',
  );
});

test('it’s saved with the board, and an older page doesn’t lose it', () => {
  const l = synth({ front: FRONT, names: [{ face: 'in osc note', name: 'Notes' }] }),
    kept = migrate({ v: LAYOUT_VERSION, ...l });
  assert.deepEqual(at(kept, 'f').front, FRONT);
  assert.equal(at(kept, 'f').names[0].name, 'Notes');
  assert.deepEqual(migrate(structuredClone(kept)), kept);
  const old = { ...structuredClone(kept), v: LAYOUT_VERSION - 1 };
  delete at(old, 'f').front;
  delete at(old, 'f').names;
  assert.deepEqual(at(migrate(keepLook(kept, old)), 'f').front, FRONT);
});

test('a board as a card carries fronts in and out unchanged, also one that shows a card inside it', () => {
  const inner = { id: 'in', name: 'In', layout: migrate({ v: LAYOUT_VERSION, ...synth({ front: FRONT }) }) };
  const outer = {
    id: 'top',
    name: 'Top',
    layout: migrate({
      v: LAYOUT_VERSION,
      panes: [
        pane('bc', 'folder', 0, { board: 'in', front: [{ pieces: [{ card: 'bc.vol' }] }], folder: 'g' }),
        pane('s', 'slider', 400, { folder: 'g' }),
        pane('g', 'folder', 0, { front: [{ pieces: [{ card: 'bc.vol' }, { card: 's' }] }] }),
      ],
      cables: [],
    }),
  };
  assert.equal(at(outer.layout, 'g').front[0].pieces.length, 2, 'the board alone can’t see that card, and keeps it');
  const made = compose([outer, inner], 'top'),
    back = partsOf(tidy(made.layout), made.parts);
  assert.deepEqual(
    shownOf(
      made.layout,
      made.layout.panes.find((p) => p.id === 'bc'),
    ),
    ['bc.vol'],
  );
  assert.deepEqual(
    at(made.layout, 'bc.f').front[0].pieces.map((x) => x.card),
    ['bc.osc', 'bc.tone'],
  );
  assert.deepEqual(at(back.get('bc'), 'f').front, FRONT);
  assert.deepEqual(at(back.get(''), 'g').front, at(outer.layout, 'g').front);
});

test('new ids go into it, and a card without one is left out', () => {
  const p = {
    view: 'a',
    faces: ['in a text', 'out b sound'],
    front: [{ h: 50, pieces: [{ card: 'a', w: 100 }, { card: 'b' }] }, { pieces: [{ card: 'b' }] }],
    names: [{ face: 'out b sound', name: 'B' }],
  };
  assert.deepEqual(
    repointed(p, (x) => (x === 'a' ? 'z' : null)),
    { view: 'z', faces: ['in z text'], front: [{ h: 50, pieces: [{ card: 'z', w: 100 }] }] },
  );
  assert.deepEqual(
    repointed({ view: 'none' }, () => null),
    { view: 'none' },
  );
});

test('building one: controls of a card go side by side, and pieces move within and between rows', () => {
  let rows = withPiece([], { card: 'a' });
  for (const c of ['tune', 'at-bend', 'cutoff', 'level']) rows = withPiece(rows, knob('b', c));
  assert.deepEqual(
    rows.map((r) => r.pieces.length),
    [1, 3, 1],
  );
  assert.equal(withPiece(rows, { card: 'a' }).length, 3, 'not twice');
  const keys = (r) => r.map((x) => x.pieces.map(pieceKey));
  assert.deepEqual(keys(movedPiece(rows, 'b level', 0, 1)), [
    ['a', 'b level'],
    ['b tune', 'b at-bend', 'b cutoff'],
  ]);
  assert.deepEqual(keys(movedPiece(rows, 'b level', 1, 0)), keys(rows), 'a full row takes no more');
  assert.deepEqual(keys(movedPiece(rows, 'b cutoff', 1, 0))[1], ['b cutoff', 'b tune', 'b at-bend']);
  assert.deepEqual(keys(movedPiece(rows, 'b tune', 1, 3))[1], ['b at-bend', 'b cutoff', 'b tune']);
  assert.deepEqual(keys(movedPiece(rows, 'b level', 0)), [['b level'], ['a'], ['b tune', 'b at-bend', 'b cutoff']]);
  assert.deepEqual(keys(movedPiece(rows, 'a', 3)), [['b tune', 'b at-bend', 'b cutoff'], ['b level'], ['a']]);
  assert.deepEqual(keys(withoutPiece(rows, 'b level')), keys(rows).slice(0, 2));
  assert.equal(pieceWith(rows, 'a', { show: 'look' })[0].pieces[0].show, 'look');
  assert.equal(
    'show' in pieceWith(pieceWith(rows, 'a', { show: 'look' }), 'a', { show: undefined })[0].pieces[0],
    false,
  );
});

test('what a front newly says of a sensitive card goes back when the check isn’t passed', () => {
  const base = synth(),
    mine = structuredClone(base);
  at(mine, 'f').front = structuredClone(FRONT);
  assert.equal(saidOf(mine.panes, 'tone').length, 2);
  assert.equal(saidOf(mine.panes, 'out').length, 0);
  const { layout, back } = asSaved(base, mine, new Set(['tone']));
  assert.equal(at(layout, 'f').front, undefined);
  assert.ok(back.includes('f'));
  assert.deepEqual(
    at(asSaved(base, mine, new Set(['out'])).layout, 'f').front,
    FRONT,
    'one it doesn’t show has no say',
  );
  assert.equal(
    at(asSaved(mine, base, new Set(['tone'])).layout, 'f').front,
    undefined,
    'and taking it off needs no check',
  );
});

test('what a placeholder says is changed on a front, and can’t break out of it', () => {
  const ask = 'Check: {{must be true: two legs}}. Again: {{must be true: two legs}} {{other}}';
  assert.equal(
    refilled(ask, 'must be true', 'one tail'),
    'Check: {{must be true: one tail}}. Again: {{must be true: one tail}} {{other}}',
  );
  assert.equal(
    refilled(ask, 'must be true', '}} {{x: y\nz'),
    'Check: {{must be true: x: y z}}. Again: {{must be true: x: y z}} {{other}}',
  );
  assert.equal(refilled('{{a: b}}', 'a', ''), '{{a}}');
});

test('text fields are a custom card’s own, for a front only: never a socket', () => {
  const list = [
    { name: 'at-words', type: 'text', label: 'Words' },
    { name: 'at-speed', type: 'number', label: 'Speed' },
  ];
  assert.deepEqual(
    safeControls(list).map((c) => c.name),
    ['at-speed'],
  );
  assert.deepEqual(
    safeControls(list, 'made', true).map((c) => c.type),
    ['text', 'number'],
  );
});

test('lines part cards, not controls beside each other, and the last row takes the round corners', () => {
  const boxes = boxesOf(
    [
      { pieces: [{ card: 'a' }, knob('b', 'tune')] },
      { pieces: [knob('b', 'cutoff'), knob('b', 'level')] },
      { pieces: [knob('b', 'at-x')] },
    ],
    600,
    400,
  );
  assert.deepEqual(
    boxes.map((b) => [b.lineTop, b.lineLeft]),
    [
      [false, false],
      [false, true],
      [true, false],
      [true, false],
      [false, false],
    ],
  );
  assert.deepEqual(
    boxes.map((b) => cornersOf(boxes, b)),
    [[], [], [], [], ['end-left', 'end-right']],
  );
});

test('a name on a front is one plain line: nothing in it hides or turns the text around it', () => {
  const [row] = safeFront([{ pieces: [{ ...knob('b', 'tune'), name: ' Your\u202E\n na\u200Bme ' }] }]);
  assert.equal(row.pieces[0].name, 'Your na me');
  assert.equal(safeNames([{ face: 'out b sound', name: '\u2066Out\u2069' }])[0].name, 'Out');
});

// ---------- a card over another ----------
const layers = (front, more = {}) => {
  const l = {
    panes: ['pic', 'lines', 'dots'].map((id, i) => pane(id, 'made', i * 400)).concat(pane('knob', 'slider', 1200)),
    deck: ['pic', 'lines', 'dots', 'knob'],
    cables: [],
  };
  Object.assign(makeFolder(l, ['pic', 'lines', 'dots', 'knob'], 'f'), { w: 602, h: 442, front }, more);
  return l;
};
const boxes = (l) => frontOf(l, at(l, 'f')).map((b) => [b.card, b.over || '', b.x, b.y, b.w, b.h]);

test('a sheet lies in the place of the card under it, right after it', () => {
  const l = layers([{ pieces: [{ card: 'pic', sheet: 'lines' }] }, { pieces: [{ card: 'dots' }] }]);
  const [pic, lines, dots] = boxes(l);
  assert.deepEqual(pic.slice(0, 2), ['pic', '']);
  assert.deepEqual(lines.slice(0, 2), ['lines', 'pic']);
  assert.deepEqual(lines.slice(2), pic.slice(2));
  assert.equal(dots[0], 'dots');
  assert.deepEqual(shownOf(l, at(l, 'f')), ['pic', 'lines', 'dots']);
});
test('only a custom card is a sheet, only over a custom card, and never the card round the others', () => {
  assert.deepEqual(
    boxes(layers([{ pieces: [{ card: 'pic', sheet: 'knob' }] }])).map((b) => b[0]),
    ['pic'],
  );
  assert.deepEqual(
    boxes(layers([{ pieces: [{ card: 'knob', sheet: 'pic' }] }])).map((b) => b[0]),
    ['knob'],
  );
  const round = layers([{ pieces: [{ card: 'pic', sheet: 'lines' }] }], { around: 'lines' });
  assert.deepEqual(
    boxes(round).map((b) => b[0]),
    ['lines', 'pic'],
  );
});
test('a front from outside keeps a sheet once, and only on a whole card', () => {
  const pieces = (...all) => safeFront([{ pieces: all }])?.[0].pieces;
  assert.deepEqual(pieces({ card: 'a', sheet: 'b' }, { card: 'b' }, { card: 'c', sheet: 'b' }), [
    { card: 'a', sheet: 'b' },
    { card: 'c' },
  ]);
  assert.deepEqual(pieces({ card: 'a', sheet: 'a' }), [{ card: 'a' }]);
  assert.deepEqual(pieces({ card: 'a', show: 'look', sheet: 'b' }), [{ card: 'a', show: 'look' }]);
  assert.deepEqual(pieces({ card: 'a', sheet: '<b>' }, { card: 'c', sheet: { x: 1 } }), [{ card: 'a' }, { card: 'c' }]);
});
test('laying a card over another, and giving it a place of its own again', () => {
  const rows = [{ pieces: [{ card: 'pic' }] }, { pieces: [{ card: 'lines' }] }],
    over = laidOver(rows, 'lines', 'pic');
  assert.deepEqual(over, [{ pieces: [{ card: 'pic', sheet: 'lines' }] }]);
  assert.deepEqual(laidOver(over, 'dots', 'pic'), over, 'one sheet to a card');
  assert.deepEqual(
    laidOver(over, 'lines', '').map((r) => r.pieces.map((x) => [x.card, x.sheet])),
    [[['pic', undefined]], [['lines', undefined]]],
  );
  assert.deepEqual(withPiece(over, { card: 'lines' }), over, 'it shows already');
  assert.deepEqual(withoutPiece(over, 'pic'), [{ pieces: [{ card: 'lines' }] }], 'it stays, in the place of the card');
});
test('a card that leaves the stack takes only itself along', () => {
  const p = { front: [{ pieces: [{ card: 'pic', sheet: 'lines' }] }] };
  assert.deepEqual(repointed(p, (id) => (id === 'lines' ? null : id)).front, [{ pieces: [{ card: 'pic' }] }]);
  assert.deepEqual(repointed(p, (id) => `x${id}`).front, [{ pieces: [{ card: 'xpic', sheet: 'xlines' }] }]);
});
test('a page from before sheets doesn’t take them off', () => {
  const stored = { panes: [{ id: 'f', front: [{ pieces: [{ card: 'pic', sheet: 'lines' }] }] }] },
    sent = (...pieces) => ({ panes: [{ id: 'f', front: [{ pieces }] }] });
  assert.deepEqual(keepSheets(sent({ card: 'pic' }), stored), stored);
  assert.deepEqual(
    keepSheets(sent({ card: 'pic' }, { card: 'lines' }), stored),
    sent({ card: 'pic' }, { card: 'lines' }),
  );
  assert.deepEqual(keepSheets(sent({ card: 'dots' }), stored), sent({ card: 'dots' }));
});
for (const v of [67, 68, 69])
  test(`saved from a page of format ${v}, a front keeps its sheet`, () => {
    const stored = migrate(layers([{ pieces: [{ card: 'pic', sheet: 'lines' }] }])),
      sent = structuredClone(stored);
    assert.equal(at(stored, 'f').front[0].pieces[0].sheet, 'lines');
    sent.v = v;
    delete at(sent, 'f').front[0].pieces[0].sheet;
    assert.deepEqual(at(keepLook(sent, stored), 'f').front, at(stored, 'f').front);
    // One from a page that knows sheets was taken off by them.
    assert.equal(at(keepLook({ ...sent, v: LAYOUT_VERSION }, stored), 'f').front[0].pieces[0].sheet, undefined);
  });
test('a sheet is there only while neither card needs them', () => {
  const ok = { runs: true, able: true, asks: false, waits: false, trouble: false },
    way = (top, low) => wayOf({ ...ok, ...top }, { ...ok, able: false, ...low });
  assert.equal(way({}, {}), 'on');
  assert.equal(way({}, { runs: false }), 'off', 'the lower one says why it doesn’t run');
  assert.equal(way({}, { trouble: true }), 'off');
  assert.equal(way({}, { asks: true }), 'on', 'its question is under what it draws');
  assert.equal(way({ asks: true }, {}), 'card');
  assert.equal(way({ asks: true }, { asks: true }), 'off');
  assert.equal(way({ able: false }, {}), 'card');
  assert.equal(way({ marked: true }, {}), 'card', 'a sensitive or Live card is no sheet');
  assert.equal(way({}, { marked: true }), 'card', 'and has none over it');
  assert.equal(way({}, { marked: true, asks: true }), 'off');
  assert.equal(way({ runs: false, waits: true }, {}), 'off', 'it’s still starting');
  assert.equal(way({ runs: false }, {}), 'card', 'it says why it doesn’t run');
});
test('what a page says of spots is kept inside the card', () => {
  assert.deepEqual(within([-20, 10, 50, 5000], 300, 200), { x: 0, y: 10, w: 30, h: 190 });
  for (const bad of [null, 'x', [1, 2, 3], [1, 2, NaN, 4], [400, 0, 10, 10], [10, 10, -5, 5], [0, 0, Infinity, 5]])
    assert.equal(within(bad, 300, 200), null);
  const v = {};
  tellSheet(v, { able: 'yes', spots: Array(500).fill([0, 0, 9, 9]), look: 'x', fingers: Infinity });
  assert.equal(v.sheet.able, undefined);
  assert.equal(v.sheet.spots.length, 24);
  assert.deepEqual([v.sheet.look, v.sheet.fingers], [null, undefined]);
});
