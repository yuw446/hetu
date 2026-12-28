// Copies of large files on a person's own computers: Hetu's side (src/cards/homes.js), over the real pieces door. The computer does as each test says;
// the Go one's side is in client-go/keep_test.go.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import { DatabaseSync } from 'node:sqlite';
import { makeClients } from '../../src/system/clients.js';
import { makeHomes } from '../../src/cards/homes.js';
import { makeAllowance } from '../../src/people/allowance.js';
import { openFiles, fileDoor, limitsFrom, PART } from '../../../pieces/src/files.js';
import { aboutHome } from '../../desk/settings/storage.js';
import { bootAuth, OPEN_ENV } from '../helpers.js';

const E = 'fran@example.com',
  DAY = 24 * 3600_000,
  sha = (b) => crypto.createHash('sha256').update(b).digest('hex');
const until = async (f, ms = 5000) => {
  const end = Date.now() + ms;
  for (;;) {
    const v = await f();
    if (v) return v;
    if (Date.now() > end) assert.fail('it never happened');
    await new Promise((r) => setTimeout(r, 5));
  }
};
const film = (n = PART + 700) => {
  const b = crypto.randomBytes(n);
  b.write('\0\0\0\x18ftypmp42', 0, 'latin1');
  return b;
};

async function world(t, { real = true } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'homes-')),
    notes = new DatabaseSync(':memory:'),
    clock = { at: Date.now() };
  notes.exec('CREATE TABLE versions (content TEXT)');
  const files = openFiles({ db: notes, dir, limits: { ...limitsFrom(), free: 1 } });
  const readJson = async (req) => {
      const c = [];
      for await (const x of req) c.push(x);
      return JSON.parse(Buffer.concat(c));
    },
    json = (res, status, data) => {
      res.writeHead(status, { 'content-type': 'application/json' });
      res.end(JSON.stringify(data));
    };
  const door = http.createServer((req, res) => {
    fileDoor(files, req.headers['x-pieces-email'], req, res, new URL(req.url, 'http://x').pathname, {
      readJson,
      json,
    }).catch(() => res.destroy());
  });
  await new Promise((r) => door.listen(0, '127.0.0.1', r));
  t.after(() => {
    door.closeAllConnections();
    door.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });
  const pieces = { url: `http://127.0.0.1:${door.address().port}`, token: 't'.repeat(40) };
  const db = new DatabaseSync(':memory:'),
    clients = makeClients({ db, took: 300, grace: 50 }),
    homes = makeHomes({ db, clients, pieces, notesFor: (e) => e === E, now: () => clock.at });
  const add = async (bytes, name = 'film.mp4', who = E) => {
    const u = files.begin(who, { name, size: bytes.length });
    let r;
    for (let at = 0; at < bytes.length; at += PART) {
      const c = bytes.subarray(at, at + PART);
      r = await files.part(who, u.id, at, c.length, Readable.from([c]));
    }
    return r.file;
  };
  const w = real
    ? await bootAuth(t, {
        env: { ...OPEN_ENV, OWNER_EMAILS: E },
        pieces,
        clients,
        homes,
        allowance: ({ db: d }) => makeAllowance({ db: d, dir }),
      })
    : null;
  if (w) await w.call('/login?rd=/');
  return { ...w, dir, files, clients, homes, add, clock, db2: db, bytesOf: (b) => path.join(dir, 'files', sha(b)) };
}
/** A computer as the Go client is, over HTTP. bad: what it does otherwise: { give(bytes), take() }. */
async function computer(
  t,
  w,
  { name = 'Mac', email = E, bad = {}, offers = [{ engine: 'keep', id: 'files', name: 'Files' }] } = {},
) {
  const { token, id } = w.clients.pair({ code: w.clients.code(email).code, name, abilities: ['model'] }),
    kept = new Map(),
    jobs = [],
    stop = new AbortController();
  t.after(() => stop.abort());
  const headers = { authorization: `Bearer ${token}` },
    at = (p) => `${w.base}/desk/client/${p}`,
    me = { id, token, kept, jobs, headers, at, bad, end: () => stop.abort() };
  const post = (p, body) =>
    fetch(at(p), {
      method: 'POST',
      headers: { ...headers, 'content-type': 'application/json' },
      body: JSON.stringify(body),
    }).then((r) => r.json());
  me.offer = (list = offers) => post('offer', { version: '1', offers: list });
  const line = await fetch(at('jobs?run=a'), { headers, signal: stop.signal });
  (async () => {
    let text = '';
    for await (const c of line.body) {
      text += Buffer.from(c);
      for (let i; (i = text.indexOf('\n\n')) >= 0; text = text.slice(i + 2))
        if (text.startsWith('data: ')) {
          const d = JSON.parse(text.slice(6, i));
          if (d.type === 'job') {
            jobs.push(d);
            void work(d).catch(() => {});
          }
        }
    }
  })().catch(() => {});
  async function work(d) {
    if (me.bad.silent) return;
    const say = (n, x) => post('say', { says: [{ job: d.job, n, ...x }] }),
      r = d.request;
    await say(0, { took: true });
    if (r.do === 'take') {
      if (me.bad.take) return say(1, me.bad.take(r));
      const b = Buffer.from(await (await fetch(at(`file/${d.job}`), { headers })).arrayBuffer());
      if (sha(b) !== r.sum) return say(1, { error: 'broken', offline: true });
      kept.set(r.sum, b);
      return say(1, { done: true });
    }
    const b = kept.get(r.sum);
    if (!b) return say(1, { error: 'The copy isn’t there any more, or it was changed.', offline: false });
    let part = b.subarray(r.part * PART, (r.part + 1) * PART);
    if (me.bad.give) part = me.bad.give(part, r, d);
    if (!part) return;
    await fetch(at(`file/${d.job}`), { method: 'PUT', headers, body: part });
    await say(1, { done: true });
  }
  await me.offer();
  return me;
}
const has = (w, c, n = 1) =>
  until(async () => {
    const d = (await w.homes.details(E)).computers.find((x) => x.id === c.id);
    return d?.n === n && d;
  });

