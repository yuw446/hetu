import { test } from 'node:test';
import assert from 'node:assert/strict';
import { atRest, savedFirst, wordsFirst } from '../../desk/boards/rest.js';

test('a card that fills the window is saved in its own place and size', () => {
  const layout = {
    camera: { x: 0, y: 0, scale: 1 },
    panes: [
      { id: 'a', app: 'paint', who: 'gemini', x: 8, y: 8, w: 1200, h: 700 },
      { id: 'b', x: 1, y: 2, w: 3, h: 4 },
    ],
  };
  const large = { id: 'a', cam: { x: 5, y: 6, scale: 0.5 }, rect: { x: 48, y: 24, w: 360, h: 408 } },
    sent = JSON.parse(atRest(layout, large, () => JSON.stringify(layout)));
  assert.deepEqual(
    sent.panes[0],
    { id: 'a', app: 'paint', who: 'gemini', x: 48, y: 24, w: 360, h: 408 },
    'with what was changed on it meanwhile',
  );
  assert.deepEqual([sent.camera, sent.panes[1]], [large.cam, layout.panes[1]]);
  assert.deepEqual(
    [layout.camera, layout.panes[0].w],
    [{ x: 0, y: 0, scale: 1 }, 1200],
    'and it still fills the window',
  );
  assert.throws(
    () =>
      atRest(layout, large, () => {
        throw new Error('no');
      }),
    /no/,
  );
  assert.equal(layout.panes[0].w, 1200);
  assert.equal(
    atRest(layout, null, () => layout.panes[0].w),
    1200,
  );
  assert.equal(
    atRest(layout, { ...large, id: 'gone' }, () => layout.camera),
    large.cam,
  );
});

test('a run waits until its board is saved', async () => {
  const dirty = new Set(['b', 'other']),
    refused = new Set(),
    did = [],
    mine = () => ['b'],
    flush = async () => {
      await null;
      did.push('saved');
      dirty.clear();
      return true;
    };
  assert.equal(await savedFirst({ mine, dirty, refused, flush }), '');
  assert.deepEqual(did, ['saved']);
  assert.equal(await savedFirst({ mine, dirty, refused, flush }), '');
  assert.equal(did.length, 1, 'nothing to save');
  dirty.add('other');
  assert.equal(
    await savedFirst({ mine, dirty, refused, flush: async () => false }),
    '',
    'another board doesn’t hold it up',
  );
  // Changed again while it was sent.
  let n = 0;
  dirty.add('b');
  assert.equal(
    await savedFirst({
      mine,
      dirty,
      refused,
      flush: async () => {
        if (++n === 2) dirty.clear();
        return true;
      },
    }),
    '',
  );
  assert.equal(n, 2);
});
test('without that it doesn’t start, and says so', async () => {
  const mine = () => ['b'],
    dirty = new Set(['b']),
    refused = new Set();
  let n = 0;
  assert.match(
    await savedFirst({
      mine,
      dirty,
      refused,
      flush: async () => {
        n++;
        return false;
      },
    }),
    /^Not started: .*isn’t saved/,
  );
  assert.equal(n, 1);
  // The server turned the last one down: tried once more, and it's no again.
  dirty.clear();
  refused.add('b');
  assert.match(
    await savedFirst({
      mine,
      dirty,
      refused,
      flush: async () => {
        dirty.clear();
        return true;
      },
    }),
    /isn’t saved/,
  );
  assert.equal(
    await savedFirst({
      mine,
      dirty,
      refused,
      flush: async () => {
        dirty.clear();
        refused.clear();
        return true;
      },
    }),
    '',
  );
});
test('and until the prompts are', async () => {
  const card = (o) => ({
    saves: 0,
    async save() {
      this.saves++;
      return o.works !== false;
    },
    ...o,
  });
  const due = card({ saving: 7 }),
    idle = card({}),
    done = card({ sent: Promise.resolve({ ok: true }) }),
    lost = card({ sent: Promise.resolve({ ok: false }) });
  assert.equal(await wordsFirst([due, idle, done, lost]), '');
  assert.deepEqual(
    [due, idle, done, lost].map((v) => v.saves),
    [1, 0, 0, 1],
  );
  assert.match(await wordsFirst([done, card({ saving: 7, works: false })]), /old words/);
});
