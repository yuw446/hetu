import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import zlib from 'node:zlib';
import { load, makeMeaning } from '../../desk/boards/meaning.js';
import { alsoOf } from '../../desk/boards/search.js';
import { bootAuth } from '../helpers.js';

const unpacked = (name) => {
  const b = zlib.gunzipSync(fs.readFileSync(new URL(`../../desk/meaning/${name}.gz`, import.meta.url)));
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.length);
};
const words = Buffer.from(unpacked('words.txt')).toString(),
  close = makeMeaning(words, unpacked('table.bin'));
const cards = [
  ['note', 'Note', 'Markdown, every version kept'],
  ['ai', 'Semantic', 'Works on what you plug in'],
  ['camera', 'Webcam'],
  ['timer', 'Timer', 'Starts one on a schedule'],
  ['range', 'Range', 'Inverts a number, or fits it between two others'],
  ['volume', 'Volume', 'Plays it out loud'],
  ['listen', 'Listen', 'Speech, from a Mic'],
  ['made:bill', 'Bill', 'Splits a restaurant bill: put in the bill, the tip % and how many are paying'],
  ['made:gua', '八卦', '八卦速查：先天数、五行、后天位与类象'],
].map(([key, name, about]) => ({ key, name, about }));
const first = (q) => close(cards, q, alsoOf)[0]?.key;

test('a card is found by what is meant, in English and in Chinese', () => {
  for (const [typed, key] of [
    ['split the check at dinner', 'made:bill'],
    ['flip a number upside down', 'range'],
    ['turn speech into text', 'listen'],
    ['jot something down', 'note'],
    ['写点东西', 'note'],
    ['算卦', 'made:gua'],
    ['每天早上自动运行', 'timer'],
  ])
    assert.equal(first(typed), key, typed);
});

test('only a few, and none for what is no word, or too long to be a search', () => {
  assert.ok(close(cards, 'sound', alsoOf).length <= 4);
  for (const typed of ['', '  ', 'asdf', 'x', '!?', 'speech '.repeat(40)])
    assert.deepEqual(close(cards, typed, alsoOf), [], typed);
});

test("a card of someone's own needs no other words, and odd names do no harm", () => {
  assert.deepEqual(
    close(
      [
        { key: 'toString', name: '🎈' },
        { key: 'made:x', name: '' },
      ],
      'balloon',
      alsoOf,
    ),
    [],
  );
});

test('a table that belongs to other words is refused', () => {
  assert.throws(() => makeMeaning(words, new ArrayBuffer(pieces() * 4 + 128)), /belong together/);
});
const pieces = () => words.split('\n').length;

test('a download that broke off is asked for again, past what the browser kept', async (t) => {
  const asked = [],
    table = unpacked('table.bin');
  t.mock.method(globalThis, 'fetch', async (url, { cache }) => {
    asked.push([url.split('/').pop(), cache]);
    return new Response(url.endsWith('words.txt') ? words : table.slice(0, cache === 'reload' ? undefined : 1000));
  });
  const how = await load('/m');
  assert.equal(how(cards, 'split the check', alsoOf)[0].key, 'made:bill');
  assert.deepEqual(asked, [
    ['words.txt', 'default'],
    ['table.bin', 'default'],
    ['words.txt', 'reload'],
    ['table.bin', 'reload'],
  ]);
  assert.equal(await load('/m'), how);
  assert.equal(asked.length, 4, 'once');
});

test("the table's files: gzipped, kept by the browser, and nothing else from their folder", async (t) => {
  const { base } = await bootAuth(t, { desk: true });
  for (const f of ['words.txt', 'table.bin']) {
    const r = await fetch(`${base}/desk/meaning/1/${f}`);
    assert.equal(r.status, 200, f);
    assert.match(r.headers.get('cache-control'), /immutable/);
    assert.ok((await r.arrayBuffer()).byteLength > 1e5, 'whole, once unpacked');
  }
  for (const f of ['README.md', 'toString', '..%2Fdesk.js'])
    assert.equal((await fetch(`${base}/desk/meaning/1/${f}`)).status, 404, f);
});