test('after both yeses a computer gets the large files, and gives back parts that fit', async (t) => {
  const w = await world(t),
    b = film(),
    f = await w.add(b);
  await w.add(Buffer.alloc(5000, 1), 'small.bin');
  const c = await computer(t, w);
  await new Promise((r) => setTimeout(r, 50));
  assert.equal(c.jobs.length, 0, 'nothing goes before the press in Settings');
  const own = { origin: w.base },
    first = await w.call(`/desk/api/storage/home/${c.id}`, { method: 'PUT', headers: own });
  assert.equal(first.status, 428, 'the press needs a fresh check');
  assert.deepEqual((await first.json()).check, { way: 'google', step: 'files', of: c.id });
  assert.equal((await w.homes.set(E, c.id, true)).status, 200);
  const d = await has(w, c);
  assert.equal(d.bytes, b.length);
  assert.equal(d.problem, '');
  assert.ok(d.checkedAt);
  assert.deepEqual(
    c.jobs.map((j) => j.request.do),
    ['take', 'give', 'give'],
    'taken, then asked for both parts',
  );
  assert.ok(c.kept.get(sha(b)).equals(b));
  assert.deepEqual(Object.keys(c.jobs[0].request).sort(), ['do', 'size', 'sum'], 'no name and no address goes along');
  const page = await (await w.call('/desk/api/storage')).json();
  assert.deepEqual(page.home.files, { n: 1, bytes: b.length });
  assert.equal(page.home.computers[0].n, 1);
  assert.ok(fs.existsSync(w.bytesOf(b)), 'the server keeps its own');
  assert.equal((await w.call(f.url)).status, 200);
  assert.equal(c.jobs.length, 3, 'and shows its own');
  assert.equal((await w.call(`/desk/api/storage/home/${c.id}`, { method: 'DELETE', headers: own })).status, 200);
  assert.equal((await w.homes.details(E)).computers[0].allowed, false);
  assert.equal(c.kept.size, 1, 'what it has stays there');
});

