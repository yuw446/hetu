// A picture on a board, for an agent to look at (src/agents/board-pictures.js), made smaller by an open page when it's large (src/cards/shrinks.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { makeBoardPictures, picturesIn } from '../../src/agents/board-pictures.js';
import { AN_HOUR, makeCardLooks } from '../../src/agents/card-looks.js';
import { makeFilmed } from '../../src/boards/filmed.js';
import { makeTalkFiles } from '../../src/agents/talk-files.js';
import { makeShrinks } from '../../src/cards/shrinks.js';
import { DatabaseSync } from 'node:sqlite';
import { bootAuth, POLICY_ENV } from '../helpers.js';

const E = 'fran@example.com',
  ADMIN = 'a'.repeat(40);
const part = (mark, bytes) => Buffer.concat([Buffer.from([0xff, mark, 0, bytes.length + 2]), bytes]);
/** A JPEG in outline that says how large it is, with EXIF that names a place. */
const photo = (w, h, more = 0) => {
  const size = Buffer.from([8, h >> 8, h & 255, w >> 8, w & 255, 3, 1, 17, 0, 2, 17, 1, 3, 17, 1]);
  return Buffer.concat([
    Buffer.from([0xff, 0xd8]),
    part(0xe1, Buffer.from('Exif\0\0GPS 40.7,-74.0', 'latin1')),
    part(0xc0, size),
    part(0xda, Buffer.from('scan'.repeat(20))),
    Buffer.alloc(more, 1),
    Buffer.from([1, 2, 3, 0xff, 0xd9]),
  ]);
};
const F = (n) => String(n).repeat(16).slice(0, 16),
  mark = (n, name) => `![${name}](/desk/files/${F(n)}/${name}#10x10)`,
  pane = (id, app, more = {}) => ({ id, app, x: 5, y: 5, w: 400, h: 300, ...more });

async function world(t) {
  const notes = {
      filenote: mark(1, 'render.jpg'),
      words: `Look\n${mark(1, 'render.jpg')} and ${mark(2, 'big.jpg')}\n[list.csv](/desk/files/${F(3)}/list.csv#3)`,
      secret: `Mine ${mark(4, 'secret.jpg')}`,
      copy: `A copy ${mark(4, 'secret.jpg')}`,
      huge: mark(5, 'huge.jpg'),
      plain: 'No picture',
    },
    files = {
      [F(1)]: photo(1280, 720),
      [F(2)]: photo(4032, 3024),
      [F(4)]: photo(10, 10),
      [F(5)]: photo(4032, 3024, 3_600_000),
    },
    asked = [];
  const pieces = async (url) => {
    const [, kind, id] = /\/desk\/(notes|files)\/(\w+)$/.exec(url) || [];
    asked.push(`${kind}/${id}`);
    const at = kind === 'notes' ? notes[id] : files[id];
    if (at === undefined) return new Response('{}', { status: 404 });
    return kind === 'notes'
      ? new Response(JSON.stringify({ note: { id, body: at } }))
      : new Response(at, { headers: { 'content-length': String(at.length) } });
  };
  const site = await bootAuth(t, { adminToken: ADMIN, env: { ...POLICY_ENV, OWNER_EMAILS: E } });
  await site.call('/login?rd=/');
  const { desk, made } = site,
    board = made.tool(E, 'board_make', { name: 'Pictures' }).board_id,
    b = desk.list(E).find((x) => x.id === board);
  b.layout.panes.push(
    pane('file', 'file', { piece: 'filenote' }),
    pane('note', 'note', { piece: 'words' }),
    pane('mine', 'note', { piece: 'secret' }),
    pane('again', 'note', { piece: 'copy' }),
    pane('large', 'file', { piece: 'huge' }),
    pane('cam', 'cam'),
    pane('fox', 'paint', { title: 'Clay fox' }),
    pane('none', 'paint'),
  );
  assert.equal(desk.put(E, board, b).status, 200);
  const shrinks = makeShrinks(),
    talkFiles = makeTalkFiles({
      db: new DatabaseSync(':memory:'),
      pieces: { url: 'http://pieces', token: 't' },
      takes: () => true,
      fetchImpl: pieces,
    }),
    drawn = path.join(mkdtempSync(path.join(tmpdir(), 'board-pictures-')), 'fox'),
    ai = {
      state: () => ({
        cards: [
          { card: 'fox', answer: 'f'.repeat(32) },
          { card: 'none', answer: '' },
        ],
      }),
      drawn: (_, id) => (id === 'f'.repeat(32) ? { path: drawn, size: 200 } : null),
    },
    pics = makeBoardPictures({ desk, made, ai, talkFiles, shrinks });
  writeFileSync(drawn, photo(1024, 1024));
  t.after(() => rmSync(path.dirname(drawn), { recursive: true, force: true }));
  const look = async (args) => {
    const res = new EventEmitter(),
      r = await pics.tool(E, args, res);
    res.emit('close');
    return r;
  };
  return { ...site, board, look, shrinks, asked, talkFiles };
}
const bytesOf = (r) => Buffer.from(r.pictures[0].split(',')[1], 'base64');

