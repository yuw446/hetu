// How many cards a board holds, and how that grows (desk/boards/grow-rules.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { TOP, USUAL, bytesOf, cordsOf, mostOf, roomFor } from '../../desk/boards/grow-rules.js';
import { migrate } from '../../desk/boards/layout.js';
import { merge } from '../../desk/boards/merge.js';
import { MOST } from '../../desk/boards/nest.js';
import { makeDesk } from '../../src/boards/desk.js';

const E = 'fran@example.com';
const panes = (n, more = {}) =>
  Array.from({ length: n }, (_, i) => ({ id: `p${i}`, app: 'slider', x: i * 300, y: 0, w: 288, h: 144, ...more }));
const boot = () => {
  const desk = makeDesk({ db: new DatabaseSync(':memory:') });
  desk.list(E);
  const on = () => desk.list(E).find((b) => b.id === 'b'),
    save = (layout, by) => desk.put(E, 'b', { name: 'B', position: 1, version: on()?.version, layout }, by);
  return { desk, on, save };
};

test('a board grows 40 cards at a time, to as many as one page runs', () => {
  assert.deepEqual([0, 40, 41, 80, 81, 160, 999].map(roomFor), [40, 40, 80, 80, 120, 160, 160]);
  assert.equal(TOP, MOST);
  assert.equal(mostOf({ panes: [] }), USUAL);
  assert.equal(mostOf({ panes: [], most: 120 }), 120);
  assert.equal(mostOf({ panes: [], most: 1e9 }), TOP);
  assert.equal(mostOf({ panes: [], most: 'lots' }), USUAL);
  assert.equal(cordsOf({ most: 80 }), 2 * cordsOf(null));
  assert.equal(bytesOf({ most: 80 }), 2 * bytesOf(null));
});

test('the room is kept on the board, only where it’s more than usual', () => {
  assert.equal('most' in migrate({ panes: panes(3) }), false);
  assert.equal(migrate({ panes: panes(3), most: 80 }).most, 80);
  assert.equal(migrate({ panes: panes(200) }).panes.length, TOP);
  const base = migrate({ panes: panes(3) }),
    grown = { ...structuredClone(base), most: 80 };
  assert.equal(merge(base, grown, base).most, 80);
  assert.equal(merge(base, base, grown).most, 80);
});

test('an agent never makes room, on a new board either, and what they made isn’t lost', () => {
  const { desk, on, save } = boot();
  assert.equal(save({ panes: panes(41) }, 'claude').status, 400);
  assert.equal(on(), undefined);
  assert.equal(save({ panes: panes(40) }).status, 200);
  assert.equal(save({ panes: panes(41) }, 'claude').status, 400);
  assert.equal(save({ panes: panes(40), most: 80 }, 'claude').status, 400);
  assert.equal(on().layout.panes.length, 40);
  assert.equal(desk.grow(E, 'b', 80).status, 200);
  assert.equal(mostOf(on().layout), 80);
  assert.equal(save({ panes: panes(41) }, 'claude').status, 200);
  assert.equal(mostOf(on().layout), 80);
  assert.equal(desk.goBack(E, 'b', 1).status, 200);
  assert.deepEqual([on().layout.panes.length, mostOf(on().layout)], [40, 80]);
  assert.equal(desk.grow(E, 'gone', 80).status, 404);
});

for (const v of [65, 66, 67])
  test(`a page of format ${v}, from before boards could grow, loses none of the cards it never saw`, () => {
    const { on, save } = boot(),
      all = panes(45);
    all[2].folder = 'p44';
    all[44] = { ...all[44], app: 'folder', open: true };
    save({ panes: all, most: 80, deck: [], cables: [{ from: 'p1', out: 'value', to: 'p43', in: 'value' }] });
    const was = on().layout;
    assert.equal(was.panes.length, 45);
    // It saw 40 of them, closed one and moved another, and saves in its own format.
    const old = structuredClone(was);
    delete old.most;
    old.v = v;
    old.panes = old.panes.slice(0, 40).filter((p) => p.id !== 'p5');
    delete old.panes.find((p) => p.id === 'p2').folder;
    old.panes[0].x = 9600;
    old.cables = [];
    assert.equal(save(old).status, 200);
    const now = on().layout,
      by = (id) => now.panes.find((p) => p.id === id);
    assert.equal(now.panes.length, 44);
    assert.equal(by('p5'), undefined);
    assert.equal(by('p0').x, 9600);
    assert.equal(by('p2').folder, was.panes.find((p) => p.id === 'p2').folder);
    assert.equal(now.cables.length, was.cables.length);
    assert.equal(mostOf(now), 80);
  });