test('a file that’s missing on the server is shown from a computer, whole and in part', async (t) => {
  const w = await world(t),
    b = film(2 * PART + 9),
    f = await w.add(b),
    c = await computer(t, w);
  await w.homes.set(E, c.id, true);
  await has(w, c);
  fs.rmSync(w.bytesOf(b));
  const r = await w.call(f.url);
  assert.equal(r.status, 200);
  assert.ok(Buffer.from(await r.arrayBuffer()).equals(b));
  assert.equal(r.headers.get('content-type'), 'video/mp4');
  assert.equal(r.headers.get('content-security-policy'), "sandbox; default-src 'none'");
  assert.equal(r.headers.get('x-content-type-options'), 'nosniff');
  const from = PART - 5,
    to = PART + 20,
    some = await w.call(f.url, { headers: { range: `bytes=${from}-${to}` } });
  assert.equal(some.status, 206);
  assert.equal(some.headers.get('content-range'), `bytes ${from}-${to}/${b.length}`);
  assert.ok(Buffer.from(await some.arrayBuffer()).equals(b.subarray(from, to + 1)));
  assert.equal((await w.call(f.url, { headers: { range: `bytes=${b.length}-` } })).status, 416);
  c.end();
  await until(() => !w.clients.computers(E)[0].on || null);
  const off = await w.call(f.url);
  assert.equal(off.status, 503);
  assert.match((await off.json()).error, /is on Mac\. Open Hetu’s app there/);
  assert.equal(w.homes.held(), 0);
});

test('a changed part never reaches a page, and the next computer that has it is asked', async (t) => {
  const w = await world(t),
    b = film(),
    f = await w.add(b),
    liar = await computer(t, w, { name: 'Liar' }),
    good = await computer(t, w, { name: 'PC' });
  await w.homes.set(E, liar.id, true);
  await has(w, liar);
  await w.homes.set(E, good.id, true);
  await has(w, good);
  fs.rmSync(w.bytesOf(b));
  for (const give of [
    (p) => {
      const x = Buffer.from(p);
      x[3] ^= 1;
      return x;
    },
    (p) => p.subarray(1),
    (p) => Buffer.concat([p, Buffer.from('more')]),
    () => Buffer.from('<script>'),
    () => Buffer.alloc(0),
  ]) {
    liar.bad.give = give;
    const r = await w.call(f.url);
    assert.equal(r.status, 200);
    assert.ok(Buffer.from(await r.arrayBuffer()).equals(b));
  }
  good.bad.give = liar.bad.give;
  const no = await w.call(f.url);
  assert.equal(no.status, 503);
  assert.match((await no.json()).error, /couldn’t be fetched/);
  // The second part is bad: the page is cut off, and never takes what came for the whole file.
  const last = (p, r) => (r.part === 1 ? Buffer.alloc(p.length) : p);
  liar.bad.give = last;
  good.bad.give = last;
  await assert.rejects(async () => {
    const r = await w.call(f.url);
    await r.arrayBuffer();
  });
  assert.equal(w.homes.held(), 0);
});