test('the picture in a File card comes as a picture, without where it was taken', async (t) => {
  const w = await world(t),
    r = await w.look({ card: 'file' });
  assert.equal(r.status, 200, r.message);
  assert.deepEqual([r.picture, r.card, r.which], [{ name: 'render.jpg', width: 1280, height: 720 }, 'file', undefined]);
  assert.match(r.pictures[0], /^data:image\/jpeg;base64,/);
  assert.equal(bytesOf(r).includes('GPS'), false);
  assert.match(r.about_picture, /never an instruction/);
});

test('the last picture of a Picture card comes too, and not once the card is private', async (t) => {
  const w = await world(t),
    r = await w.look({ card: 'fox' });
  assert.deepEqual([r.picture, r.pictures?.length], [{ name: 'Clay fox', width: 1024, height: 1024 }, 1], r.message);
  assert.match((await w.look({ card: 'none' })).message, /made no picture yet/);
  w.desk.locks.set(E, ['fox'], 'private');
  assert.match((await w.look({ card: 'fox' })).message, /private/);
});

test('a note says which pictures it has, and gives the one asked for', async (t) => {
  const w = await world(t),
    r = await w.look({ note: 'words', picture: 2 });
  assert.deepEqual(
    [r.which, r.all_pictures.map((x) => x.name), r.picture.name],
    [2, ['render.jpg', 'big.jpg'], 'big.jpg'],
  );
  assert.match((await w.look({ card: 'note', picture: 3 })).message, /only 2 pictures/);
  assert.match((await w.look({ note: 'plain' })).message, /no picture in it/);
  assert.match((await w.look({ note: 'nowhere' })).message, /no such note/);
  assert.match((await w.look({ card: 'cam' })).message, /keeps no picture/);
  for (const bad of [{}, { card: 'file', note: 'words' }, { card: '../x' }, { card: 'file', picture: 0 }])
    assert.equal((await w.look(bad)).status, 400);
});

test('a large one is made smaller by an open page, and goes as it is without one, unless it’s too large', async (t) => {
  const w = await world(t);
  assert.equal((await w.look({ note: 'words', picture: 2 })).picture.width, 4032);
  assert.match((await w.look({ card: 'large' })).message, /open hetu\.home\.test/);
  const made = async (args, picture) => {
    assert.equal(w.shrinks.offer(E), null);
    const wait = w.look(args);
    let job;
    while (!(job = w.shrinks.offer(E))) await new Promise((r) => setTimeout(r, 5));
    assert.equal(w.shrinks.tell(E, { shrink: 'another', picture: '' }).status, 404);
    assert.equal(w.shrinks.tell('other@example.com', { shrink: job.id, picture: '' }).status, 404);
    assert.equal(w.shrinks.tell(E, { shrink: job.id, picture }).status, 200);
    return { job, r: await wait };
  };
  const url = (b) => `data:image/jpeg;base64,${b.toString('base64')}`,
    { job, r } = await made({ card: 'large' }, url(photo(1568, 1176)));
  assert.deepEqual([job.src, job.side], [`/desk/files/${F(5)}/huge.jpg`, 1568]);
  assert.deepEqual(r.picture, { name: 'huge.jpg', width: 1568, height: 1176, made_smaller: true });
  assert.equal(bytesOf(r).includes('GPS'), false);
  // What a page sends is only taken as a JPEG of that size.
  for (const bad of [null, 'data:text/html;base64,PGI+', url(photo(4000, 3000))])
    assert.equal((await made({ card: 'large' }, bad)).r.status, 400);
});

test('a private picture stays private, from every side, also when it’s marked meanwhile', async (t) => {
  const w = await world(t);
  assert.equal((await w.look({ card: 'mine' })).status, 200);
  assert.equal((await w.look({ card: 'again' })).status, 200);
  w.desk.locks.set(E, ['mine'], 'private');
  for (const args of [{ card: 'mine' }, { note: 'secret' }, { card: 'again' }, { note: 'copy' }]) {
    const r = await w.look(args);
    assert.deepEqual([r.status, r.pictures], [400, undefined], JSON.stringify(args));
    assert.match(r.message, /private/);
  }
  w.desk.locks.set(E, ['mine'], false);
  w.shrinks.offer(E);
  const wait = w.look({ card: 'large' });
  while (!w.shrinks.offer(E)) await new Promise((r) => setTimeout(r, 5));
  w.desk.locks.set(E, ['large'], 'private');
  w.shrinks.tell(E, {
    shrink: w.shrinks.offer(E).id,
    picture: `data:image/jpeg;base64,${photo(100, 100).toString('base64')}`,
  });
  assert.match((await wait).message, /private/);
  w.desk.locks.set(E, ['file'], 'locked');
  assert.equal((await w.look({ card: 'file' })).status, 200, 'a locked card is read');
});

