import test from 'node:test';
import assert from 'node:assert/strict';
import {
  cornersOf,
  facesOf,
  frameCard,
  framesIt,
  frontOf,
  moveInto,
  putAround,
  shownOf,
  stackOf,
  unfolder,
} from '../../desk/boards/folder.js';
import { migrate, LAYOUT_VERSION } from '../../desk/boards/layout.js';
import { repointed } from '../../desk/boards/front-rules.js';

const P = (name, type) => ({ name, type, label: name });
const board = () =>
  migrate({
    v: LAYOUT_VERSION,
    deck: ['touch', 'sim', 'real', 'note'],
    panes: [
      {
        id: 'touch',
        app: 'made',
        made: 'a000000000001',
        x: 480,
        y: 240,
        w: 840,
        h: 216,
        ports: { in: [P('light', 'light'), P('lights', 'text')], out: [P('touch', 'touch')] },
      },
      {
        id: 'sim',
        app: 'made',
        made: 'a000000000002',
        x: 480,
        y: 600,
        w: 840,
        h: 360,
        ports: { in: [P('touch', 'touch')], out: [P('light', 'light')] },
      },
      { id: 'real', app: 'homelight', x: 0, y: 0, w: 480, h: 216 },
      { id: 'note', app: 'slider', x: 0, y: 600, w: 288, h: 168 },
    ],
    cables: [
      { from: 'touch', out: 'touch', to: 'sim', in: 'touch' },
      { from: 'sim', out: 'light', to: 'touch', in: 'light' },
    ],
  });

test('a real light goes around a card that shows light, and nothing else does', () => {
  const l = board();
  assert.equal(framesIt(l, 'real', 'touch'), true);
  assert.equal(framesIt(l, 'real', 'sim'), false, 'it takes no light');
  assert.equal(framesIt(l, 'real', 'real'), false);
  assert.equal(framesIt(l, 'real', 'note'), false);
  assert.equal(framesIt(l, 'touch', 'sim'), false);
  assert.equal(framesIt(l, 'gone', 'touch'), false);
  assert.equal(framesIt(l, 'real', 'gone'), false);
});

test('put on: a stack where the card was, with every cord kept and the light plugged into the frame too', () => {
  const l = board(),
    before = structuredClone(l.cables),
    s = putAround(l, 'real', 'touch', 'f', 'Real light');
  assert.equal(frameCard(l, s).id, 'real');
  assert.deepEqual(l.cables, [...before, { from: 'sim', out: 'light', to: 'real', in: 'light' }]);
  const boxes = frontOf(l, s),
    real = boxes.find((b) => b.card === 'real'),
    touch = boxes.find((b) => b.card === 'touch');
  assert.equal(boxes[0], real, 'the frame is drawn first, so it lies behind');
  assert.equal(real.show, 'bar');
  assert.deepEqual(
    [s.x + 1 + touch.x, touch.w, touch.h],
    [480, 838, 174],
    'the card inside keeps its place and its size',
  );
  assert.ok(touch.x > 0 && touch.x + touch.w < real.w && touch.y + touch.h <= real.h - 42);
  assert.deepEqual(shownOf(l, s), ['real', 'touch']);
  assert.deepEqual(
    stackOf(l)
      .flatMap((g) => g.ids)
      .filter((x) => ['f', 'touch', 'real'].includes(x)),
    ['f', 'touch', 'real'],
    'on the phone its bar comes last',
  );
  assert.deepEqual(cornersOf(boxes, touch), []);
  assert.equal(cornersOf(boxes, real).length, 2);
  const names = (side) =>
    facesOf(l, 'f')
      [side].filter((x) => x.shown)
      .map((x) => `${x.card} ${x.port.name}`)
      .sort();
  assert.deepEqual(names('in'), ['real light', 'touch light', 'touch lights']);
  assert.deepEqual(names('out'), ['touch touch']);
  assert.equal(framesIt(l, 'real', 'touch'), false, 'not twice');
  assert.equal(putAround(l, 'real', 'touch', 'g'), null);
});

test('light that comes to the frame by another way stays as it is', () => {
  const l = board();
  l.panes.push({ ...l.panes[1], id: 'fit' });
  l.cables.push({ from: 'fit', out: 'light', to: 'real', in: 'light' });
  putAround(l, 'real', 'touch', 'f');
  assert.deepEqual(
    l.cables.filter((c) => c.to === 'real'),
    [{ from: 'fit', out: 'light', to: 'real', in: 'light' }],
  );
});

test('it’s saved, copied under new names, and gone when its card leaves', () => {
  const l = board();
  putAround(l, 'real', 'touch', 'f', 'Real light');
  const f = migrate(structuredClone(l)).panes.find((p) => p.id === 'f');
  assert.equal(f.around, 'real');
  assert.equal(repointed(f, (x) => `new-${x}`).around, 'new-real');
  assert.equal(repointed(f, () => null).around, undefined);
  assert.equal(
    migrate({ v: LAYOUT_VERSION, panes: [{ id: 'f', app: 'folder', around: '<b>' }] }).panes[0]?.around,
    undefined,
  );
  moveInto(l, 'real', null);
  assert.equal(l.panes.find((p) => p.id === 'f').around, undefined);
});

test('taken off: both cards stand on the board with their cords', () => {
  const l = board();
  putAround(l, 'real', 'touch', 'f');
  const cords = structuredClone(l.cables);
  unfolder(l, 'f');
  assert.deepEqual(l.panes.map((p) => [p.id, p.folder]).sort(), [
    ['note', undefined],
    ['real', undefined],
    ['sim', undefined],
    ['touch', undefined],
  ]);
  assert.deepEqual(l.cables, cords);
  assert.equal(framesIt(l, 'real', 'touch'), true);
});
