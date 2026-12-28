import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { mkdtempSync, rmSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { openStore } from '../src/store.js';
import { openFiles, sniff, cleanName, slug, stretch, roomIn, limitsFrom, PART, Refused } from '../src/files.js';

const FRAN = 'fran@example.com',
  MB = 1024 * 1024,
  HOUR = 3600e3,
  DAY = 24 * HOUR;
const PNG = Buffer.concat([Buffer.from('\x89PNG\r\n\x1a\n', 'latin1'), Buffer.alloc(100, 7)]);
function fresh(t, { limits = {}, room } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'files-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const clock = { at: 1_700_000_000_000 },
    now = () => clock.at,
    store = openStore(':memory:', { now });
  const files = openFiles({
    db: store.db,
    dir,
    now,
    room: room || (() => 1e12),
    limits: { ...limitsFrom(), ...limits },
  });
  const add = async (name, bytes) => {
    const u = files.begin(FRAN, { name, size: bytes.length });
    let r;
    for (let at = 0; at < bytes.length; at += PART) {
      const c = bytes.subarray(at, at + PART);
      r = await files.part(FRAN, u.id, at, c.length, Readable.from([c]));
    }
    return r.file;
  };
  return { dir, clock, store, files, add, on: (d) => readdirSync(join(dir, d)) };
}
const refused = (status) => (e) => e instanceof Refused && e.status === status;

test('a file comes in parts and is kept under what is in it, once', async (t) => {
  const f = fresh(t),
    big = crypto.randomBytes(PART + 1234);
  const u = f.files.begin(FRAN, { name: 'big.bin', size: big.length });
  assert.deepEqual([u.got, u.part], [0, PART]);
  assert.deepEqual(
    await f.files.part(FRAN, u.id, 0, PART, Readable.from([big.subarray(0, 100), big.subarray(100, PART)])),
    { id: u.id, got: PART },
  );
  await assert.rejects(
    f.files.part(FRAN, u.id, 0, PART, Readable.from([])),
    (e) => refused(409)(e) && e.more.got === PART,
    'the same part again says how far it is',
  );
  const { file } = await f.files.part(FRAN, u.id, PART, 1234, Readable.from([big.subarray(PART)]));
  const hash = crypto.createHash('sha256').update(big).digest('hex');
  assert.deepEqual(f.on('files'), [hash]);
  assert.deepEqual(f.on('files-coming'), []);
  assert.ok(readFileSync(join(f.dir, 'files', hash)).equals(big));
  assert.equal(file.kind, 'file');
  assert.deepEqual(
    (await f.files.part(FRAN, u.id, PART, 1234, Readable.from([]))).file,
    file,
    'an answer that got lost can be asked for again',
  );
  const again = await f.add('copy.bin', big);
  assert.notEqual(again.id, file.id);
  assert.equal(f.on('files').length, 1);
  assert.equal(f.files.used(), big.length);
  assert.throws(() => f.files.open('friend@example.com', file.id), refused(404));
  assert.throws(() => f.files.state('friend@example.com', u.id), refused(404));
});

test("a part that breaks off, is too long or too short doesn't count", async (t) => {
  const f = fresh(t),
    u = f.files.begin(FRAN, { name: 'a.png', size: PNG.length }),
    part = (b, n = PNG.length) => f.files.part(FRAN, u.id, 0, n, Readable.from([b]));
  await assert.rejects(part(PNG.subarray(0, 20)), refused(400));
  await assert.rejects(part(Buffer.alloc(PNG.length + 1)), refused(400));
  await assert.rejects(part(PNG, 5), refused(400));
  await assert.rejects(
    f.files.part(
      FRAN,
      u.id,
      0,
      PNG.length,
      new Readable({
        read() {
          this.destroy(new Error('gone'));
        },
      }),
    ),
  );
  assert.equal(f.files.state(FRAN, u.id).got, 0);
  await part(PNG);
  const s = f.files.state(FRAN, u.id);
  assert.equal(s.file.type, 'image/png');
  assert.ok(readFileSync(f.files.open(FRAN, s.file.id).path).equals(PNG), 'what was left of the broken ones is gone');
});

test('two parts at once: the second waits its turn', async (t) => {
  const f = fresh(t),
    u = f.files.begin(FRAN, { name: 'a.png', size: PNG.length }),
    slow = new Readable({ read() {} });
  const one = f.files.part(FRAN, u.id, 0, PNG.length, slow);
  await assert.rejects(f.files.part(FRAN, u.id, 0, PNG.length, Readable.from([PNG])), refused(409));
  assert.throws(() => f.files.cancel(FRAN, u.id), refused(409));
  slow.push(PNG);
  slow.push(null);
  assert.equal((await one).file.size, PNG.length);
});

test('limits: each file, all together with what is on its way, how many at once, and the disk', async (t) => {
  const f = fresh(t, { limits: { each: 10 * MB, all: 15 * MB } }),
    begin = (size) => f.files.begin(FRAN, { name: 'x', size });
  assert.throws(() => begin(0), /empty/);
  assert.throws(() => begin(-1), refused(400));
  assert.throws(() => begin('5'), refused(400));
  assert.throws(
    () => begin(11 * MB),
    (e) => refused(413)(e) && /11 MB.*10 MB/.test(e.message),
  );
  begin(10 * MB);
  assert.throws(() => begin(6 * MB), refused(507), 'one that never finished counts');
  f.clock.at += HOUR + 1;
  begin(6 * MB); // but not once it has stood still for an hour
  const g = fresh(t);
  for (let i = 0; i < 10; i++) g.files.begin(FRAN, { name: 'x', size: 1 });
  assert.throws(() => g.files.begin(FRAN, { name: 'x', size: 1 }), refused(429));
  assert.throws(() => fresh(t, { room: () => 10240 * MB + 5 }).files.begin(FRAN, { name: 'x', size: 6 }), refused(507));
  assert.throws(() => limitsFrom({ FILES_MAX_MB: 'lots' }), /FILES_MAX_MB/);
});

test("a file stays while any version of any note has it, the bin's too, and goes a week after", async (t) => {
  const f = fresh(t),
    a = await f.add('a.png', PNG),
    b = await f.add('never used.txt', Buffer.from('hello')),
    week = () => {
      f.files.sweep();
      f.clock.at += 8 * DAY;
      f.files.sweep();
      f.files.sweep();
    };
  const n = f.store.createNote(FRAN, { text: `# N\n\n![a](${a.url}#1x1)` });
  week();
  assert.throws(() => f.files.open(FRAN, b.id), refused(404));
  assert.equal(f.on('files').length, 1);
  f.store.saveNote(FRAN, n.id, { text: '# N\n\nno picture now' });
  week();
  assert.ok(f.files.open(FRAN, a.id), 'version 1 still shows it');
  f.store.toBin(FRAN, n.id);
  week();
  assert.ok(f.files.open(FRAN, a.id), 'so does the bin');
  f.clock.at += 31 * DAY;
  f.store.purge();
  f.files.sweep();
  assert.ok(f.files.open(FRAN, a.id), 'not at once');
  f.clock.at += 8 * DAY;
  f.files.sweep();
  assert.throws(() => f.files.open(FRAN, a.id), refused(404));
  assert.equal(f.on('files').length, 1, 'the bytes a round later');
  f.files.sweep();
  assert.deepEqual(f.on('files'), []);
});

test('used again before the week is over: it stays; an upload nobody finished goes after a day', async (t) => {
  const f = fresh(t),
    a = await f.add('a.png', PNG);
  f.files.sweep();
  f.clock.at += 6 * DAY;
  f.store.createNote(FRAN, { text: `# N\n\n![a](${a.url})` });
  f.files.sweep();
  f.clock.at += 6 * DAY;
  f.files.sweep();
  assert.ok(f.files.open(FRAN, a.id));
  const u = f.files.begin(FRAN, { name: 'x', size: 5 });
  writeFileSync(join(f.dir, 'files-coming', 'stray'), 'x');
  f.files.sweep();
  assert.deepEqual(f.on('files-coming'), [u.id]);
  f.clock.at += DAY + 1;
  f.files.sweep();
  assert.deepEqual(f.on('files-coming'), []);
});

test('what a file is goes by its bytes, and only well-known pictures, videos and sounds are shown', () => {
  const b = (s) => Buffer.from(s, 'latin1');
  assert.equal(sniff(PNG), 'image/png');
  assert.equal(sniff(b('\xff\xd8\xff\xe0')), 'image/jpeg');
  assert.equal(sniff(b('RIFF0000WEBP')), 'image/webp');
  assert.equal(sniff(b('RIFF0000WAVE')), 'audio/wav');
  assert.equal(sniff(b('\0\0\0\x20ftypisom')), 'video/mp4');
  assert.equal(sniff(b('\0\0\0\x20ftypqt  ')), 'video/quicktime');
  assert.equal(sniff(b('\0\0\0\x20ftypM4A ')), 'audio/mp4');
  for (const no of [
    '<svg xmlns="http://www.w3.org/2000/svg">',
    '<!doctype html><script>',
    '%PDF-1.7',
    '\0\0\0\x20ftypheic',
    '\x1a\x45\xdf\xa3 matroska',
    'GIF',
    '',
  ])
    assert.equal(sniff(b(no)), null, no);
});

test('names: safe in a folder, a header and Markdown, and still readable', () => {
  assert.equal(cleanName('../../etc/pass\r\nwd'), '-..-etc-passwd');
  assert.equal(cleanName('\u202egnp.exe'), 'gnp.exe');
  assert.equal(cleanName(' '), 'file');
  assert.equal([...cleanName(`${'图'.repeat(500)}.jpeg`)].length, 120);
  assert.ok(cleanName(`${'a'.repeat(500)}.jpeg`).endsWith('.jpeg'));
  assert.equal(slug('河图 light (1).png'), '河图-light-1.png');
  assert.match(slug('a[b](c)#d?.x'), /^[^()[\]#?\s]+$/);
});

test("the address says what a shown file is, even if its name doesn't", async (t) => {
  const f = fresh(t);
  assert.match((await f.add('scan', PNG)).url, /\/scan\.png$/);
  assert.match((await f.add('clip.MP4', PNG)).url, /\/clip\.MP4\.png$/);
  assert.match((await f.add('A.PNG', PNG)).url, /\/A\.PNG$/);
  assert.match((await f.add('notes.txt', Buffer.from('hi'))).url, /\/notes\.txt$/);
});
test('a stretch of a file', () => {
  assert.deepEqual(stretch('bytes=0-1', 10), { from: 0, to: 1 });
  assert.deepEqual(stretch('bytes=4-', 10), { from: 4, to: 9 });
  assert.deepEqual(stretch('bytes=-3', 10), { from: 7, to: 9 });
  assert.deepEqual(stretch('bytes=5-99', 10), { from: 5, to: 9 });
  assert.equal(stretch('bytes=10-', 10), false);
  assert.equal(stretch('bytes=5-2', 10), false);
  assert.equal(stretch('bytes=-0', 10), false);
  for (const all of ['bytes=0-1,4-5', 'bytes=-', 'items=0-1', undefined]) assert.equal(stretch(all, 10), null);
});

test('how much room notes and files take', async (t) => {
  const f = fresh(t),
    n = f.store.createNote(FRAN, { text: '# A\n\né', by: 'Fran' }),
    len = (x) => Buffer.byteLength(x),
    rows = () => f.store.db.prepare('SELECT title, content FROM versions WHERE piece_id = ? ORDER BY n').all(n.id);
  f.store.saveNote(FRAN, n.id, { text: '# A\n\nlonger', by: 'Fran' });
  f.store.createNote('other@example.com', { text: '# Theirs', by: 'x' });
  await f.add('one.png', PNG);
  await f.add('same.png', PNG);
  const [first, second] = rows(),
    { now, old, each } = f.store.sizes(FRAN);
  assert.deepEqual(old, { n: 1, bytes: len(first.title) + len(first.content) });
  assert.deepEqual(now, { n: 1, bytes: len(second.title) + 2 * len(second.content) });
  assert.deepEqual(each, [[n.id, now.bytes + old.bytes]]);
  assert.deepEqual(f.files.size(FRAN), { n: 1, bytes: PNG.length });
  assert.deepEqual(f.files.size('nobody@example.com'), { n: 0, bytes: 0 });
  // And note by note, with the files any of its versions names, each content once.
  assert.deepEqual(f.store.sizesEach(FRAN), [{ id: n.id, now: now.bytes, old: old.bytes, had: 1 }]);
  assert.equal(f.files.byNote(FRAN).size, 0);
  const [a, b] = [await f.add('two.png', PNG), await f.add('three.png', PNG)];
  f.store.saveNote(FRAN, n.id, { text: `# A\n\n![x](${a.url}) ![y](${b.url})`, by: 'Fran' });
  f.store.saveNote(FRAN, n.id, { text: '# A\n\ngone', by: 'Fran' });
  assert.deepEqual([...f.files.byNote(FRAN)], [[n.id, { n: 1, bytes: PNG.length }]]);
});

test('no more than its owner may still keep, with what is on its way', async (t) => {
  const f = fresh(t);
  assert.throws(
    () => f.files.begin(FRAN, { name: 'x', size: 3 * MB }, 2 * MB),
    (e) => e instanceof Refused && e.status === 507 && /Settings, Storage/.test(e.message),
  );
  f.files.begin(FRAN, { name: 'x', size: 3 * MB }, 5 * MB);
  assert.throws(
    () => f.files.begin(FRAN, { name: 'y', size: 3 * MB }, 5 * MB),
    /doesn’t fit/,
    'the first isn’t here yet, and counts',
  );
});

test('the room Hetu names is a whole number, or the file is refused', () => {
  assert.equal(roomIn(undefined), Infinity);
  assert.equal(roomIn('1000'), 1000);
  assert.equal(roomIn('0'), 0);
  for (const bad of ['1000.5', '', '-1', '1e9', 'Infinity', '9'.repeat(16)])
    assert.throws(
      () => roomIn(bad),
      (e) => e instanceof Refused && e.status === 400,
      bad,
    );
});

test('the hash of each part is made from the bytes here, once, and only if they are still right', async (t) => {
  const f = fresh(t),
    big = crypto.randomBytes(2 * PART + 5),
    sha = (b) => crypto.createHash('sha256').update(b).digest('hex'),
    file = await f.add('film.mp4', big),
    at = join(f.dir, 'files', sha(big));
  const p = await f.files.parts(FRAN, file.id);
  assert.deepEqual(p.parts, [
    sha(big.subarray(0, PART)),
    sha(big.subarray(PART, 2 * PART)),
    sha(big.subarray(2 * PART)),
  ]);
  assert.deepEqual([p.hash, p.size, p.part], [sha(big), big.length, PART]);
  const whole = await f.add('one.bin', big.subarray(0, PART));
  assert.equal((await f.files.parts(FRAN, whole.id)).parts.length, 1, 'no empty part at the end');
  await assert.rejects(f.files.parts('friend@example.com', file.id), refused(404));
  rmSync(at);
  assert.deepEqual((await f.files.parts(FRAN, file.id)).parts, p.parts, 'they stay when the bytes are gone');
  const other = await f.add('other.bin', PNG),
    there = join(f.dir, 'files', sha(PNG));
  writeFileSync(there, Buffer.alloc(PNG.length));
  await assert.rejects(f.files.parts(FRAN, other.id), refused(409));
  rmSync(there);
  await assert.rejects(f.files.parts(FRAN, other.id), (e) => refused(404)(e) && e.more.missing === true);
  assert.deepEqual(
    f.files
      .large(FRAN, PART)
      .map((x) => x.size)
      .sort(),
    [PART, big.length].sort(),
  );
  assert.deepEqual(f.files.large('friend@example.com', 1), []);
  await f.add('again.mp4', big);
  assert.equal(f.files.large(FRAN, PART + 1).length, 1, 'the same content counts once');
});