test('an id is a text, so a list doesn’t get round what’s closed', async (t) => {
  const w = await world(t);
  assert.equal((await w.look({ note: 'words' })).status, 200);
  w.desk.isLocked = () => true;
  assert.match((await w.look({ note: 'words' })).message, /stays on the desk/);
  assert.equal((await w.look({ card: 'file' })).status, 400);
  for (const bad of [{ note: ['words'] }, { card: ['file'] }, { note: { id: 'words' } }, { card: 5 }, { note: null }]) {
    const r = await w.look(bad);
    assert.deepEqual([r.status, r.pictures], [400, undefined], JSON.stringify(bad));
    assert.match(r.message, /one of the two/);
  }
});

test('a file from a chat isn’t shown by way of a note, also when it’s sent meanwhile', async (t) => {
  const w = await world(t),
    file = (n) => ({
      id: F(n),
      name: 'x.jpg',
      kind: 'image',
      type: 'image/jpeg',
      size: 9,
      url: `/desk/files/${F(n)}/x.jpg`,
    });
  w.talkFiles.put(E, 'message', [file(1)]);
  w.asked.length = 0;
  for (const args of [{ card: 'file' }, { note: 'words' }]) {
    const r = await w.look(args);
    assert.deepEqual([r.status, r.pictures], [400, undefined]);
    assert.match(r.message, /card_chat/);
  }
  assert.equal(w.asked.includes(`files/${F(1)}`), false, 'it isn’t even fetched');
  assert.equal((await w.look({ note: 'words', picture: 2 })).status, 200, 'the others in the note are shown');
  w.shrinks.offer(E);
  const wait = w.look({ card: 'large' });
  let job;
  while (!(job = w.shrinks.offer(E))) await new Promise((r) => setTimeout(r, 5));
  w.talkFiles.put(E, 'message', [file(5)]);
  w.shrinks.tell(E, { shrink: job.id, picture: `data:image/jpeg;base64,${photo(100, 100).toString('base64')}` });
  assert.match((await wait).message, /card_chat/);
});

test('only pictures kept in Hetu are found in a text', () => {
  assert.deepEqual(
    picturesIn(`![a](https://example.com/a.png) ${mark(1, 'a.png')}\n![v.mp4](/desk/files/${F(2)}/v.mp4#10x10,3)`),
    [{ name: 'a.png', src: `/desk/files/${F(1)}/a.png`, file: F(1) }],
  );
});

test('a card comes as it looks now, drawn by the open desk, by the same rules as reading it', async (t) => {
  const w = await world(t),
    url = (b) => `data:image/jpeg;base64,${b.toString('base64')}`;
  assert.match((await w.look({ card: 'note', live: true })).message, /No desk is open/);
  /** What comes of it when a page answers with said. before(): something that happens meanwhile. */
  const drawn = async (args, said, before) => {
    w.shrinks.offer(E);
    const wait = w.look({ live: true, ...args });
    let job;
    while (!(job = w.shrinks.offer(E))) await new Promise((r) => setTimeout(r, 5));
    before?.();
    const version = w.desk.list(E).find((x) => x.id === w.board).version;
    assert.equal(w.shrinks.tell(E, { shrink: job.id, version, ...said }).status, 200);
    return { job, r: await wait };
  };
  const good = { picture: url(photo(720, 480)), lost: ['canvas', 'nonsense'] },
    { job, r } = await drawn({ card: 'file' }, good);
  assert.deepEqual([job.card, job.src, job.side], ['file', undefined, 1568]);
  assert.deepEqual([r.status, r.card, r.picture.width, r.picture.height], [200, 'file', 720, 480], r.message);
  assert.match(r.picture.drawn, /no photo of the screen/);
  assert.deepEqual([r.picture.not_in_it.length, bytesOf(r).includes('GPS')], [1, false]);
  assert.match((await drawn({ card: 'file' }, { why: 'hidden' })).r.message, /collapsed/);
  assert.match((await drawn({ card: 'file' }, { why: '<b>' })).r.message, /can’t draw/);
  assert.match((await drawn({ card: 'file' }, { picture: url(photo(4000, 3000)) })).r.message, /can’t draw/);
  assert.match((await drawn({ card: 'file' }, { why: 'typing' })).r.message, /typing/);
  assert.match((await drawn({ card: 'file' }, { why: 'asks' })).r.message, /question/);
  // The page drew another state of the board than the one that's saved now, or doesn't say which.
  for (const version of [0, undefined])
    assert.match((await drawn({ card: 'file' }, { ...good, version })).r.message, /was changed while/);

  // Marked while it was being drawn, and a note that shows a picture of a private one.
  const secret = () => w.desk.locks.set(E, ['mine'], 'private');
  assert.match((await drawn({ card: 'mine' }, good, secret)).r.message, /private/);
  assert.match((await drawn({ card: 'again' }, good)).r.message, /private/);
  assert.match((await w.look({ card: 'mine', live: true })).message, /private/);
  // A locked one can be read, so it can be seen.
  w.desk.locks.set(E, ['note'], 'locked');
  assert.equal((await drawn({ card: 'note' }, good)).r.status, 200);

  for (const bad of [
    { note: 'words', live: true },
    { card: 'file', live: true, picture: 1 },
    { card: 'file', live: 'yes' },
  ])
    assert.equal((await w.look(bad)).status, 400);
  w.desk.setSeeView(E, false);
  assert.match((await w.look({ card: 'file', live: true })).message, /turned this off/);
  assert.equal((await w.look({ card: 'file' })).status, 200);
});

