// The files friends look at stay on disk (src/friends/files.js): several boards with large ones, a restart, and what goes when nobody shows it.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import v8 from 'node:v8';
import vm from 'node:vm';
import { makeFiles } from '../../src/friends/files.js';
import { makeResults } from '../../src/friends/results.js';
import { E, MIRA, boot } from './stays-boot.js';

const MB = 1 << 20,
  folder = () => fs.mkdtempSync(path.join(process.env.TMPDIR || '/tmp', 'friends-'));
v8.setFlagsFromString('--expose-gc');
const gc = vm.runInNewContext('gc');
/** What files hold in memory, beside what the program itself needs. */
const held = async () => {
  for (let i = 0; i < 3; i++) {
    gc();
    await new Promise((r) => setTimeout(r, 20));
  }
  return process.memoryUsage().arrayBuffers / MB;
};
/** A sound of 30 MB, another for each number. */
function sound(n) {
  const b = Buffer.alloc(30 * MB, n + 1);
  b.write('RIFF', 0);
  b.writeUInt32LE(b.length - 8, 4);
  b.write('WAVEfmt ', 8);
  b.writeUInt32LE(16, 16);
  b.write('data', 36);
  b.writeUInt32LE(b.length - 44, 40);
  return b;
}

test('six boards with a sound of 30 MB each hold none of them in memory, read one at a time, and none after a restart', async (t) => {
  const dir = folder(),
    was = { reads: 0, at: 0, most: 0 };
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const now = () =>
    makeResults({
      dir,
      readNote: async (e, id) => ({ version: 1, body: `[a.wav](/desk/files/${id}/a.wav)` }),
      readFile: async (e, id) => {
        was.reads++;
        was.most = Math.max(was.most, ++was.at);
        await new Promise((r) => setTimeout(r, 5));
        was.at--;
        return sound(Number(id));
      },
    });
  let results = now();
  const w = await boot(t, { results: new Proxy({}, { get: (_, k) => results[k] }) }),
    piece = (n) => String(n).padStart(16, '0'),
    boards = [1, 2, 3, 4, 5, 6].map((n) => {
      const got = w.desk.make(E, `Sounds ${n}`, { panes: [], deck: [], cables: [] });
      assert.ok(got.id || got.board?.id, got.error);
      const id = got.id || got.board.id,
        b = w.desk.list(E).find((x) => x.id === id),
        pane = { id: `sounding0${n}`, app: 'file', piece: piece(n), file: 'audio', x: 0, y: 0, w: 360, h: 288 },
        put = w.desk.put(E, id, { ...b, layout: { ...b.layout, panes: [pane], deck: [pane.id] } });
      assert.equal(put.status, 200, put.error);
      return { id, card: pane.id };
    }),
    before = await held();
  await Promise.all(
    boards.map(async (b) => {
      const r = await w.start({ board: b.id, cards: [b.card], writes: [], title: 'Sounds', people: [MIRA] });
      assert.equal(r.status, 200, r.error);
    }),
  );
  assert.deepEqual([was.reads, was.most], [6, 1]);
  assert.ok((await held()) - before < 10, 'files are kept in memory');

  results = now();
  await w.restart();
  assert.equal(w.friends.stays.list(E).length, 6);
  assert.equal(was.reads, 6, 'a file was read again');
  assert.ok((await held()) - before < 10, 'files are kept in memory after a restart');
  assert.equal(new Set(w.friends.files()).size, 6);

  // And it's still that file which a friend gets.
  const share = w.friends.stays.list(E).at(-1),
    { link } = w.friends.stays.enter(MIRA, share.id, () => true),
    post = await fetch(`${w.base}/friends/knock`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: w.base },
      body: JSON.stringify({ token: link.split('#')[1] }),
    }),
    headers = { cookie: post.headers.getSetCookie()[0].split(';')[0] },
    room = await (await fetch(`${w.base}/friends/room`, { headers })).json(),
    got = await fetch(`${w.base}/friends/card/${room.board.panes[0].id}`, { headers });
  assert.equal(got.headers.get('content-type'), 'audio/wav');
  assert.equal((await got.arrayBuffer()).byteLength, 30 * MB);
});

test('a file that nobody shows goes within an hour, one that is shown stays, and what can’t be cleaned is read once', async (t) => {
  const dir = folder(),
    clock = { at: 1e12 },
    files = makeFiles({ dir, now: () => clock.at }),
    clean = (bytes) => ({ bytes, type: 'image/png' }),
    a = await files.of('a', async () => Buffer.from('a'), clean),
    b = await files.of('b', async () => Buffer.from('b'), clean);
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  let reads = 0;
  for (let i = 0; i < 3; i++)
    assert.ok(
      (
        await files.of(
          'c',
          async () => (reads++, Buffer.from('c')),
          () => null,
        )
      ).no,
    );
  assert.equal(reads, 1);
  await files.sweep([a.file.name, b.file.name]);
  clock.at += 3_700_000;
  await files.sweep([a.file.name]);
  assert.deepEqual(fs.readdirSync(dir).sort(), [a.file.name, `${a.file.name}.json`]);
  assert.equal(fs.statSync(a.file.path).mode & 0o777, 0o600);
});

test('there is one limit for all, and what nobody shows makes room first', async (t) => {
  const dir = folder(),
    clock = { at: 1e12 },
    files = makeFiles({ dir, most: 100, now: () => clock.at }),
    put = (key) =>
      files.of(
        key,
        async () => Buffer.alloc(60),
        (bytes) => ({ bytes, type: 'image/png' }),
      );
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const a = await put('a');
  assert.ok((await put('b')).full);
  clock.at += 120_000;
  await files.sweep([a.file.name]);
  assert.ok((await put('b')).full);
  await files.sweep([]);
  assert.ok((await put('b')).file);
  assert.ok(!fs.existsSync(a.file.path));
});
