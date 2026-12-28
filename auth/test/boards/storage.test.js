// What a board keeps, card by card (src/boards/storage.js), and how it's said (desk/boards/stored.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { makeBoardStorage } from '../../src/boards/storage.js';
import { makeDesk } from '../../src/boards/desk.js';
import { makeMade } from '../../src/custom/made.js';
import { makeWishes } from '../../src/agents/wishes.js';
import { makeTalks } from '../../src/agents/talks.js';
import { makeTalkFiles } from '../../src/agents/talk-files.js';
import { makeStory } from '../../src/agents/story.js';
import { kindsIn } from '../../src/people/allowance.js';
import { KINDS } from '../../desk/settings/takes-room.js';
import { linesOf, mostOf, rowsOf } from '../../desk/boards/stored.js';

const FRAN = 'fran@example.com',
  FRIEND = 'friend@example.com';
const at = (n) => ({ x: n * 480, y: 0, w: 432, h: 360 });

function world({ notes = [], up = true } = {}) {
  const db = new DatabaseSync(':memory:'),
    desk = makeDesk({ db }),
    made = makeMade({ db, desk }),
    wishes = makeWishes({ db, desk });
  makeTalkFiles({ db });
  makeStory({ db, talks: makeTalks({ db, desk, wishes }) });
  const w = { db, desk, made, up, asked: [] };
  w.s = makeBoardStorage({
    db,
    desk,
    pieces: { url: 'http://127.0.0.1:1', token: 't' },
    notesFor: (e) => e === FRAN,
    fetchImpl: async (url, o) => {
      w.asked.push([url, o.headers['x-pieces-email']]);
      if (!w.up) throw new Error('down');
      return Response.json({ notes });
    },
  });
  w.board = (email, id, panes) => {
    desk.list(email);
    const have = desk.list(email).find((b) => b.id === id),
      r = desk.put(email, id, {
        name: id,
        position: 1,
        ...(have ? { version: have.version } : {}),
        layout: { camera: { x: 0, y: 0, scale: 1 }, cables: [], ...have?.layout, panes },
      });
    assert.equal(r.status, 200, JSON.stringify(r));
  };
  w.code = (email, name, code) => made.takeIn(email, { name, code }).artifact;
  w.talk = (email, card, words) =>
    db.prepare('INSERT INTO desk_talks (email, card, words, at) VALUES (?, ?, ?, 0)').run(email, card, words);
  w.ask = (email, board, id, place, text) =>
    db
      .prepare(
        'INSERT INTO desk_wishes (id, email, board, place, text, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 0, 0)',
      )
      .run(id, email, board, JSON.stringify(place), text);
  w.tell = (email, thing, what) =>
    db
      .prepare("INSERT INTO desk_story (id, email, thing, what, by, at) VALUES (?, ?, ?, ?, 'you', 0)")
      .run(`${thing}-${what}`, email, thing, what);
  return w;
}

test('a card’s versions, story, chat and the files in it are counted, each by itself', async () => {
  const w = world(),
    art = w.code(FRAN, 'Clock', '<main class="card-root">é</main>');
  w.board(FRAN, 'one', [{ id: 'clock', app: 'made', made: art, ...at(0) }]);
  w.talk(FRAN, 'clock', 'It ticks é');
  w.ask(FRAN, 'one', 'w1', { x: 0, y: 0, card: 'clock' }, 'Tick louder');
  w.ask(FRAN, 'one', 'w2', { x: 0, y: 0 }, 'Not on a card');
  w.db
    .prepare(
      "INSERT INTO desk_talk_files (id, email, wish, name, kind, size, url, at) VALUES ('f', ?, 'w1', 'a.png', 'image', 5000, '/x', 0)",
    )
    .run(FRAN);
  w.tell(FRAN, art, 'Made it tick');
  w.talk(FRIEND, 'clock', 'someone else’s');
  const { cards, bytes, board, closed, missing } = await w.s.of(FRAN, 'one'),
    [c] = cards;
  assert.deepEqual(c.parts.chat, { n: 2, bytes: Buffer.byteLength('It ticks éTick louder') });
  assert.deepEqual(c.parts['chat-files'], { n: 1, bytes: 5000 });
  assert.deepEqual(c.parts.story, { n: 1, bytes: 12 });
  assert.equal(c.parts.code.n, 1);
  assert.equal(
    c.bytes,
    Object.values(c.parts).reduce((n, p) => n + p.bytes, 0),
  );
  assert.equal(bytes, c.bytes + board.bytes + closed.bytes, 'the total is the sum of what’s listed');
  assert.ok(board.parts.board.bytes > 0);
  assert.equal(missing, false);
  const alone = await w.s.card(FRAN, 'one', 'clock');
  assert.deepEqual([alone.bytes, alone.parts], [c.bytes, c.parts]);
});