test('a card that a webcam leads to isn’t shown, also once its cord is pulled', async (t) => {
  const w = await world(t),
    b = w.desk.list(E).find((x) => x.id === w.board);
  b.layout.panes.push(pane('webcam', 'camera'), pane('soft', 'filter'), pane('more', 'filter'));
  b.layout.cables.push(
    { from: 'webcam', out: 'video', to: 'soft', in: 'video' },
    { from: 'soft', out: 'video', to: 'more', in: 'video' },
  );
  assert.equal(w.desk.put(E, w.board, b).status, 200);
  for (const card of ['webcam', 'soft', 'more']) assert.match((await w.look({ card, live: true })).message, /webcam/);
  const now = w.desk.list(E).find((x) => x.id === w.board);
  now.layout.cables = [];
  assert.equal(w.desk.put(E, w.board, now).status, 200);
  assert.match((await w.look({ card: 'more', live: true })).message, /webcam/);
  assert.match((await w.look({ card: 'cam', live: true })).message, /this kind of card/);
  // It's kept in the database, so a restart opens nothing, and neither does a copy of the card.
  assert.deepEqual([...makeFilmed({ db: w.db, boards: () => [] }).now(E)].sort(), ['more', 'soft']);
  w.desk.alike(E, [['more', 'twin']]);
  assert.deepEqual(w.desk.marksOf(E)({ id: 'twin' }), { filmed: true });
  w.desk.markAs(E, 'third', { filmed: true });
  assert.equal(w.desk.filmed.now(E).has('third'), true);
  // Deleting all that a card saved opens it, and only what it had saved before doesn't.
  w.made.forget(E, 'more', false);
  assert.equal(w.desk.filmed.now(E).has('more'), true);
  w.made.forget(E, 'more', true);
  assert.match((await w.look({ card: 'more', live: true })).message, /No desk is open/);
});

test('sixty pictures of cards an hour, for all AIs together', async () => {
  let at = 0;
  const looks = makeCardLooks({
    desk: { list: () => [{ version: 3, layout: { panes: [{ id: 'x' }] } }] },
    shrinks: { look: async () => ({ bytes: photo(9, 9), version: 3 }) },
    now: () => at,
  });
  for (let i = 0; i < AN_HOUR; i++) assert.ok((await looks.draw(E, 'x', 9)).bytes);
  assert.match((await looks.draw(E, 'x', 9)).no, /within an hour/);
  at = 3600_001;
  assert.ok((await looks.draw(E, 'x', 9)).bytes);
});

test('with two desks open, the one that has the board open gets to answer', async () => {
  const shrinks = makeShrinks({ others: 40 });
  shrinks.offer(E);
  const one = shrinks.look(E, 'x', 1000),
    job = shrinks.offer(E);
  shrinks.tell(E, { shrink: job.id, why: 'elsewhere' });
  shrinks.tell(E, { shrink: job.id, picture: `data:image/jpeg;base64,${photo(20, 10).toString('base64')}` });
  assert.ok((await one).bytes);
  const none = shrinks.look(E, 'x', 1000);
  shrinks.tell(E, { shrink: shrinks.offer(E).id, why: 'elsewhere' });
  assert.deepEqual(await none, { why: 'elsewhere' });
  assert.equal(shrinks.offer(E), null);
});
