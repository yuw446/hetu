// How many runs of a card's chain wait, as its own code hears it (hetu.waiting): in the desk (agents/waiting.js) and in a sealed page (custom/waits.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { onWaiting, tellWaiting } from '../../desk/agents/waiting.js';
import { makeWaits } from '../../desk/custom/waits.js';
import { framePage } from '../../src/custom/made.js';

test('a card hears how many of its own runs wait, at once and at each change', () => {
  tellWaiting({ a: 1 }, {});
  const a = [],
    b = [],
    end = onWaiting('a', (n, { forYes }) => a.push(`${n} ${forYes}`));
  onWaiting('b', (n) => b.push(n));
  tellWaiting({ a: 1 }, {});
  tellWaiting({ a: 2, other: 5 }, { a: 'ask' });
  tellWaiting({}, { a: 'ask' });
  assert.deepEqual(a, ['1 false', '2 true', '0 false']);
  assert.deepEqual(b, [0], 'nothing of another card');
  end();
  tellWaiting({ a: 3 }, {});
  assert.equal(a.length, 3);
});

test('in a sealed page a mistake in one doesn’t keep the others from hearing', async () => {
  const said = [],
    heard = [],
    w = makeWaits((e) => said.push(e.message));
  w.on(() => {
    throw new Error('at once');
  });
  w.on((n, how) => heard.push([n, how.forYes]));
  w.on('count');
  w.are({ n: 2, forYes: true });
  await null;
  assert.deepEqual(heard, [
    [0, false],
    [2, true],
  ]);
  assert.deepEqual(said, ['at once', 'hetu.waiting takes a function.', 'at once']);
});

test('every card’s page has it', () =>
  assert.match(framePage('<main class="card-root"></main>'), /function makeWaits\(/));
