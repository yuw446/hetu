// What X-ray points at just now (desk/agents/xray-now.js), and the way there when it's out of view (desk/agents/xray-way.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeNow } from '../../desk/agents/xray-now.js';
import { wayTo } from '../../desk/agents/xray-way.js';

const mouse = { pointerType: 'mouse' };
function boot() {
  const s = {
    lit: null,
    writing: null,
    stop: null,
    drawn: 0,
    told: new Map(),
  };
  const now = makeNow({
    turn: () => s.lit,
    writing: () => s.writing,
    stop: () => s.stop,
    told: (t) => s.told.get(t),
    changed: () => s.drawn++,
  });
  const told = [
      { k: 'k1', card: 'a', name: 'A', n: 1 },
      { k: 't1', within: { card: 'a', is: 'control', name: 'reach' }, name: 'Reach', n: 2 },
    ],
    t = { id: 1 };
  s.told.set(t, told);
  return { s, now, t, told, at: () => now.lit()?.now?.name ?? null };
}

test('it points at the last name while an answer is written, then at the name under the mouse or the one that was pressed', () => {
  const { s, now, t, told, at } = boot();
  assert.equal(now.lit(), null);
  s.lit = s.writing = t;
  assert.equal(at(), 'Reach');
  s.writing = null;
  assert.equal(at(), null, 'once it’s written, all of it is lit alike');
  const name = now.on({ t, k: 'k1' });
  name.onpointerenter({ pointerType: 'touch' });
  assert.equal(at(), null, 'a finger points by pressing');
  name.onpointerenter(mouse);
  name.onpointerenter(mouse);
  assert.deepEqual([at(), s.drawn], ['A', 1]);
  now.keep({ t, k: 't1' });
  assert.equal(at(), 'A', 'the mouse comes first');
  name.onpointerleave();
  assert.equal(at(), 'Reach');
  s.told.set(t, told.slice(0, 1)); // its control is gone
  assert.equal(at(), null);
  s.lit = null;
  assert.equal(now.lit(), null, 'what was pressed goes with its answer');
});

test('on a tour it points at a part of the stop, and of no other card', () => {
  const { s, now, at } = boot();
  s.stop = { id: 'a', n: 3 };
  assert.deepEqual([...now.lit().cards], [['a', 3]]);
  now.keep({ part: { card: 'a', is: 'control', name: 'reach', label: 'Reach' } });
  assert.equal(at(), 'Reach');
  assert.equal(now.lit().inside.length, 1);
  s.stop = { id: 'b', n: 4 };
  assert.deepEqual([at(), now.lit().inside], [null, []]);
});

test('the way to what’s out of view is at the edge on its side, and there’s none when it shows', () => {
  const room = { w: 1000, h: 800 },
    way = (x, y, w = 100, h = 100) => wayTo({ x, y, w, h }, room, [80, 40]);
  assert.equal(way(450, 350), null);
  assert.equal(way(-60, 350), null, 'enough of it shows');
  assert.equal(way(500, 300, 0, 0), null, 'a cord’s middle has no size');
  assert.deepEqual(way(1500, 350), { x: 944, y: 400, turn: 0 });
  assert.deepEqual(way(-600, 350), { x: 56, y: 400, turn: 180 });
  assert.deepEqual(way(450, 1500), { x: 500, y: 764, turn: 90 });
  assert.equal(way(450, -500).turn, -90);
});
