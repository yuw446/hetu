// How custom cards start while a board loads (desk/custom/pace.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makePace } from '../../desk/custom/pace.js';

/** Pauses run on a clock that only run() moves. */
function world({ alone = false } = {}) {
  let t = 10_000,
    rests = [];
  const w = { busy: false, pressed: -Infinity, now: () => t };
  w.pace = makePace({
    alone: () => alone,
    busy: () => w.busy,
    pressed: () => w.pressed,
    now: () => t,
    rest: (ms) =>
      new Promise((go) => {
        rests.push({ at: t + ms, go });
      }),
  });
  w.run = async (ms) => {
    const end = t + ms;
    for (;;) {
      await new Promise((r) => {
        setImmediate(r);
      });
      const next = rests.toSorted((a, b) => a.at - b.at)[0];
      if (!next || next.at > end) break;
      rests = rests.filter((x) => x !== next);
      t = next.at;
      next.go();
    }
    t = end;
  };
  w.started = [];
  w.ask = (id, how = {}, card = {}) => {
    const v = { id, ...card };
    w.pace.turn(v, { still: () => true, ...how }).then((yes) => w.started.push(yes ? id : `not ${id}`));
    return v;
  };
  return w;
}

test('where cards share the page’s thread they start one by one, and elsewhere four at a time', async () => {
  const w = world(),
    a = w.ask('a');
  w.ask('b');
  w.ask('c');
  await w.run(1000);
  assert.deepEqual(w.started, ['a']);
  w.pace.up(a);
  await w.run(100);
  assert.deepEqual(w.started, ['a', 'b']);
  await w.run(4100);
  assert.deepEqual(w.started, ['a', 'b', 'c'], 'one that never comes isn’t waited for');
  const x = world({ alone: true });
  for (const id of ['a', 'b', 'c', 'd', 'e']) x.ask(id);
  await x.run(100);
  assert.deepEqual(x.started, ['a', 'b', 'c', 'd']);
});

test('no card starts right after a press, but not for ever, and one that was pressed for goes at once', async () => {
  const w = world();
  w.pressed = w.now();
  w.ask('a');
  await w.run(100);
  assert.deepEqual(w.started, []);
  await w.run(100);
  assert.deepEqual(w.started, ['a']);
  const x = world();
  x.pressed = Infinity;
  x.ask('a');
  x.ask('b', { asked: true });
  await x.run(100);
  assert.deepEqual(x.started, ['b']);
  await x.run(4500);
  assert.deepEqual(x.started, ['b', 'a']);
});

test('a card that draws with the graphics card waits while a menu is open, the others don’t', async () => {
  const w = world();
  w.busy = true;
  w.ask('room', {}, { heavy: true });
  const a = w.ask('a');
  await w.run(5000);
  assert.deepEqual(w.started, ['a']);
  w.pace.up(a);
  w.busy = false;
  await w.run(100);
  assert.deepEqual(w.started, ['a', 'room']);
});

test('a card that’s gone holds up no other, and doesn’t start itself', async () => {
  const w = world();
  let here = true;
  w.ask('a', { still: () => here });
  await w.run(50);
  w.ask('b', { still: () => here });
  w.ask('c');
  here = false;
  await w.run(100);
  assert.deepEqual(w.started, ['a', 'not b', 'c']);
});
