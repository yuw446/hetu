// What cards came to, for friends to look at (src/friends/results.js, src/cards/bare-media.js): only that, over HTTP as a friend's page gets it.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { bareMedia } from '../../src/cards/bare-media.js';
import { makeResults } from '../../src/friends/results.js';
import { E, boot, until } from './boot.js';
import { boot as bootStay } from './stays-boot.js';

const DIR = path.join(import.meta.dirname, 'files'),
  CLIP = path.join(DIR, 'clip.mp4'),
  SECRET = 'Bluebeard',
  at = { x: 0, w: 360, h: 288 };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
/** A picture of one point, with a text in its file. */
const png = (() => {
  const part = (name, body) => {
    const all = Buffer.concat([Buffer.from(name, 'latin1'), body]),
      size = Buffer.alloc(4),
      sum = Buffer.alloc(4);
    size.writeUInt32BE(body.length);
    sum.writeUInt32BE(zlib.crc32(all));
    return Buffer.concat([size, all, sum]);
  };
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    part('IHDR', Buffer.from([0, 0, 0, 1, 0, 0, 0, 1, 8, 0, 0, 0, 0])),
    part('tEXt', Buffer.from(`prompt\0${SECRET}-prompt`)),
    part('IDAT', zlib.deflateSync(Buffer.from([0, 128]))),
    part('IEND', Buffer.alloc(0)),
  ]);
})();
const PNG = path.join(fs.mkdtempSync(path.join(process.env.TMPDIR || '/tmp', 'friends-')), 'a.png');
fs.writeFileSync(PNG, png);

/** What stands in for the cards' own parts of Hetu. */
function sources() {
  const is = {
    answers: { answer001: 'The bell **rings**.', picture01: '1'.repeat(16) },
    api: { hands: { text: `{"from":"api.example.org","degrees":21}`, p1: '21' }, status: 200, at: 1 },
    file: { name: 'secret-name.csv', bytes: 'day,rain\nMon,3' },
  };
  const results = makeResults({
    dir: fs.mkdtempSync(path.join(process.env.TMPDIR || '/tmp', 'friends-')),
    ai: () => ({
      answerOf: (e, card) => is.answers[card] || '',
      drawn: (e, id) => (id === '1'.repeat(16) ? { path: PNG, size: png.length, kind: 'image/png' } : null),
    }),
    shots: () => ({
      shownOn: () => 'c'.repeat(16),
      file: () => ({ path: CLIP, size: fs.statSync(CLIP).size, kind: 'video/mp4' }),
    }),
    calls: () => ({ last: () => is.api }),
    readNote: async () => ({ version: 1, body: `[${is.file.name}](/desk/files/${'f'.repeat(16)}/${is.file.name})` }),
    readFile: async () => Buffer.from(is.file.bytes),
    within: (e, text) => text.replaceAll('fran@example.com', '…'),
  });
  return { is, results };
}
const PANES = [
    { id: 'answer001', app: 'ai', prompt: `${SECRET}-ask`, model: `${SECRET}-model`, title: `${SECRET}-title` },
    { id: 'picture01', app: 'paint', prompt: `${SECRET}-ask` },
    { id: 'filmed001', app: 'shot' },
    {
      ...{ id: 'weather01', app: 'api', does: 'GET', at: `https://api.example.org/v1/${SECRET}-address` },
      picks: [{ port: 'p1', name: `${SECRET}-part`, path: ['degrees'] }],
    },
    { id: 'rainfile1', app: 'file', piece: 'b2'.repeat(8), file: 'table', title: 'secret-name.csv' },
  ],
  IDS = PANES.map((p) => p.id);
async function begun(t, more = {}) {
  const from = sources(),
    w = await boot(t, { results: from.results });
  w.change((l) => l.panes.push(...PANES.map((p, i) => ({ ...p, ...at, y: 2000 + i * 300 }))));
  if (more.change) w.change(more.change);
  await w.begin({ cards: [...w.what().cards, ...IDS], together: true, ...more.what });
  const mira = await w.enter(),
    room = JSON.parse((await mira.get('room')).text),
    id = (app) => room.board.panes.find((p) => p.app === app)?.id;
  return { ...from, w, mira, room, id };
}

