// What a browser keeps of the boards, for when there's no connection.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { forKeeping, fromKept, keepBoards } from '../../desk/boards/kept-boards.js';

const board = (id, x = 1, was = x) => ({
  id,
  name: id,
  version: 3,
  layout: { v: 1, panes: [{ id: 'p', x }] },
  base: { v: 1, panes: [{ id: 'p', x: was }] },
});

test('a board is written once, and comes back with how it was saved', () => {
  const all = [board('same'), board('moved', 2, 1), { id: 'new', layout: { panes: [] } }],
    text = JSON.stringify(forKeeping(all)),
    back = fromKept(JSON.parse(text));
  assert.deepEqual(back, all);
  assert.equal('base' in JSON.parse(text)[0], false);
  assert.notEqual(back[0].base, back[0].layout, 'a copy of its own, since the layout changes');
  assert.deepEqual(fromKept(JSON.parse(JSON.stringify(all))), all, 'as an older page kept them');
  assert.deepEqual(fromKept(undefined), []);
});

test('when they don’t all fit, what isn’t sent yet and the open board are kept', () => {
  const all = Array.from({ length: 50 }, (_, i) => board(`b${i}`));
  let had = '';
  const put = (most) => (s) => {
      if (s.length > most) throw new Error('full');
      had = s;
    },
    ids = () => JSON.parse(had).map((b) => b.id),
    of = { boards: all, unsent: new Set(['b7']), open: 'b3' };
  keepBoards(put(1e6), JSON.stringify, of);
  assert.equal(ids().length, 50);
  keepBoards(put(1000), JSON.stringify, of);
  assert.deepEqual(ids(), ['b3', 'b7']);
  assert.throws(() => keepBoards(put(10), JSON.stringify, of), /full/);
});
