import test from 'node:test';
import assert from 'node:assert/strict';
import {
  makeFolder,
  unfolder,
  moveInto,
  tidy,
  facesOf,
  viewOf,
  coverOf,
  childrenOf,
  insideOf,
  closedWith,
  frameOf,
  roomsOf,
  stackOf,
  faceKey,
  joinedBy,
  joinedTo,
  layersOf,
  toFront,
  frameAt,
  raisedBy,
  makeRisen,
} from '../../desk/boards/folder.js';
import { migrate } from '../../src/boards/desk.js';

const pane = (id, app, x, y, more = {}) => ({ id, app, x, y, w: 360, h: 288, ...more });
const cord = (from, out, to, into) => ({ from, out, to, in: into });
/** webcam → filter → capture → Claude, and a slider that moves the filter. */
const board = () => ({
  panes: [
    pane('cam', 'camera', 0, 0),
    pane('fil', 'filter', 400, 0, { filter: { kind: 'glow', amount: 0.5 } }),
    pane('cap', 'capture', 800, 0),
    pane('ai', 'ai', 1200, 0),
    pane('sl', 'slider', 400, 400),
  ],
  deck: ['cam', 'fil', 'cap', 'ai', 'sl'],
  cables: [
    cord('cam', 'video', 'fil', 'video'),
    cord('fil', 'video', 'cap', 'video'),
    cord('cap', 'image', 'ai', 'image'),
    cord('sl', 'level', 'fil', 'amount'),
  ],
});
const shown = (l, id) => {
  const f = facesOf(l, id);
  return ['in', 'out'].map((s) => f[s].filter((x) => x.shown).map((x) => `${x.card}.${x.port.name}`));
};

test('a folder shows the ports its cords cross by, and the card its flow ends in', () => {
  const l = board(),
    cables = structuredClone(l.cables),
    f = makeFolder(l, ['cam', 'fil', 'cap'], 'f');
  assert.deepEqual(l.cables, cables, 'the cords stay as they are');
  assert.deepEqual(shown(l, 'f'), [['fil.amount'], ['cap.image']]);
  assert.equal(viewOf(l, f).id, 'cap');
  assert.equal(coverOf(l, l.panes[0]), f);
  assert.deepEqual([f.x, f.y, f.w, f.h], [0, 0, 360, 288]);
  f.view = 'fil';
  assert.equal(viewOf(l, f).id, 'fil');
  f.view = 'none';
  assert.equal(viewOf(l, f), null);
  f.view = 'ai';
  assert.equal(viewOf(l, f).id, 'cap', 'a card outside can’t be the view');
});

test('loose ports: where the flow begins and ends, or the ones they chose', () => {
  const l = board();
  l.cables = l.cables.slice(0, 2);
  makeFolder(l, ['fil', 'cap'], 'f');
  // The webcam's cord crosses. Nothing inside feeds the filter, so its slider shows; the capture ends the flow.
  assert.deepEqual(shown(l, 'f'), [['fil.video', 'fil.amount'], ['cap.image']]);
  const loose = facesOf(l, 'f').in.find((x) => x.port.name === 'freeze');
  assert.equal(loose.shown, false);
  l.panes.at(-1).faces = [faceKey('in', loose)];
  assert.deepEqual(shown(l, 'f'), [['fil.video', 'cap.freeze'], []], 'a cord across the edge always shows');
});

test('an outlet that a card inside uses can go out of the folder too, when they say so', () => {
  const l = board(),
    f = makeFolder(l, ['cam', 'fil', 'cap'], 'f'),
    out = facesOf(l, 'f').out.find((x) => x.card === 'fil');
  assert.equal(out.shown, false);
  assert.ok(
    !facesOf(l, 'f').in.some((x) => x.card === 'cap' && x.port.name === 'video'),
    'an inlet that’s fed inside is taken',
  );
  f.faces = [faceKey('out', out)];
  assert.deepEqual(shown(l, 'f')[1], ['fil.video', 'cap.image']);
});

test('folders in folders, and taking them away', () => {
  const l = board(),
    at = (id) => l.panes.find((p) => p.id === id);
  makeFolder(l, ['cam', 'fil'], 'a');
  makeFolder(l, ['a', 'cap'], 'b');
  assert.deepEqual(
    childrenOf(l, 'b').map((p) => p.id),
    ['cap', 'a'],
  );
  assert.deepEqual(
    insideOf(l, 'b').map((p) => p.id),
    ['cam', 'fil', 'cap', 'a'],
  );
  assert.equal(coverOf(l, at('cam')).id, 'b', 'the outermost folded one stands for it');
  at('b').open = true;
  assert.equal(coverOf(l, at('cam')).id, 'a');
  assert.equal(coverOf(l, at('cap')), null);
  assert.equal(moveInto(l, 'b', 'a'), false, 'a folder can’t go in one that’s in it');
  unfolder(l, 'a');
  assert.equal(at('cam').folder, 'b');
  for (const id of ['cam', 'fil', 'cap']) moveInto(l, id, null);
  assert.equal(at('b'), undefined, 'an empty folder goes');
  assert.ok(!l.deck.includes('b'));
});