test('friends get what each card came to, and none of what was asked, where, with what, or what a file is called', async (t) => {
  const { w, mira, room, id } = await begun(t);
  await mira.live();
  for (const p of room.board.panes) await mira.get(`card/${p.id}`);
  assert.equal(room.shown[id('ai')].text, 'The bell **rings**.');
  assert.equal(room.shown[id('api')].text, '{"from":"(its address)","degrees":21}');
  assert.deepEqual(room.shown[id('file')], { text: 'day,rain\nMon,3', as: 'csv' });
  assert.deepEqual(Object.keys(room.shown[id('paint')]), ['picture']);
  assert.deepEqual(Object.keys(room.shown[id('shot')]), ['video']);
  w.change((l) => (l.panes.find((p) => p.id === 'answer001').prompt += ' more'));
  await mira.get('room');
  await wait(60);
  for (const x of [SECRET, 'secret-name', 'api.example.org', ...IDS, 'f'.repeat(16)])
    assert.ok(!mira.raw.includes(x), `${x} got out`);
});

test('a picture and a clip come as files with nothing else in them, whole or a part, and are only that', async (t) => {
  const { w, mira, id } = await begun(t),
    get = (card, headers = {}) =>
      fetch(`${w.base}/friends/card/${card}`, { headers: { cookie: mira.cookie, ...headers } });
  const drawn = await get(id('paint')),
    film = await get(id('shot')),
    some = await get(id('shot'), { range: 'bytes=4-7' });
  assert.equal(drawn.headers.get('content-type'), 'image/png');
  assert.match(drawn.headers.get('content-security-policy'), /default-src 'none'; sandbox/);
  assert.equal(film.headers.get('content-type'), 'video/mp4');
  assert.equal(some.status, 206);
  assert.equal(await some.text(), 'ftyp');
  for (const r of [drawn, film]) assert.ok(!Buffer.from(await r.arrayBuffer()).includes(SECRET));
  assert.equal((await get(id('ai'))).status, 404);
  assert.equal((await fetch(`${w.base}/friends/card/${id('paint')}`)).status, 401);
});

test('a new answer goes out by itself, and one that failed or was private doesn’t', async (t) => {
  const { is, w, mira, id } = await begun(t);
  await mira.live();
  is.answers.answer001 = 'Snow, says fran@example.com';
  w.friends.tick();
  await until('the new answer', () => mira.raw.includes('Snow, says …'));
  is.api = { hands: { text: 'token Bluebeard-refused' }, status: 401, at: 2 };
  w.friends.tick();
  await until('nothing there', () => mira.raw.includes(`{"shown":{"${id('api')}":null}}`));
  is.answers.answer001 = `${SECRET}-late`;
  w.desk.locks.set(E, ['answer001'], 'private');
  w.friends.tick();
  await wait(60);
  assert.ok(!mira.raw.includes(SECRET));
  assert.equal(JSON.parse((await mira.get('room')).text).shown[id('ai')], undefined);
});

test('an answer that a hidden card leads to is held back until its owner includes it, and again with another one', async (t) => {
  const diary = (l) => l.cables.push({ from: 'p-0123456789abcdef', out: 'text', to: 'answer001', in: 'text' }),
    { w, room, id } = await begun(t, { change: diary });
  assert.equal(room.shown[id('ai')], null);
  const seen = await w.friends.offer(E, w.what({ cards: IDS, together: true })),
    row = seen.cards.find((c) => c.id === 'answer001');
  assert.deepEqual([row.result, row.keeps, row.after.length], [true, false, 1]);
  await w.begin({ cards: IDS, together: true, saved: { answer001: true } });
  const again = async () => {
    const g = await w.enter(0).catch(() => null);
    return g && JSON.parse((await g.get('room')).text);
  };
  assert.equal(w.friends.state(E).held.length, 0);
  w.change((l) => {
    l.panes.push({ id: 'another001', app: 'ai', ...at, y: 9000 });
    l.cables.push({ from: 'another001', out: 'text', to: 'answer001', in: 'text' });
  });
  assert.deepEqual(w.friends.state(E).held, ['answer001']);
  const now = await again();
  if (now) assert.ok(Object.values(now.shown).includes(null));
});

