// Addresses that open something in Hetu (desk/shared/links.js), and those that agents get (src/agents/links.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { MOST, PAGES, boardLink, cardLink, keepLink, linkTo, readLink, takeLink } from '../../desk/shared/links.js';
import { withLinks } from '../../src/agents/links.js';
import { deskFile } from '../source.js';

const HERE = 'https://hetu.example.test',
  read = (x) => readLink(x, HERE);

test('an address asks for one thing, and only on this Hetu', () => {
  assert.deepEqual(read(boardLink('b-1', HERE)), { board: 'b-1' });
  assert.deepEqual(read(cardLink('p-1', HERE)), { card: 'p-1', open: false });
  assert.deepEqual(read('/?card=p-1&code'), { card: 'p-1', open: true });
  assert.deepEqual(read('/?settings=sound'), { settings: 'sound' });
  assert.deepEqual(read('/#find=light%20bar'), { find: 'light bar' });
  assert.deepEqual(read('/#title=Tea&note=One%0ATwo+%26+three'), {
    note: { title: 'Tea', body: 'One\nTwo & three', cut: false },
  });
  for (const x of [
    '/',
    '/?passkeys',
    '/?safe',
    '/#top',
    '/account?board=b-1',
    'https://other.example.test/?board=b-1',
    `https://a@evil.test/?board=b-1`,
    'javascript:alert(1)',
    'http://hetu.example.test/?board=b-1',
  ])
    assert.equal(read(x), null, x);
});

test('what can\u2019t be read is refused, never guessed at', () => {
  for (const x of [
    '/?board=../x',
    '/?board=',
    '/?card=A%20b',
    '/?settings=nothing',
    '/?settings=constructor',
    '/#find=',
    '/#note=%20',
    `/#find=${'a'.repeat(MOST.find + 1)}`,
    '/?fill',
    '/?fill#code=%20',
    `/?fill#code=${'a'.repeat(MOST.code + 1)}`,
    `/#title=a&note=${'%20'.repeat(MOST.address / 3)}`,
  ])
    assert.deepEqual(read(x), { wrong: true }, x.slice(0, 40));
  const long = read(`/#note=${'a'.repeat(MOST.note + 1)}`).note;
  assert.deepEqual([long.body.length, long.cut], [MOST.note, true]);
  assert.deepEqual(read('/?fill#name=x&code=a%E2%80%8Bb%F0%9F%91%A9%E2%80%8D%F0%9F%8C%BE'), {
    code: { name: 'x', code: 'ab👩\u200d🌾', hid: true },
  });
  assert.equal(
    read(`/#note=${encodeURIComponent('a\u{fe01}\u{34f}\u{180b}\u{2800}b ❤\u{fe0f}')}`).note.body,
    'ab ❤\u{fe0f}',
  );
  assert.equal(read(`/#note=${encodeURIComponent(`a\n\nb${'\n \t'.repeat(400)}\nc`)}`).note.body, 'a\n\nb\n\n\nc');
  for (const x of [
    { board: 'b' },
    { card: 'c', open: true },
    { settings: 'keys' },
    { find: 'a & b' },
    { note: { title: 'T#', body: 'a\nb', cut: false } },
    { code: { name: 'N', code: '<p>&</p>\n', hid: false } },
  ])
    assert.deepEqual(read(linkTo(x, HERE)), x);
  assert.deepEqual(read('/#find=a%E2%80%AEb%0A%00c'), { find: 'ab c' }, 'no hidden characters, on one line');
});

test('signed out, the link waits in the tab for a while, and is used once', () => {
  const kept = new Map(),
    store = () => ({
      getItem: (k) => kept.get(k) ?? null,
      setItem: (k, v) => kept.set(k, v),
      removeItem: (k) => kept.delete(k),
    });
  let at = 1000;
  const o = { store, now: () => at };
  keepLink({ board: 'b-1' }, HERE, o);
  assert.deepEqual(takeLink(HERE, o), { board: 'b-1' });
  assert.equal(takeLink(HERE, o), null);
  keepLink({ wrong: true }, HERE, o);
  assert.deepEqual(takeLink(HERE, o), { wrong: true });
  keepLink({ note: { title: 'T', body: 'a', cut: true } }, HERE, o);
  assert.equal(takeLink(HERE, o).note.cut, true);
  keepLink({ board: 'b-1' }, HERE, o);
  at += 15 * 60_000;
  assert.equal(takeLink(HERE, o), null);
  kept.set('hetu-link', '{');
  assert.equal(takeLink(HERE, o), null);
  assert.equal(
    takeLink(HERE, {
      store: () => {
        throw new Error('private');
      },
    }),
    null,
  );
});

test('each page of Settings that an address names is there', () => {
  const settings = deskFile('settings.js');
  for (const [k, name] of Object.entries(PAGES))
    if (k !== 'keys') assert.ok(settings.includes(`{ name: '${name}'`), name);
});

test('agents get the address of a board, and of its cards', () => {
  const b = { id: 'b-1', name: 'Tea' },
    w = (r) => withLinks(r, HERE);
  assert.deepEqual(w({ board: b, card: 'p-1' }), {
    board: { ...b, link: `${HERE}/?board=b-1` },
    card: 'p-1',
    card_link: `${HERE}/?card=p-1`,
  });
  assert.equal(w({ board: b, card: { id: 'p-2' } }).card_link, `${HERE}/?card=p-2`);
  const all = w({ boards: [b], board: { ...b, cards: [{ id: 'p-1' }] } });
  assert.deepEqual([all.boards[0].link, all.card_links], [`${HERE}/?board=b-1`, `${HERE}/?card=<card id>`]);
  assert.deepEqual(
    [w({ notes: [] }), w({ board: 'Tea' }), withLinks({ board: b }, '')],
    [{ notes: [] }, { board: 'Tea' }, { board: b }],
  );
});

test('code out of a link is held as a stranger\u2019s, unless they have that very code themselves', async (t) => {
  const { makeDesk } = await import('../../src/boards/desk.js'),
    { makeMade } = await import('../../src/custom/made.js'),
    { DatabaseSync } = await import('node:sqlite');
  const db = new DatabaseSync(':memory:'),
    desk = makeDesk({ db }),
    made = makeMade({ db, desk }),
    E = 'fran@example.test',
    CODE = '<p>one</p>';
  assert.equal(made.takeLinked(E, CODE).known, null);
  const r = made.takeLinked(E, CODE, 'Their name'),
    a = made.get(E, r.made.id);
  assert.deepEqual([r.status, a.held, a.given, a.linked, a.hosts, a.code], [200, true, true, true, [], CODE]);
  const seen = made.tool(E, 'artifact_get', { artifact: a.id });
  assert.match(seen.from_link, /from a link/);
  assert.equal(seen.from_file, undefined);
  assert.equal(made.takeLinked(E, CODE).known, null, 'a link that came before doesn\u2019t vouch for the next');
  assert.equal((await made.letRun(E, a.id, a.stamp)).status, 200);
  assert.equal(made.takeLinked(E, CODE).known, null);
  const own = made.tool(E, 'artifact_make', { name: 'Mine', code: '<p>two</p>', place: false, author: 'you' }).artifact;
  assert.equal(made.takeLinked(E, '<p>two</p>').known, 'Mine');
  assert.equal(made.takeLinked(E, '<p>two</p>', 'Not mine').made.id, own);
  assert.equal(made.takeLinked(E, '<p>two</p> ').known, null);
});
