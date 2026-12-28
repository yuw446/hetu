// The page may send a message again with the same key when no answer came (src/agents/sent-once.js): it's kept once.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { makeSentOnce } from '../../src/agents/sent-once.js';
import { boot } from './agent-boot.js';

const K = 'a'.repeat(32),
  DAY = 86_400_000;

test('a message with the same key is there once, also when both come at once or it was taken off since', async (t) => {
  const d = await boot(t);
  await d.join();
  await d.offers();
  const post = (key, words = 'Hello', card = d.one) =>
      d.site
        .call('/desk/api/talks', { method: 'POST', body: { card, words, key }, headers: { origin: d.site.base } })
        .then(async (r) => ({ status: r.status, json: await r.json() })),
    said = (r) => r.json.talks.flatMap((x) => x.said.map((m) => m.words));
  const all = await Promise.all([post(K), post(K), post(K)]);
  assert.deepEqual(
    all.map((r) => r.status),
    [200, 200, 200],
  );
  const now = await post(K);
  assert.equal((await post(K, 'Other words')).status, 400, 'other words under the same key are refused');
  assert.equal((await post(K, 'Hello', d.two)).status, 400, 'and so is another chat');
  assert.deepEqual(said(now), ['Hello']);
  const { wish } = now.json.talks[0].said[0];
  assert.deepEqual(now.json.keys, { [wish]: K });
  await d.next(0);
  assert.equal(d.jobs.length, 1, 'and one run');
  assert.deepEqual(
    said(await post('b'.repeat(32), 'Hello')),
    ['Hello', 'Hello'],
    'the same words with another key are another message',
  );
  await d.api('/desk/api/talks', 'DELETE', { card: d.one, all: true });
  assert.deepEqual(said(await post(K)), [], 'a late second try doesn’t bring it back');
  for (const bad of ['', 'x', 7, null, {}, 'A'.repeat(32), 'a'.repeat(65)]) assert.equal((await post(bad)).status, 400);
  // One that was refused isn't counted as sent.
  const c = 'c'.repeat(32);
  assert.equal((await post(c, '')).status, 400);
  assert.deepEqual(said(await post(c, 'Now with words')), ['Now with words']);
});

test('a key is one person’s, and goes after a month', () => {
  let now = DAY;
  const s = makeSentOnce({ db: new DatabaseSync(':memory:'), now: () => now }),
    m = { key: K, card: 'a', words: 'x' };
  s.put('Fran@example.com', m, { id: 'w1' });
  assert.ok(s.has('fran@example.com', m));
  assert.ok(!s.has('bo@example.com', m) && !s.other('bo@example.com', { ...m, words: 'y' }));
  assert.ok(s.other('fran@example.com', { ...m, words: 'y' }));
  assert.deepEqual(s.keys('bo@example.com'), {});
  now += 31 * DAY;
  s.put('fran@example.com', { ...m, key: 'b'.repeat(32) }, { id: 'w2' });
  assert.ok(!s.has('fran@example.com', m));
});
