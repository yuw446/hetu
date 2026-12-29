// Hearing at once that a board was saved elsewhere (desk/boards/hearing.js, and saved() in src/agents/live.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { inTurn, makeHearing, oneByOne, waitFor } from '../../desk/boards/hearing.js';
import { makeLive } from '../../src/agents/live.js';

const soon = () => new Promise((r) => setImmediate(r));
function page({ look, busy = () => false } = {}) {
  const boards = [{ id: 'a', version: 3 }],
    dirty = new Set(),
    waits = [],
    p = { boards, dirty, looks: 0, waits };
  p.told = makeHearing({
    ...{ boards: () => boards, dirty, busy },
    look: async () => {
      p.looks++;
      look?.(p);
    },
    later: (go) => waits.push(go),
  });
  /** The next wait is over. */
  p.next = async () => {
    waits.shift()();
    await soon();
  };
  return p;
}

test('a newer board is asked for at once, and one that’s here already isn’t', async () => {
  const p = page({ look: (x) => (x.boards[0].version = 4) });
  await p.told({ a: 3 });
  assert.equal(p.looks, 0);
  await p.told({ a: 4 });
  assert.equal(p.looks, 1);
  assert.equal(p.waits.length, 0);
});

test('this page’s own save isn’t asked for: it waits for its answer', async () => {
  const p = page();
  p.dirty.add('a');
  const done = p.told({ a: 4 });
  await p.next();
  assert.equal(p.looks, 0);
  p.boards[0].version = 4;
  p.dirty.clear();
  await p.next();
  await done;
  assert.equal(p.looks, 0);
});

test('while a card is dragged it waits, and what’s told meanwhile counts too', async () => {
  let drags = true;
  const p = page({ look: (x) => (x.boards[0].version = 5), busy: () => drags }),
    done = p.told({ a: 4 });
  assert.equal(p.told({ a: 5 }), null);
  await p.next();
  assert.equal(p.looks, 0);
  drags = false;
  await p.next();
  await done;
  assert.equal(p.looks, 1);
});

test('it gives up after a few looks that bring nothing, and hears the next save again', async () => {
  const p = page(),
    done = p.told({ a: 4 });
  await soon();
  while (p.waits.length) await p.next();
  await done;
  assert.equal(p.looks, 5);
  await p.told({ a: 4 });
  assert.equal(p.looks, 5, 'the one that didn’t come isn’t asked for again');
  void p.told({ a: 6 });
  assert.equal(p.looks, 6);
});

test('a look asked for while one is under way comes after it, once for all who asked, and the one every 4 seconds adds none', async () => {
  const ends = [],
    waits = [],
    hows = [];
  let busy = false;
  const look = inTurn(
    async (how) => {
      if (busy && !how.back) return;
      hows.push(how);
      busy = true;
      await new Promise((r) => ends.push(r));
      busy = false;
    },
    (r) => waits.push(r),
  );
  look();
  let had = 0;
  const all = [look(), look()].map((p) => p.then(() => had++));
  look({ idle: true });
  assert.equal(hows.length, 1);
  ends.shift()();
  await soon();
  assert.equal(hows.length, 2);
  assert.equal(had, 0, 'they wait for the second');
  ends.shift()();
  await Promise.all(all);
  assert.equal(hows.length, 2);
  // One that never ends holds nobody up for good.
  look();
  look();
  assert.equal(hows.length, 3);
  busy = false;
  waits.forEach((r) => r());
  await soon();
  assert.equal(hows.length, 4);
});

test('saves go one at a time, also after one that failed', async () => {
  let now = 0,
    n = 0;
  const go = [],
    save = oneByOne(async () => {
      n++;
      assert.equal(++now, 1);
      await new Promise((r, no) => go.push(r, no));
      now--;
    });
  const first = save(),
    second = save();
  assert.equal(n, 1, 'the first begins at once');
  now--;
  go[1](new Error('offline'));
  await assert.rejects(first);
  await soon();
  assert.equal(n, 2);
  go[2]();
  await second;
  void save();
  assert.equal(n, 3);
});

test('the open pages of that person hear of a save, once for several in a row, and nobody else does', async () => {
  const live = makeLive(),
    heard = [],
    others = [];
  let version = 1,
    asked = 0;
  const stamps = () => (asked++, [{ id: 'a', version }]);
  live.saved('fran@example.com', stamps);
  await soon();
  assert.equal(asked, 0, 'with no page open nothing is looked up');
  const stop = live.watch('fran@example.com', (x, kind) => kind === 'saved' && heard.push(x));
  const stopOther = live.watch('mira@example.com', (x, kind) => kind === 'saved' && others.push(x));
  live.saved('Fran@example.com', stamps);
  version = 2;
  live.saved('fran@example.com', stamps);
  await soon();
  assert.deepEqual(heard, [{ a: 2 }]);
  assert.deepEqual(others, []);
  stop();
  stopOther();
});

test('a change is saved sooner while somebody else is there, also while it goes on changing', () => {
  assert.equal(waitFor(0, false), 600);
  assert.equal(waitFor(5000, false), 600);
  assert.equal(waitFor(0, true), 150);
  assert.equal(waitFor(450, true), 50);
  assert.equal(waitFor(900, true), 0);
});