test('an open folder’s frame goes round its cards, and what’s folded away takes no room', () => {
  const l = board(),
    f = makeFolder(l, ['cam', 'fil', 'cap'], 'f');
  assert.equal(roomsOf(l).length, 3);
  f.open = true;
  assert.deepEqual(frameOf(l, 'f'), { x: -24, y: -72, w: 1208, h: 384 });
});

test('the phone: a folded folder is its bar and its view, an open one its cards', () => {
  const l = board(),
    f = makeFolder(l, ['cam', 'fil', 'cap'], 'f');
  assert.deepEqual(stackOf(l), [{ ids: ['sl', 'f', 'cap', 'ai'], joined: true }]);
  f.open = true;
  assert.deepEqual(stackOf(l)[0].ids.slice(1), ['f', 'cam', 'fil', 'cap', 'ai']);
});

test('a stored board: folders are kept, and mended', () => {
  const l = board(),
    f = makeFolder(l, ['cam', 'fil'], 'f');
  Object.assign(f, { title: 'Glow', view: 'fil', faces: ['in fil amount', 'x'], open: true });
  const m = migrate(l),
    g = m.panes.find((p) => p.id === 'f');
  assert.deepEqual([g.title, g.view, g.faces, g.open], ['Glow', 'fil', ['in fil amount'], true]);
  assert.equal(m.panes.find((p) => p.id === 'cam').folder, 'f');
  // Two folders in each other, one with nothing in it, and a card in a folder that's gone.
  const bad = migrate({
    panes: [
      pane('a', 'folder', 0, 0, { folder: 'b' }),
      pane('b', 'folder', 0, 0, { folder: 'a' }),
      pane('e', 'folder', 0, 0),
      pane('n', 'camera', 0, 0, { folder: 'zz' }),
      pane('m', 'camera', 0, 0, { folder: 'a' }),
    ],
  });
  assert.ok(!bad.panes.some((p) => p.id === 'e'));
  assert.equal(bad.panes.find((p) => p.id === 'n').folder, undefined);
  for (const p of bad.panes) assert.ok(insideOf(bad, p.id).every((x) => x !== p));
  assert.deepEqual(tidy(structuredClone(bad)).panes, bad.panes);
});

test('looking at one card keeps it, its cords and the cards at their other ends', () => {
  const l = board(),
    look = (id, whole) => {
      const j = joinedTo(l, id, whole);
      return [[...j.cards.keys()].sort(), l.cables.filter((c) => j.cords.has(c)).map((c) => `${c.from}-${c.to}`)];
    };
  assert.deepEqual(look('fil'), [
    ['cam', 'cap', 'fil', 'sl'],
    ['cam-fil', 'fil-cap', 'sl-fil'],
  ]);
  assert.deepEqual(look('ai'), [['ai', 'cap'], ['cap-ai']]);
  assert.deepEqual(look('ai', true)[0], ['ai', 'cam', 'cap', 'fil', 'sl'], 'the whole chain: all that feeds it');
  assert.deepEqual(
    look('cam', true),
    [
      ['ai', 'cam', 'cap', 'fil'],
      ['cam-fil', 'fil-cap', 'cap-ai'],
    ],
    'not what only feeds a card further on',
  );
  l.panes.push(pane('alone', 'wave', 0, 800));
  assert.deepEqual(look('alone'), [['alone'], []]);
});
test('a folded folder is looked at by the cords across its edge, an open one with its cards', () => {
  const l = board(),
    f = makeFolder(l, ['cam', 'fil'], 'f'),
    cards = (id, whole) => ((j) => [...j.cards.keys(), ...j.frames].sort())(joinedTo(l, id, whole));
  assert.deepEqual(cards('f'), ['cap', 'f', 'sl']);
  assert.equal(joinedTo(l, 'f').cords.size, 2, 'the cord inside it isn’t drawn');
  assert.deepEqual(cards('ai', true), ['ai', 'cap', 'f', 'sl']);
  f.open = true;
  assert.deepEqual(cards('f'), ['cam', 'cap', 'f', 'fil', 'sl']);
  assert.deepEqual(cards('cap'), ['ai', 'cap', 'f', 'fil'], 'the frame round a lit card stays lit');
});

test('looking at a card tells what feeds it from what it feeds, and what does both', () => {
  const l = board(),
    sides = (id, whole) => Object.fromEntries(joinedTo(l, id, whole).cards);
  assert.deepEqual(sides('cap', true), { cap: 'self', fil: 'up', cam: 'up', sl: 'up', ai: 'down' });
  const j = joinedTo(l, 'cap');
  assert.deepEqual([j.cords.get(l.cables[1]), j.cords.get(l.cables[2])], ['up', 'down']);
  l.cables.push(cord('ai', 'text', 'fil', 'amount'));
  assert.deepEqual(sides('cap', true), { cap: 'self', fil: 'both', cam: 'up', sl: 'up', ai: 'both' });
});
test('looking at a cord lights it and its two cards, or the folders they are folded into', () => {
  const l = board(),
    see = (c) => ((j) => j && [Object.fromEntries(j.cards), [...j.cords.keys()], [...j.frames]])(joinedBy(l, c)),
    [first, second] = l.cables;
  assert.deepEqual(see(second), [{ fil: 'up', cap: 'down' }, [second], []]);
  const f = makeFolder(l, ['cam', 'fil'], 'f');
  assert.deepEqual(see(second), [{ f: 'up', cap: 'down' }, [second], []]);
  assert.equal(see(first), null, 'a cord inside a folded folder isn’t drawn');
  f.open = true;
  assert.deepEqual(see(first), [{ cam: 'up', fil: 'down' }, [first], ['f']], 'the frame round them stays lit');
});

