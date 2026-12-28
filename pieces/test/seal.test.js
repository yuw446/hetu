import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { openStore } from '../src/store.js';
import { sealKey } from '../src/seal.js';

const FRAN = 'fran@example.com';
const folder = (t) => {
  const d = mkdtempSync(join(tmpdir(), 'pieces-seal-'));
  t.after(() => rmSync(d, { recursive: true, force: true }));
  return d;
};
const entries = (s, id) => s.entries(FRAN, id).chains.flatMap((c) => c.entries.map((e) => JSON.parse(e.body)));

test('every version of a note is signed, and a change behind the store’s back shows', async (t) => {
  let at = Date.UTC(2026, 11, 24);
  const s = openStore(':memory:', { now: () => (at += 1000), key: sealKey(folder(t)) });
  const n = s.createNote(FRAN, { text: '# Plan\n\nOne secret.', by: 'Fran' }),
    why = async () => (await s.check(FRAN, n.id)).problems.map((p) => p.why);
  s.saveNote(FRAN, n.id, { text: '# Plan\n\nTwo.', by: 'Claude' });
  s.restore(FRAN, n.id, 1, 'Fran');
  s.nameVersion(FRAN, n.id, 1, 'first');
  s.setOrder(FRAN, n.id, true, 'Fran');
  assert.deepEqual(await why(), []);
  assert.deepEqual(
    entries(s, n.id).map((e) => [e.n, e.by.via]),
    [
      [1, 'person'],
      [2, 'ai'],
      [3, 'person'],
      [4, 'person'],
    ],
  );
  assert.ok(!JSON.stringify(s.entries(FRAN, n.id)).includes('secret'));
  s.db.exec("UPDATE versions SET content = 'x' WHERE n = 2");
  assert.deepEqual(await why(), ['This version was changed after it was signed.']);
});

test('saves from a program are thinned out, and a note gone from the bin leaves one entry', async (t) => {
  let at = Date.UTC(2026, 11, 24);
  const s = openStore(':memory:', { now: () => (at += 1000), key: sealKey(folder(t)) });
  const n = s.createNote(FRAN, { text: '# File\n\n0', by: 'Fran' });
  for (let i = 1; i < 15; i++) s.saveNote(FRAN, n.id, { text: `# File\n\n${i}`, by: 'Fran', run: 'a'.repeat(24) });
  assert.deepEqual((await s.check(FRAN, n.id)).problems, []);
  s.toBin(FRAN, n.id);
  at += 31 * 864e5;
  assert.equal(s.purge(), 1);
  assert.deepEqual(
    entries(s, n.id).map((e) => e.do),
    ['gone'],
  );
  assert.equal(await s.check(FRAN, n.id), null);
});

test('notes from before are signed once, as they were found', async (t) => {
  const dir = folder(t),
    file = join(dir, 'pieces.db'),
    old = openStore(file),
    n = old.createNote(FRAN, { text: '# Old', by: 'Claude' });
  old.db.close();
  const s = openStore(file, { key: sealKey(dir) });
  assert.deepEqual(
    entries(s, n.id).map((e) => [e.do, e.by.via]),
    [['found', 'ai']],
  );
  assert.deepEqual((await s.check(FRAN, n.id)).problems, []);
});

test('the desk can ask for the check, and a note Claude wrote names the connection it came by', async (t) => {
  const port = await new Promise((r) => {
      const s = createServer().listen(0, '127.0.0.1', () => {
        const { port: p } = s.address();
        s.close(() => r(p));
      });
    }),
    dir = folder(t),
    tokens = ['a', 'b', 'c'].map((x) => x.repeat(32));
  const p = spawn(
    process.execPath,
    ['--disable-warning=ExperimentalWarning', new URL('../src/server.js', import.meta.url).pathname],
    {
      env: {
        ...process.env,
        PORT: String(port),
        DATA_DIR: dir,
        PIECES_OWNER: FRAN,
        GRAPH_EXPORT_TOKEN: tokens[0],
        GRAPH_RELAY_TOKEN: tokens[1],
        DESK_TOKEN: tokens[2],
      },
      stdio: ['ignore', 'pipe', 'inherit'],
    },
  );
  t.after(() => p.kill());
  await new Promise((r) => p.stdout.once('data', r));
  const base = `http://127.0.0.1:${port}`,
    desk = { authorization: `Bearer ${tokens[2]}`, 'x-pieces-email': FRAN };
  const wrote = await (
    await fetch(`${base}/mcp`, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${tokens[1]}`,
        'content-type': 'application/json',
        'x-hetu-conn': 'c-0123456789abcdef',
      },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/call',
        params: { name: 'write_note', arguments: { title: 'From an AI', body: 'x' } },
      }),
    })
  ).json();
  assert.ok(!wrote.result.isError, JSON.stringify(wrote));
  const {
    notes: [note],
  } = await (await fetch(`${base}/desk/notes`, { headers: desk })).json();
  const r = await (await fetch(`${base}/desk/notes/${note.id}/check`, { headers: desk })).json();
  assert.deepEqual(r.check.problems, []);
  assert.equal(JSON.parse(r.chains[0].entries[0].body).by.conn, 'c-0123456789abcdef');
  assert.equal((await fetch(`${base}/desk/notes/${note.id}/check`)).status, 401);
  // And how much room they take: the desk only, and nothing of what's in them.
  const sizes = await (await fetch(`${base}/desk/sizes`, { headers: desk })).json();
  assert.deepEqual(Object.keys(sizes).sort(), ['all', 'each', 'files', 'now', 'old']);
  assert.equal(sizes.each[0][0], note.id);
  assert.ok(sizes.all > sizes.now.bytes);
  const each = await (await fetch(`${base}/desk/sizes?each`, { headers: desk })).json();
  assert.deepEqual(each.notes, [{ id: note.id, now: sizes.now.bytes, old: 0, had: 0, files: { n: 0, bytes: 0 } }]);
  assert.equal((await fetch(`${base}/desk/sizes?each`)).status, 401);
  assert.equal((await fetch(`${base}/desk/sizes`)).status, 401);
  assert.equal(
    (await fetch(`${base}/desk/sizes`, { headers: { ...desk, 'x-pieces-email': 'x@example.com' } })).status,
    403,
  );
  assert.equal(new DatabaseSync(join(dir, 'pieces.db')).prepare('SELECT COUNT(*) AS n FROM seals').get().n, 1);
});
