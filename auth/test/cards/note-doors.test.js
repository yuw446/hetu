// Files that an agent sends for a note: an address for each, sent to from outside, and the line of Markdown that comes back.
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import crypto from 'node:crypto';
import { execFile } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { bootAuth, OPEN_ENV } from '../helpers.js';
import { noteDoors, DOOR } from '../../src/cards/note-doors.js';
import { FILE_URL } from '../../desk/notes/markdown.js';
import { openFiles, fileDoor, limitsFrom, PART } from '../../../pieces/src/files.js';

const FRAN = 'fran@example.com',
  ADMIN = 'a'.repeat(40);
const png = (w, h) => {
  const b = Buffer.alloc(60, 1);
  b.write('\x89PNG\r\n\x1a\n\0\0\0\rIHDR', 'latin1');
  b.writeUInt32BE(w, 16);
  b.writeUInt32BE(h, 20);
  return b;
};
async function boot(t, { limits = {}, allowance } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'note-doors-')),
    db = new DatabaseSync(':memory:'),
    seen = [];
  db.exec('CREATE TABLE versions (content TEXT)');
  const files = openFiles({ db, dir, limits: { ...limitsFrom(), free: 1, ...limits } });
  const readJson = async (req) => {
    const c = [];
    for await (const x of req) c.push(x);
    return JSON.parse(Buffer.concat(c));
  };
  const json = (res, status, data) => {
    res.writeHead(status, { 'content-type': 'application/json' });
    res.end(JSON.stringify(data));
  };
  const pieces = http.createServer((req, res) => {
    seen.push(req);
    fileDoor(files, req.headers['x-pieces-email'], req, res, new URL(req.url, 'http://x').pathname, {
      readJson,
      json,
    }).catch(() => res.destroy());
  });
  await new Promise((r) => pieces.listen(0, '127.0.0.1', r));
  t.after(() => {
    pieces.closeAllConnections();
    pieces.close();
    rmSync(dir, { recursive: true, force: true });
  });
  const w = await bootAuth(t, {
    env: { ...OPEN_ENV, OWNER_EMAILS: FRAN },
    dev: FRAN,
    adminToken: ADMIN,
    pieces: { url: `http://127.0.0.1:${pieces.address().port}`, token: 't'.repeat(40) },
    ...(allowance ? { allowance } : {}),
  });
  const ask = async (list) => {
    const r = await fetch(`${w.base}/admin/desk`, {
      method: 'POST',
      headers: { authorization: `Bearer ${ADMIN}`, 'content-type': 'application/json' },
      body: JSON.stringify({ tool: 'note_add_files', args: { files: list } }),
    });
    return { status: r.status, ...(await r.json()) };
  };
  const put = async (address, body, at) => {
    const r = await fetch(`${address}${at === undefined ? '' : `?at=${at}`}`, { method: 'PUT', body });
    return { status: r.status, ...(await r.json()) };
  };
  return { ...w, dir, files, seen, ask, put, piecesUrl: `http://127.0.0.1:${pieces.address().port}` };
}