test('closing several: a stack goes with what’s in it, a board card without', () => {
  const l = board();
  makeFolder(l, ['fil', 'cap'], 'in');
  makeFolder(l, ['cam', 'in'], 'f');
  l.panes.push({ ...pane('b', 'folder', 0, 900), board: 'other' }, pane('b.x', 'slider', 0, 0, { folder: 'b' }));
  assert.deepEqual(closedWith(l, ['ai', 'sl']), ['ai', 'sl']);
  assert.deepEqual(
    closedWith(l, ['f', 'ai']).sort(),
    ['ai', 'cam', 'cap', 'fil'],
    'also from a stack in it, which goes with its last card',
  );
  assert.deepEqual(closedWith(l, ['f', 'fil']).length, 3, 'each once');
  assert.deepEqual(closedWith(l, ['b', 'gone']), ['b']);
});

test('which card is on top: a press brings it there, and an open stack comes with all its cards', () => {
  const l = {
      panes: [
        pane('a', 'note', 0, 0),
        pane('b', 'note', 400, 0),
        pane('over', 'note', 200, 100),
        pane('far', 'note', 5000, 0),
      ],
      deck: [],
      cables: [],
    },
    order = () =>
      layersOf(l)
        .map((p) => p.id)
        .join(' ');
  const f = makeFolder(l, ['a', 'b'], 'f');
  f.open = true;
  assert.equal(order(), 'f a b over far', 'the frame lies under its cards, though it was made last');
  assert.equal(frameAt(l, { x: 380, y: 50 })?.id, 'f');
  assert.equal(frameAt(l, { x: 3000, y: 50 }), null);
  assert.equal(toFront(l, 'a'), true);
  assert.equal(order(), 'f a b over far'.replace('a ', '') + ' a', 'one card comes by itself');
  assert.equal(toFront(l, 'a'), false, 'it’s there already');
  assert.equal(toFront(l, 'far'), false, 'nothing lay over it, so there’s nothing to save');
  assert.equal(toFront(l, 'f'), true);
  assert.equal(order(), 'over far f b a', 'the stack’s cards keep their order among each other');
  assert.equal(toFront(l, 'over'), true);
  assert.equal(order(), 'far f b a over');
  delete f.open;
  assert.equal(order(), 'far f over', 'folded, it stands for its cards');
  assert.equal(new Set(l.panes.map((p) => p.id)).size, 5, 'none is lost');
});

test('an open stack in an open one: the outer frame is the lowest, and the inner one is found first', () => {
  const l = {
    panes: [pane('a', 'note', 0, 0), pane('b', 'note', 400, 0), pane('c', 'note', 0, 600), pane('over', 'note', 0, 0)],
    deck: [],
    cables: [],
  };
  const i = makeFolder(l, ['a', 'b'], 'inner');
  i.open = true;
  const o = makeFolder(l, ['inner', 'c'], 'outer');
  o.open = true;
  assert.equal(
    layersOf(l)
      .map((p) => p.id)
      .join(' '),
    'outer inner a b c over',
  );
  assert.equal(frameAt(l, { x: 380, y: 50 }).id, 'inner');
  assert.equal(frameAt(l, { x: 700, y: 700 }).id, 'outer');
  toFront(l, 'inner');
  assert.equal(
    layersOf(l)
      .map((p) => p.id)
      .join(' '),
    'outer c over inner a b',
  );
});

test('a page that gets the focus brings its card to the top, but never a custom card, whose code can take the focus', () => {
  const frame = (...around) => ({ closest: (what) => (around.includes(what) ? { dataset: { id: 'x' } } : null) });
  assert.equal(raisedBy(frame('.pane')), 'x');
  assert.equal(raisedBy(frame('.pane', '.made-frame')), undefined);
  assert.equal(raisedBy(frame()), undefined);
});

test('once a custom card came up by its own word, the questions on cards take no press for a moment', () => {
  let t = 1000;
  const risen = makeRisen(() => t);
  const inside = (...around) => ({
    closest: (what) => (around.some((x) => what.split(', ').includes(x)) ? inside(...around) : null),
  });
  const allow = inside('[data-asks]', '.pane'),
    other = inside('.pane'),
    bar = inside('[data-asks]');
  assert.equal(risen.holds(allow), false, 'nothing came up yet');
  risen.rose();
  t += 599;
  assert.deepEqual([allow, other, bar, null].map(risen.holds), [true, false, false, false]);
  t += 1;
  assert.equal(risen.holds(allow), false);
});
