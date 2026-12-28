// Notes shown to friends: what's left out of their words (src/friends/lines.js), and when they're read again (src/friends/notes.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeLines } from '../../src/friends/lines.js';
import { GONE, makeWords } from '../../src/friends/notes.js';
import { makeWriting } from '../../src/friends/writing.js';

const host = 'hetu.example.com',
  L = makeLines({ host, hide: (x) => x.includes('fran@example.com') });

test('taking something out doesn’t join what stood around it into something private', () => {
  for (const x of ['/de<a b=c>sk/file/1', '<!<!-- x -->-- secret', '[[[[A thought]]]]', 'B-<a b=c>004']) {
    const seen = L.plain(x);
    assert.equal(L.plain(seen), seen, x);
    for (const no of ['/desk', '[[', 'B-004']) assert.ok(!seen.includes(no), `${x} gave ${seen}`);
  }
});

test('no line of a note takes long, whatever it’s made of', () => {
  const long = (x, n = 60_000) => x.repeat(n / x.length);
  for (const x of [
    `<a${long('=', 200_000)}<`,
    long('<a =', 200_000),
    long('<a', 200_000),
    long('['),
    long('[a]('),
    long('<!--'),
  ]) {
    const from = performance.now();
    L.plain(x);
    assert.ok(performance.now() - from < 1000, `${x.slice(0, 8)}… took ${performance.now() - from} ms`);
  }
  assert.equal(L.plain('a <b> c <a b=c>d</a> <x y'), 'a <b> c d</a> <x y');
});

function setUp() {
  const kept = { n1: { body: 'one', version: 1 }, n2: { body: 'two [x](/desk/file/1)', version: 4 } },
    sent = [];
  let watching = 1,
    reads = 0;
  const words = {
      host,
      boards: { hers: () => /fran@example\.com/ },
      readNote: async (e, id) => {
        reads++;
        if (!kept[id]) throw new Error('gone');
        return { ...kept[id] };
      },
    },
    notes = makeWriting(words);
  const s = {
    email: 'fran@example.com',
    cards: [{ id: 'c1', piece: 'n1' }, { id: 'c2', piece: 'n2' }, { id: 'c3' }],
    streams: { send: (x) => sent.push(x), count: () => watching },
  };
  return { kept, sent, notes, words, s, reads: () => reads, away: () => (watching = 0) };
}

test('a note that’s saved goes to friends once, by the card’s new id and never the note’s', async () => {
  const { kept, sent, notes, s } = setUp();
  s.notes = await notes.begin(s.email, s.cards);
  const got = (all) =>
    Object.fromEntries(Object.entries(all).map(([id, n]) => [id, [n.v, n.parts.map((x) => x.text ?? x), !!n.may]]));
  assert.deepEqual(got(notes.all(s)), { c1: [1, ['one'], false], c2: [4, ['two x'], false] });
  kept.n1 = { body: 'one, by fran@example.com\nmore', version: 2 };
  notes.tick(s);
  await s.reading;
  notes.tick(s);
  await s.reading;
  assert.equal(sent.length, 1);
  assert.deepEqual(got(sent[0].notes), { c1: [2, ['', 'more'], false] });
  // An older version that's read late changes nothing.
  kept.n1 = { body: 'one', version: 1 };
  notes.tick(s);
  await s.reading;
  assert.equal(notes.all(s).c1.v, 2);
});

test('a note that isn’t shown isn’t read, nor is any while nobody watches', async () => {
  const { notes, s, reads, away } = setUp();
  s.notes = await notes.begin(s.email, [s.cards[0]]);
  assert.equal(reads(), 1);
  notes.saved(s, 'n2');
  away();
  notes.tick(s);
  assert.equal(reads(), 1);
  assert.deepEqual(Object.keys(notes.all(s)), ['c1']);
});

test('a note that’s gone or in the bin leaves the show; while it only can’t be reached its last words stay', async () => {
  const { kept, notes, s } = setUp(),
    lost = [];
  notes.onLost((show, piece) => lost.push(piece));
  s.notes = await notes.begin(s.email, s.cards);
  delete kept.n1; // the service doesn't answer
  kept.n2 = { ...kept.n2, binned: '2026-01-01' };
  await notes.fresh(s);
  assert.deepEqual(lost, ['n2']);
  assert.deepEqual(Object.keys(notes.all(s)), ['c1']);
  assert.deepEqual(notes.all(s).c1.parts, ['one']);
  kept.n1 = GONE;
  notes.tick(s);
  await s.reading;
  assert.deepEqual(lost, ['n2', 'n1']);
  assert.equal(await notes.begin(s.email, [{ id: 'c1', piece: 'n1' }]), null);
  assert.equal(await notes.wordsOf(s.email, 'n2'), null);
});

test('of a very long note only whole lines go, as many as fit', async () => {
  const { kept, notes, s } = setUp();
  kept.n1 = { body: `first\n${'x'.repeat(59_000)}\nsecret ${'y'.repeat(2000)}`, version: 1 };
  const words = await notes.wordsOf(s.email, 'n1');
  assert.ok(words.startsWith('first\nxxx') && words.length < 60_000);
  assert.ok(!words.includes('secret'));
  assert.match(words, /too long to show/);
});

test('nothing starts with a note that can’t be read', async () => {
  const { notes, s } = setUp();
  assert.equal(await notes.begin(s.email, [{ id: 'c9', piece: 'gone' }]), null);
  assert.equal(await notes.wordsOf(s.email, 'gone'), null);
});

test('what a card fed by a note heard or saved goes by the same rules, however deep and in its names too', () => {
  const { words } = setUp(),
    notes = makeWords(words);
  const got = notes.within('fran@example.com', {
    n: 3,
    on: true,
    no: null,
    'B-004': ['x', { t: '[a](/desk/file/1)' }],
  });
  assert.deepEqual(got, { n: 3, on: true, no: null, '(a box)': ['x', { t: 'a' }] });
  let deep = '/desk/file/1';
  for (let i = 0; i < 30; i++) deep = [deep];
  assert.ok(!JSON.stringify(notes.within('fran@example.com', deep)).includes('/desk'));
});
