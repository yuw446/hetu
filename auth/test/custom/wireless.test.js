import { test } from 'node:test';
import assert from 'node:assert/strict';
import { keepLook, migrate, LAYOUT_VERSION } from '../../desk/boards/layout.js';
import { merge } from '../../desk/boards/merge.js';
import { flow, foldChain, plugged, refusal } from '../../desk/cords/patch.js';

const note = (id, x = 0) => ({ id, app: 'note', piece: `piece${id}`, x, y: 0, w: 360, h: 288 });
const cord = (from, to, more = {}) => ({ from, out: 'text', to, in: 'text', ...more });
const air = { wireless: true };
const board = (cables, more = {}) => ({
  panes: [note('a'), note('b', 400), note('c', 800)],
  deck: ['a', 'b', 'c'],
  cables,
  ...more,
});

test('a wireless cord is kept as one, and carries what it did', () => {
  const l = migrate(board([cord('a', 'b', air), cord('b', 'c', { wireless: 'yes' })]));
  assert.deepEqual(l.cables, [cord('a', 'b', air), cord('b', 'c')]);
  assert.deepEqual(migrate(l).cables, l.cables);
  assert.deepEqual(
    flow(l, (p) => p.id)
      .get('c')
      .map((x) => x.text),
    flow(board([cord('a', 'b'), cord('b', 'c')]), (p) => p.id)
      .get('c')
      .map((x) => x.text),
  );
  assert.match(refusal(l, cord('a', 'b')), /already connected/);
  assert.match(refusal(l, cord('b', 'a')), /loop/);
  assert.ok(plugged(l, cord('a', 'c')).some((c) => c.wireless));
});
test('a page from before wireless cords leaves them wireless, and one that knows them can bring the line back', () => {
  const stored = migrate(board([cord('a', 'b', air), cord('b', 'c')], { colour: 'teal' }));
  const old = migrate(keepLook(board([cord('a', 'b'), cord('b', 'c')], { v: 13 }), stored));
  assert.deepEqual([old.cables, old.colour], [[cord('a', 'b', air), cord('b', 'c')], undefined]);
  assert.deepEqual(migrate(keepLook(board([cord('a', 'b')], { v: 12 }), stored)).colour, 'teal');
  assert.deepEqual(migrate(keepLook(board([cord('a', 'b')], { v: LAYOUT_VERSION }), stored)).cables, [cord('a', 'b')]);
});
test('merging: making a cord wireless here or elsewhere is kept, and so is undoing it', () => {
  const plain = board([cord('a', 'b')]),
    wireless = board([cord('a', 'b', air)]),
    cables = (...three) => merge(...three.map((l) => structuredClone(l))).cables;
  assert.deepEqual(cables(plain, wireless, plain), wireless.cables);
  assert.deepEqual(cables(plain, plain, wireless), wireless.cables);
  assert.deepEqual(cables(wireless, wireless, plain), plain.cables);
  assert.deepEqual(cables(wireless, plain, wireless), plain.cables);
});
test('folding a chain keeps the cords into it wireless', () => {
  let n = 0;
  const l = {
    panes: [
      { id: 't', app: 'button', x: 0, y: 0, w: 240, h: 168 },
      { id: 'ai', app: 'ai', x: 400, y: 0, w: 360, h: 288 },
    ],
    deck: [],
    cables: [{ from: 't', out: 'trigger', to: 'ai', in: 'run', wireless: true }],
  };
  const { outer, card } = foldChain(l, 'ai', () => `n${n++}`);
  assert.deepEqual(outer.cables, [{ from: 't', out: 'trigger', to: card.id, in: 'run', wireless: true }]);
});