test('a stolen token gets no file it wasn’t asked to take, and answers for no other computer', async (t) => {
  const w = await world(t),
    b = film();
  await w.add(b);
  const thief = await computer(t, w, { name: 'Thief', bad: { silent: true } }),
    c = await computer(t, w);
  let job,
    got = [];
  const reach = (p, o) =>
    fetch(thief.at(p), { headers: thief.headers, ...o }).then(async (r) => {
      await r.arrayBuffer();
      return r.status;
    });
  c.bad.give = (p, r, d) => {
    job ??= d.job;
    return got.length ? p : null;
  };
  await w.homes.set(E, c.id, true);
  await until(() => job);
  assert.equal(await reach(`file/${job}`), 404);
  assert.equal(await reach(`file/${sha(b).slice(0, 24)}`), 404);
  assert.equal(await reach(`file/${job}`, { method: 'PUT', body: 'x' }), 404);
  assert.equal(
    await fetch(c.at(`file/${job}`), { headers: c.headers }).then((r) => r.status),
    404,
    'a job that asks for a part hands out nothing',
  );
  assert.equal(
    await fetch(c.at(`file/${c.jobs[0].job}`), { headers: c.headers }).then((r) => r.status),
    404,
    'handed over once',
  );
  got = [1];
  const r = c.jobs.at(-1).request;
  await fetch(c.at(`file/${job}`), {
    method: 'PUT',
    headers: c.headers,
    body: b.subarray(r.part * PART, (r.part + 1) * PART),
  });
  await has(w, c);
  assert.equal(thief.jobs.length, 0, 'it was never let');
  assert.equal((await w.homes.set('friend@example.com', c.id, true)).status, 404);
  assert.equal(await w.homes.details('friend@example.com'), null);
});

test('a computer that says it took a file and didn’t isn’t believed, and is asked again later', async (t) => {
  const w = await world(t),
    b = film();
  await w.add(b);
  const c = await computer(t, w, { bad: { take: () => ({ done: true }) } });
  await w.homes.set(E, c.id, true);
  const d = await until(
    async () => (await w.homes.details(E)).computers[0].problem && (await w.homes.details(E)).computers[0],
  );
  assert.equal(d.n, 0);
  assert.match(d.problem, /isn’t there/);
  const n = c.jobs.length;
  await c.offer();
  await new Promise((r) => setTimeout(r, 30));
  assert.equal(c.jobs.length, n, 'not at once');
  c.bad = {};
  w.clock.at += 2 * 3600_000;
  await c.offer();
  assert.equal((await has(w, c)).problem, '');
});

test('once a week a copy is checked, and one that changed comes again', async (t) => {
  const w = await world(t),
    b = film();
  await w.add(b);
  const c = await computer(t, w);
  await w.homes.set(E, c.id, true);
  await has(w, c);
  await until(() => w.homes.held() === 0);
  let n = c.jobs.length;
  w.clock.at += 6 * DAY;
  await c.offer();
  await new Promise((r) => setTimeout(r, 30));
  assert.equal(c.jobs.length, n);
  w.clock.at += 2 * DAY;
  await c.offer();
  await until(() => c.jobs.length === n + 2);
  assert.ok(c.jobs.slice(n).every((j) => j.request.do === 'give'));
  await until(async () => (await w.homes.details(E)).computers[0].checkedAt === w.clock.at);
  c.kept.get(sha(b)).fill(7);
  n = c.jobs.length;
  w.clock.at += 8 * DAY;
  await c.offer();
  const d = await until(async () => {
    const x = (await w.homes.details(E)).computers[0];
    return x.n === 0 && x;
  });
  assert.match(d.problem, /isn’t the same/);
  w.clock.at += 2 * 3600_000;
  await c.offer();
  await has(w, c);
  assert.ok(c.kept.get(sha(b)).equals(b));
});