test('older versions of the code count apart from the newest, and two cards of one artifact count it once', async () => {
  const w = world(),
    art = w.code(FRAN, 'Clock', '<main class="card-root">1</main>');
  const cols = w.db
    .prepare('PRAGMA table_info(desk_made_versions)')
    .all()
    .map((c) => c.name);
  w.db
    .prepare(
      `INSERT INTO desk_made_versions (${cols.join(', ')}) SELECT ${cols.map((c) => (c === 'n' ? 'n + 1' : c)).join(', ')} FROM desk_made_versions`,
    )
    .run();
  w.db.prepare('UPDATE desk_made SET version = version + 1').run();
  w.board(FRAN, 'one', [
    { id: 'a', app: 'made', made: art, ...at(0) },
    { id: 'b', app: 'made', made: art, ...at(1) },
  ]);
  const { cards } = await w.s.of(FRAN, 'one');
  assert.equal(cards[0].parts.code.bytes, cards[0].parts.versions.bytes);
  assert.deepEqual(cards[1].parts, {});
  assert.deepEqual(
    cards.map((c) => c.shared),
    [1, 1],
  );
  const alone = await w.s.card(FRAN, 'one', 'b');
  assert.equal(alone.parts.versions.n, 1, 'by itself the second has it too');
});

test('a closed card still counts, on the board it was closed on', async () => {
  const w = world(),
    art = w.code(FRAN, 'Clock', '<main class="card-root">1</main>');
  w.board(FRAN, 'one', [{ id: 'clock', app: 'made', made: art, ...at(0) }]);
  w.talk(FRAN, 'clock', 'x'.repeat(4000));
  w.board(FRAN, 'one', []);
  const r = await w.s.of(FRAN, 'one');
  assert.deepEqual([r.cards, r.closed.n], [[], 1]);
  assert.ok(r.closed.bytes > 4000);
  assert.equal(r.bytes, r.closed.bytes + r.board.bytes);
});

test('a note counts with its versions and files, and says so when the notes can’t be asked', async () => {
  const w = world({ notes: [{ id: 'note1234', now: 100, old: 50, had: 2, files: { n: 1, bytes: 7000 } }] });
  w.board(FRAN, 'one', [{ id: 'words', app: 'note', piece: 'note1234', ...at(0) }]);
  const { cards } = await w.s.of(FRAN, 'one');
  assert.deepEqual(cards[0].parts, {
    note: { n: 1, bytes: 100 },
    'note-versions': { n: 2, bytes: 50 },
    files: { n: 1, bytes: 7000 },
  });
  assert.deepEqual(w.asked, [['http://127.0.0.1:1/desk/sizes?each', FRAN]]);
  const down = world({ up: false });
  down.board(FRAN, 'one', [{ id: 'words', app: 'note', piece: 'note1234', ...at(0) }]);
  const r = await down.s.of(FRAN, 'one');
  assert.deepEqual([r.missing, r.cards[0].bytes], [true, 0]);
});

test('nobody gets a board or card that isn’t theirs, and a friend’s notes are asked of nobody', async () => {
  const w = world();
  w.board(FRAN, 'mine', [{ id: 'words', app: 'note', piece: 'note1234', ...at(0) }]);
  w.desk.list(FRIEND);
  assert.equal(await w.s.of(FRIEND, 'mine'), null);
  assert.equal(await w.s.card(FRIEND, 'mine', 'words'), null);
  assert.equal(await w.s.card(FRAN, 'mine', 'other'), null);
  assert.deepEqual(new Set(w.asked.map(([, who]) => who)), new Set([FRAN]));
});

test('chats and stories count in what a person may keep too, and every kind has a name', () => {
  const w = world();
  w.talk(FRAN, 'c', 'abc');
  w.ask(FRAN, 'one', 'w1', { x: 0, y: 0 }, 'de');
  w.tell(FRAN, 'c', 'fghi');
  const kinds = kindsIn(w.db, FRAN);
  assert.deepEqual(
    kinds.filter((k) => ['chats', 'stories'].includes(k.id)),
    [
      { id: 'chats', n: 2, bytes: 5 },
      { id: 'stories', n: 1, bytes: 4 },
    ],
  );
  assert.deepEqual(
    kinds.map((k) => k.id).filter((id) => !KINDS[id]),
    [],
  );
});

test('in words: a line for each kind, with the ones every card can have, and the board’s largest first', () => {
  const lines = linesOf({ versions: { n: 12, bytes: 1.2e6 }, saved: { n: 1, bytes: 400 } }, 'made');
  assert.deepEqual(
    lines.map((x) => [x.name, x.n, x.bytes]),
    [
      ['What its code saved', '', '400 bytes'],
      ['Older versions of its code', '12 versions', '1.2 MB'],
      ['Notes in its card version history', '', 'none'],
      ['Its chat', '', 'none'],
      ['Files in its chat', '', 'none'],
    ],
  );
  assert.equal(
    mostOf({ pictures: { n: 2, bytes: 8e6 }, chat: { n: 1, bytes: 1e6 }, code: { n: 1, bytes: 9 } }),
    'Pictures it made 8 MB, its chat 1 MB',
  );
  const cards = Array.from({ length: 8 }, (_, i) => ({ id: `c${i}`, bytes: i * 1000, parts: {} })),
    of = { cards, board: { bytes: 10, parts: {} }, closed: { n: 1, bytes: 5 } },
    rows = rowsOf(of);
  assert.deepEqual(
    rows.map((r) => r.card || r.id),
    ['c7', 'c6', 'c5', 'c4', 'c3', 'rest', 'board', 'closed'],
  );
  assert.equal(
    rows.reduce((n, r) => n + r.bytes, 0),
    28_000 + 15,
  );
});
