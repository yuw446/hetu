// The rules of links in a card's chat (desk/agents/talk-links.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addressOf, asksFor, shifted, withWords, written } from '../../desk/agents/talk-links.js';

test('a link moves along with its words, and goes when they change', () => {
  const l = [{ start: 5, end: 8, href: 'https://a.b' }];
  assert.deepEqual(shifted(l, 'like the one', 'Hi, like the one')[0].start, 9);
  assert.deepEqual(shifted(l, 'like the one', 'like the one, yes'), l);
  assert.deepEqual(shifted(l, 'like the one', 'like thXe one'), []);
  assert.deepEqual(shifted(l, 'like the one', ''), []);
});

test('links are written out as in a note', () => {
  assert.equal(
    written('see [it] and Speed', [
      { start: 13, end: 18, card: 'speed' },
      { start: 4, end: 8, href: 'https://a.b/x_(y)' },
    ]),
    'see [\\[it\\]](https://a.b/x_%28y%29) and [[card:speed]]',
  );
});

test('@ and [[ ask for a card, an e-mail address doesn’t', () => {
  assert.deepEqual(asksFor('with @spe'), { start: 5, words: 'spe' });
  assert.deepEqual(asksFor('@'), { start: 0, words: '' });
  assert.deepEqual(asksFor('from [[night gar'), { start: 5, words: 'night gar' });
  for (const x of ['me@example', 'a @ b', '[[done]] ', 'plain']) assert.equal(asksFor(x), null, x);
});

test('what’s an address, and what isn’t', () => {
  assert.equal(addressOf(' https://a.b/c '), 'https://a.b/c');
  assert.equal(addressOf('home.test/x'), 'https://home.test/x');
  for (const x of ['Speed', 'two words.here', 'javascript:alert(1)', '']) assert.equal(addressOf(x), '', x);
});

test('words with cards in them go under a draft with their links, and only once', () => {
  const places = [{ card: 'p-1', name: 'Dial', icon: 'dial' }],
    kept = { text: 'See Dial', links: [{ start: 4, end: 8, card: 'p-1' }] };
  const all = withWords(kept, 'See Dial', '[[card:p-1]] and [[card:p-9]] broke.', places, 2000);
  assert.equal(all, 'See Dial\n\nDial and a card broke.');
  assert.equal(written(all, kept.links), 'See [[card:p-1]]\n\n[[card:p-1]] and a card broke.');
  assert.equal(withWords(kept, all, '[[card:p-1]] and [[card:p-9]] broke.', places, 2000), all);
  assert.equal(kept.links.length, 2);
});