test('an agent gets an address for each file, and the line for the note once it is in', async (t) => {
  const w = await boot(t),
    pic = png(1400, 744),
    text = Buffer.from('plain words');
  const r = await w.ask([
    { name: '02 the wrong bar, [before] and after.png', size: pic.length },
    { name: 'list.txt', size: text.length },
  ]);
  assert.equal(r.status, 200);
  assert.equal(r.files.length, 2);
  assert.equal(w.seen.length, 0, 'an address nobody used takes no room');
  assert.match(r.files[0].address, new RegExp(`^${w.base}${DOOR}[0-9a-f]{48}$`));
  assert.notEqual(r.files[0].address, r.files[1].address);
  const one = await w.put(r.files[0].address, pic); // no sign-in, no Origin, no ?at
  assert.equal(one.status, 200);
  const [, name, url] = /^!\[(.+)\]\((.+)\)$/.exec(one.markdown);
  assert.equal(name, '02 the wrong bar, \\[before\\] and after.png');
  assert.match(url, FILE_URL);
  assert.match(url, /#1400x744$/);
  assert.deepEqual(await w.put(r.files[0].address, pic), one, 'an answer that got lost can be asked for again');
  const two = await w.put(r.files[1].address, text, 0);
  assert.match(two.markdown, /^\[list\.txt\]\(\/desk\/files\/[0-9a-f]{16}\/list\.txt#11\)$/);
  // The file itself is still only for its owner.
  assert.equal((await fetch(w.base + url.split('#')[0])).status, 401);
  await w.call('/login?rd=/');
  assert.ok(Buffer.from(await (await w.call(url.split('#')[0])).arrayBuffer()).equals(pic));
});

test('the shell command in the answer sends a big file whole', async (t) => {
  const w = await boot(t),
    big = crypto.randomBytes(PART * 2 + 77),
    at = join(w.dir, 'a b.bin');
  writeFileSync(at, big);
  const r = await w.ask([{ name: 'a b.bin', size: big.length }]),
    line = r.how.slice(r.how.indexOf("f='")).replace('FILE', at).replace('ADDRESS', r.files[0].address);
  const out = await new Promise((done, no) =>
    execFile('sh', ['-c', line], { env: { PATH: process.env.PATH, no_proxy: '*' } }, (e, o, err) =>
      e ? no(new Error(err + o)) : done(o),
    ),
  );
  const id = /\/desk\/files\/([0-9a-f]{16})\//.exec(out)[1];
  await w.call('/login?rd=/');
  assert.ok(Buffer.from(await (await w.call(`/desk/files/${id}/x`)).arrayBuffer()).equals(big));
});

test('an address takes in only its own file', async (t) => {
  const w = await boot(t, { limits: { each: 1000 } }),
    pic = png(5, 5),
    {
      files: [{ address }],
    } = await w.ask([{ name: 'a.png', size: pic.length }]);
  assert.equal((await w.put(address, Buffer.alloc(pic.length + 1))).status, 400, 'another size than it said');
  assert.equal((await w.put(address, pic, 7)).got, 0, 'says where it is');
  assert.equal((await w.put(address, Buffer.alloc(PART + 1))).status, 413);
  for (const method of ['GET', 'DELETE', 'POST']) assert.equal((await fetch(address, { method })).status, 405);
  for (const other of [`${w.base}${DOOR}${'0'.repeat(48)}`, `${w.base}${DOOR}`, `${address}/..%2fx`])
    assert.equal((await w.put(other, pic)).status, 404);
  assert.equal((await w.put(address, pic)).status, 200, 'and still works after all that');
  const {
      files: [big],
    } = await w.ask([{ name: 'b.png', size: 2000 }]),
    r = await w.put(big.address, Buffer.alloc(2000));
  assert.equal(r.status, 413);
  assert.match(r.error, /up to/);
});

test('a file an agent sends counts toward what its person may keep on the server', async (t) => {
  const room = { left: 100 },
    asked = [],
    w = await boot(t, {
      allowance: () => ({
        leftNow: async (email) => {
          asked.push(email);
          return room.left;
        },
      }),
    }),
    pic = png(5, 5);
  const {
    files: [small, big],
  } = await w.ask([
    { name: 'a.png', size: pic.length },
    { name: 'b.bin', size: 101 },
  ]);
  assert.equal((await w.put(small.address, pic)).status, 200);
  assert.equal((await w.put(big.address, Buffer.alloc(101))).status, 507);
  assert.deepEqual(asked, [FRAN, FRAN]);
  assert.deepEqual(
    w.seen.filter((r) => r.method === 'POST').map((r) => r.headers['x-room']),
    ['100', '100'],
  );
  room.left = 0;
  const {
    files: [none],
  } = await w.ask([{ name: 'c.png', size: pic.length + 1 }]);
  assert.equal((await w.put(none.address, Buffer.alloc(pic.length + 1))).status, 507, 'nothing left is a limit too');
});

test('an address ends with its time, its agent and its person’s sign-in, and agents have a limit a day', async () => {
  const clock = { at: 1e12 },
    on = { still: true };
  let n = 0;
  const files = {
    begin: async () => ({ status: 201, id: `u${++n}`, got: 0 }),
    part: async () => ({ status: 200, got: 1 }),
  };
  const d = noteDoors({ files, base: 'https://h', still: () => on.still, now: () => clock.at }),
    open = (size = 5) => {
      const r = d.tool(FRAN, { files: [{ name: 'a', size }] }, 'c-1');
      return r.files?.[0].address.split('/').at(-1) ?? r;
    };
  const works = async (k) => (await d.part({}, {}, k, null)).status === 200;
  const a = open();
  assert.ok(await works(a));
  clock.at += 31 * 60_000;
  assert.ok(!(await works(a)));
  const b = open();
  on.still = false;
  assert.ok(!(await works(b)));
  on.still = true;
  assert.ok(!(await works(b)), 'it stays ended when the agent is let back');
  const c = open();
  d.shut(FRAN);
  assert.ok(!(await works(c)));
  const e = open(),
    at = n;
  await Promise.all([works(e), works(e)]);
  assert.equal(n, at + 1, 'two parts at once are one upload');
  for (const bad of [
    undefined,
    [],
    [{ name: '', size: 1 }],
    [{ name: 'a' }],
    [{ name: 'a', size: 0 }],
    [{ name: 'a', size: '5' }],
    [null],
    Array(21).fill({ name: 'a', size: 1 }),
  ])
    assert.equal(d.tool(FRAN, { files: bad }).status, 400);
  const MB = 1024 * 1024,
    k = open(300 * MB),
    l = open(300 * MB);
  assert.ok(await works(k));
  assert.equal((await d.part({}, {}, l, null)).status, 429);
  assert.equal(open(300 * MB).status, 429);
  clock.at += 25 * 3600_000;
  assert.ok(await works(open(300 * MB)));
  clock.at += 25 * 3600_000;
  const four = Array.from({ length: 4 }, () => open(200 * MB));
  assert.deepEqual(
    await Promise.all(four.map(works)),
    [true, true, false, false],
    'files that start at the same moment count too',
  );
  clock.at += 25 * 3600_000;
  const begin = files.begin,
    m = open(400 * MB);
  files.begin = async () => ({ status: 502 });
  assert.ok(!(await works(m)));
  files.begin = begin;
  assert.ok(await works(m), 'one that never began doesn’t count');
});

test('a picture that came to Hetu itself is kept like one an agent sent, and counts as one', async (t) => {
  const w = await boot(t),
    doors = (await import('../../src/cards/files.js')).noteFiles({ url: w.piecesUrl, token: 't'.repeat(40) }),
    there = { 'c-1': true },
    keep = noteDoors({ files: doors, base: w.base, still: (email, conn) => there[conn] }).keep;
  const big = Buffer.concat([png(1280, 720), Buffer.alloc(PART + 9, 1)]); // comes in two parts
  const r = await keep(FRAN, 'c-1', 'Render, frame 157.png', big);
  assert.equal(r.status, 200);
  assert.match(r.markdown, /^!\[Render, frame 157\.png\]\(.+#1280x720\)$/);
  const all = await keep(FRAN, 'c-1', 'more.png', { length: 500 * 1024 * 1024 });
  assert.equal(all.status, 429);
  const going = keep(FRAN, 'c-1', 'late.png', big);
  there['c-1'] = false;
  assert.equal((await going).status, 400, 'cut off half way');
  assert.equal((await keep(FRAN, 'c-1', 'later.png', big)).status, 400);
});
