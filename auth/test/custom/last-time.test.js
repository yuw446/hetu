// How it ended last time (desk/custom/last-time.js): the cards of a page that went down wait, and those of another open tab don't.
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeLastTime, mark, stuck, lostTwice, CRASHED } from '../../desk/custom/last-time.js';

/** A browser with its storage and its locks. A page that goes down lets go of its locks, and takes nothing back. */
function browser() {
  const kept = {},
    held = new Map();
  const disk = Object.defineProperties(kept, {
    getItem: { value: (k) => kept[k] ?? null },
    setItem: {
      value: (k, x) => {
        kept[k] = x;
      },
    },
    removeItem: {
      value: (k) => {
        delete kept[k];
      },
    },
  });
  globalThis.localStorage = disk;
  let n = 0;
  return {
    kept,
    page() {
      const mine = `hetu-made-ran:${++n}`;
      const locks = {
        request: async (name, go) => {
          held.set(name, true);
          await go();
          held.delete(name);
        },
        query: async () => ({ held: [...held.keys()].map((name) => ({ name })) }),
      };
      return {
        ...makeLastTime({ disk: () => disk, locks, name: mine, hidden: () => false }),
        down: () => held.delete(mine),
      };
    },
  };
}
const views = (...ids) => ids.map((id) => ({ id, frame: {} }));

test('after a page went down its cards wait, once started they don’t', async () => {
  const b = browser(),
    page = b.page();
  page.note([...views('a', 'b'), { id: 'waits', frame: null }, { id: 'tried', frame: {}, trial: {} }]);
  page.down();
  await b.page().known;
  assert.deepEqual(['a', 'b', 'waits', 'tried'].map(stuck), [CRASHED, CRASHED, '', '']);
  mark('a', false);
  await b.page().known;
  assert.deepEqual(['a', 'b'].map(stuck), ['', CRASHED]);
});

test('a page that was left, and one that’s still open in another tab, didn’t go down', async () => {
  const b = browser(),
    left = b.page(),
    open = b.page();
  left.note(views('a'));
  open.note(views('b'));
  left.clear();
  await b.page().known;
  assert.deepEqual(['a', 'b'].map(stuck), ['', '']);
  assert.equal(Object.keys(b.kept).length, 1, 'the open one’s note stays');
  left.note(views('a'));
  left.down();
  await b.page().known;
  assert.equal(stuck('a'), CRASHED, 'one that came back is noted again');
});

test('graphics lost twice in ten minutes, not by two canvases at once', () => {
  const v = {};
  assert.deepEqual(
    [10, 500, 300_000, 1_200_000, 1_300_000].map((at) => lostTwice(v, at)),
    [false, false, true, false, true],
  );
});