test('what can’t be cleaned isn’t shown, and its owner reads why', async (t) => {
  const { is, w } = await begun(t);
  is.file = { name: 'a.heic', bytes: 'no picture that can be read' };
  const seen = await w.friends.offer(E, w.what({ cards: IDS, together: true }));
  assert.equal(seen.cards.find((c) => c.id === 'rainfile1').why, 'This kind of file can’t be shown live yet.');
  assert.ok(seen.stamp && !seen.chosen.cards.includes('rainfile1'));
  w.change((l) => l.panes.push({ id: 'filmhere1', app: 'media', ...at, y: 9500 }));
  const r = await w.friends.offer(E, w.what({ cards: IDS }));
  assert.match(r.cards.find((c) => c.id === 'filmhere1').why, /only in your browser/);
});

test('on a board that stays shared an answer waits for Update, and after a restart nothing newer comes back', async (t) => {
  const from = sources(),
    w = await bootStay(t, { results: from.results });
  w.change((l) => l.panes.push({ id: 'answer001', app: 'ai', prompt: SECRET, ...at, y: 3000 }));
  const { cards } = w.what;
  assert.equal((await w.start({ cards: [...cards, 'answer001'] })).status, 200);
  from.is.answers.answer001 = 'Newer';
  w.friends.tick();
  await wait(60);
  const mira = await w.enter('mira@example.com'),
    texts = async (g) => Object.values(JSON.parse((await g.get('room')).text).shown).map((x) => x?.text);
  assert.deepEqual(await texts(mira), ['The bell **rings**.']);
  await w.restart();
  assert.deepEqual(w.friends.stays.list(E)[0].left, ['answer001']);
});

test('of a video or sound only the picture and sound stay, byte for byte', () => {
  const was = fs.readFileSync(CLIP),
    { bytes, type } = bareMedia(Buffer.from(was));
  assert.equal(type, 'video/mp4');
  assert.equal(bytes.length, was.length);
  for (const x of [`${SECRET}-title`, `${SECRET}-track`, 'Lavf', 'udta', 'Handler']) assert.ok(!bytes.includes(x), x);
  assert.ok(was.includes(`${SECRET}-track`) && was.includes(`${SECRET}-title`) && was.includes('udta'));
  const sound = bareMedia(fs.readFileSync(path.join(DIR, 'tone.mp3')));
  assert.equal(sound.type, 'audio/mpeg');
  assert.ok(!sound.bytes.includes(SECRET));
  for (const bad of [
    Buffer.alloc(0),
    Buffer.from('<svg>'.repeat(50)),
    Buffer.from('%PDF-1.7'.repeat(50)),
    was.subarray(0, 900),
  ])
    assert.equal(bareMedia(Buffer.from(bad)), null);
});

test('a WAV keeps only its sound, also with a part of odd length before it', () => {
  const part = (name, body) => {
      const head = Buffer.alloc(8);
      head.write(name);
      head.writeUInt32LE(body.length, 4);
      return Buffer.concat([head, body, Buffer.alloc(body.length % 2)]);
    },
    fmt = part('fmt ', Buffer.alloc(16, 1)),
    data = part('data', Buffer.alloc(201, 7)),
    all = Buffer.concat([Buffer.from('RIFF\0\0\0\0WAVE'), part('LIST', Buffer.from(`${SECRET}!!`)), fmt, data]),
    { bytes, type } = bareMedia(all);
  assert.equal(type, 'audio/wav');
  assert.deepEqual(bytes.subarray(12), Buffer.concat([fmt, data]));
  assert.equal(bytes.readUInt32LE(4), bytes.length - 8);
});