test('one that falls silent or goes away loses nothing, and a full one says so', async (t) => {
  const w = await world(t),
    b = film();
  await w.add(b);
  const c = await computer(t, w);
  await w.homes.set(E, c.id, true);
  await has(w, c);
  c.bad = { silent: true };
  w.clock.at += 8 * DAY;
  await c.offer();
  const d = await until(async () => {
    const x = (await w.homes.details(E)).computers[0];
    return x.problem && x;
  });
  assert.equal(d.n, 1, 'it still counts as there');
  assert.match(d.problem, /didn’t respond/);
  assert.equal(w.homes.held(), 0);
  const full = await computer(t, w, {
    name: 'Full',
    bad: { take: () => ({ error: 'That computer’s disk is nearly full, so it takes no more copies.', offline: true }) },
  });
  await w.homes.set(E, full.id, true);
  await until(async () =>
    /nearly full/.test((await w.homes.details(E)).computers.find((x) => x.id === full.id).problem),
  );
  w.clients.remove(E, full.id);
  assert.ok(!(await w.homes.details(E)).computers.some((x) => x.id === full.id));
  assert.equal(w.db2.prepare('SELECT COUNT(*) AS n FROM desk_home_copies WHERE computer = ?').get(full.id).n, 0);
});

test('only three parts are held at once, however many are asked for', async (t) => {
  const w = await world(t),
    b = film(PART),
    f = await w.add(b),
    c = await computer(t, w);
  await w.homes.set(E, c.id, true);
  await has(w, c);
  fs.rmSync(w.bytesOf(b));
  let open = 0,
    most = 0;
  const wait = [];
  c.bad.give = () => {
    open++;
    most = Math.max(most, open);
    wait.push(c.jobs.at(-1));
    return null;
  };
  const all = Array.from({ length: 8 }, async () => {
    const r = await w.call(f.url);
    return [r.status, (await r.arrayBuffer()).byteLength];
  });
  await until(() => open === 3);
  await new Promise((r) => setTimeout(r, 60));
  assert.equal(open, 3);
  assert.equal(w.homes.held(), 3);
  c.bad.give = null;
  const jobs = c.jobs.slice(-3);
  await Promise.all(jobs.map((j) => fetch(c.at(`file/${j.job}`), { method: 'PUT', headers: c.headers, body: b })));
  for (const r of await Promise.all(all)) assert.deepEqual(r, [200, b.length]);
  assert.equal(most, 3);
  assert.equal(w.homes.held(), 0);
});

test('the page says what a computer has', () => {
  const files = { n: 3, bytes: 30e6 },
    c = { allowed: true, offers: true, on: true, n: 3, bytes: 30e6, checkedAt: Date.now() };
  assert.match(aboutHome(c, files), /^3 files, 30(\.0)? MB · checked just now$/);
  assert.match(aboutHome({ ...c, n: 1, bytes: 9e6, on: false }, files), /^1 of 3 files, 9(\.0)? MB · not connected/);
  assert.equal(aboutHome({ ...c, allowed: false }, files), 'Gets no copies yet');
  assert.match(aboutHome({ ...c, offers: false }, files), /Switched off/);
});

test('a file on its way stops when the computer is switched off in Settings, or removed', async (t) => {
  const w = await world(t),
    b = film(48e6);
  await w.add(b);
  for (const [name, end] of [
    ['Off', (id) => w.homes.set(E, id, false)],
    ['Removed', async (id) => w.clients.remove(E, id)],
  ]) {
    const c = await computer(t, w, { name, bad: { silent: true } });
    await w.homes.set(E, c.id, true);
    const { job } = await until(() => c.jobs[0]);
    await fetch(c.at('say'), {
      method: 'POST',
      headers: { ...c.headers, 'content-type': 'application/json' },
      body: JSON.stringify({ says: [{ job, n: 0, took: true }] }),
    });
    const r = await fetch(c.at(`file/${job}`), { headers: c.headers });
    assert.equal(r.status, 200, name);
    const read = r.body.getReader();
    let got = (await read.read()).value.length;
    await end(c.id);
    await assert.rejects(async () => {
      for (;;) {
        const x = await read.read();
        if (x.done) return;
        got += x.value.length;
      }
    }, name);
    assert.ok(got < b.length, `${name}: ${got}`);
    assert.equal((await fetch(c.at(`file/${job}`), { headers: c.headers })).status, name === 'Off' ? 404 : 401);
  }
});
