// What Hetu's own open cards get in the desk (desk/basics/host.js, host-calls.js) is the SDK that every other card has (desk/custom/sdk.js), and nothing more.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { SDK, STEADY } from '../../desk/custom/sdk.js';
import { makeCalls } from '../../desk/basics/host-calls.js';
import { readCard } from '../../src/basics/basics.js';

test('an open card has every stable call in the desk, and no call of its own', () => {
  const host = fs.readFileSync(new URL('../../desk/basics/host.js', import.meta.url), 'utf8'),
    own = [.../    const own = \{\n([\s\S]*?)\n    \};/.exec(host)[1].matchAll(/^      (\w+)(?:\(|: |,$)/gm)].map(
      (m) => m[1],
    ),
    { api } = makeCalls('c', { root: null, stops: new Set(), alive: (fn) => fn, broke() {} }),
    { sdk, ...more } = Object.getOwnPropertyDescriptors(api);
  assert.equal(sdk.value, SDK);
  assert.deepEqual([...own, ...Object.keys(more)].sort(), [...STEADY].sort());
  assert.equal(typeof more.seen.get, 'function', 'whether it’s seen is asked anew each time');
});

test('without sites or an item, a call answers as in a sealed page', async () => {
  const { api } = makeCalls('c', { root: null, stops: new Set(), alive: (fn) => fn, broke() {} });
  await assert.rejects(api.fetch('https://api.example.com/x'), /api\.example\.com isn’t in this artifact’s hosts/);
  await assert.rejects(api.fetch('nowhere'), /give a whole address/);
  assert.equal(await new Promise((done) => api.item(done)), null);
});

test('an open card’s file can’t ask for what the desk can’t give it yet', () => {
  const card = (head) =>
    `<!-- ${JSON.stringify({ name: 'X', ...head })} -->\n<main class="card-root">\n</main>\n<script>\n</script>\n`;
  assert.equal(readCard(card({})).name, 'X');
  assert.throws(() => readCard(card({ hosts: ['api.example.com'] })), /hosts/);
  assert.throws(() => readCard(card({ item: true })), /item/);
});
