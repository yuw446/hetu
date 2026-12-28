// A File card's file, open in a program on a person's own computer: Hetu's side (src/cards/opened.js). The notes are the real pieces service's;
// the computer does as each test says. The Go one's side is in client-go/open_test.go.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { makeClients } from '../../src/system/clients.js';
import { makeOpened, PART, fits } from '../../src/cards/opened.js';
import { E, OFFERS, blend, job, notes, setUp, sha, until } from './opened-with.js';
import { bootAuth, OPEN_ENV } from '../helpers.js';

test('a file goes to a program once, and its saves come back as versions', async (t) => {
  const s = setUp(t),
    first = blend('one'),
    card = await s.card('Bar.blend', first);
  assert.deepEqual(s.o.of(E, card.id, 'Bar.blend'), {
    status: 200,
    to: [{ id: `${s.id}/blender`, name: 'Blender on Mac', on: true }],
    now: null,
    render: { to: [], now: null, why: 'other' },
  });
  assert.deepEqual(
    s.o.of(E, card.id, 'a.stl').to.map((x) => x.id.split('/')[1]),
    ['prusaslicer', 'orcaslicer', 'bambustudio'],
  );
  assert.deepEqual(s.o.of(E, card.id, 'a.html').to, []);
  assert.deepEqual(s.o.of('friend@example.com', card.id, 'Bar.blend').to, []);
  assert.equal(s.o.of(E, card.id, 'Bar.blend').why, undefined, 'it can be opened now');
  assert.deepEqual(s.o.of('friend@example.com', card.id, 'Bar.BLEND').why, {
    is: 'none',
    computer: '',
    programs: ['Blender'],
  });
  const j = await s.go(card.id);
  assert.deepEqual(job(s), {
    type: 'job',
    job: j,
    engine: 'open',
    id: 'blender',
    request: { name: 'Bar.blend', size: first.length, sum: sha(first).slice(0, 32) },
  });
  const got = await s.o.give(s.row, j);
  assert.ok(Buffer.from(await got.arrayBuffer()).equals(first));
  assert.equal((await s.o.give(s.row, j)).status, 404, 'only once');
  const second = blend('two', PART + 50);
  assert.equal(s.o.awaits(s.row, j), null);
  assert.deepEqual(await s.send(j, second), { status: 200, done: true });
  assert.ok(s.now(card.id).equals(second));
  assert.equal(s.store.history(E, card.id).versions[0].note, 'saved in Blender');
  assert.deepEqual(await s.send(j, second), { status: 200, done: true }, 'the same again is no other version');
  assert.equal(s.store.get(E, card.id).version, 2);
  const now = s.o.of(E, card.id, 'Bar.blend').now;
  assert.equal(now.saves, 1);
  assert.equal(now.crossed, false);
  assert.equal(now.state, 'open');
  assert.equal(s.o.stop('friend@example.com', j).status, 404);
  assert.equal(s.o.stop(E, j).now.state, 'ended');
  assert.deepEqual(s.down.at(-1), { type: 'stop', job: j });
  assert.equal(s.o.awaits(s.row, j).status, 404);
  assert.equal((await s.send(j, blend('three'))).status, 404);
  assert.deepEqual(
    s.log.map((e) => e.do),
    ['file-opened', 'file-saved', 'file-closed'],
  );
  assert.ok(!JSON.stringify(s.log).includes('Bar.blend'), 'the log has no file names');
});

test('a computer without the ability offers no programs, and they aren’t among its models', async (t) => {
  const s = setUp(t, { abilities: ['model'] }),
    card = await s.card('a.blend', blend('x'));
  assert.deepEqual(s.o.of(E, card.id, 'a.blend').to, []);
  const r = await s.o.start(E, { note: card.id, to: `${s.id}/blender` });
  await until(() => s.o.of(E, card.id).now?.state === 'ended');
  assert.equal(r.status, 200);
  assert.match(s.o.of(E, card.id).now.problem, /doesn’t open files/);
  assert.equal(job(s), undefined);
  assert.deepEqual(s.c.computers(E)[0].models, []);
  assert.deepEqual(setUp(t).c.computers(E)[0].models, []);
});

test('a stolen token gets nothing that wasn’t just begun, and writes to no other note', async (t) => {
  const s = setUp(t),
    card = await s.card('a.blend', blend('x')),
    other = await s.card('b.blend', blend('y'));
  const { token } = s.c.pair({ code: s.c.code(E).code, name: 'Other', abilities: ['open'] }),
    thief = s.c.from(`Bearer ${token}`),
    j = await s.go(card.id),
    b = blend('z');
  assert.equal((await s.o.give(thief, j)).status, 404);
  assert.equal(s.o.awaits(thief, j).status, 404);
  assert.equal((await s.o.take(thief, j, { at: 0, size: b.length, sha: sha(b) }, b)).status, 404);
  s.o.ended(thief, j, 'x');
  assert.equal(s.o.of(E, card.id).now.state, 'open');
  s.clock.at += 5 * 60_000;
  assert.equal((await s.o.give(s.row, j)).status, 404, 'too late');
  await s.send(j, b);
  assert.ok(s.now(card.id).equals(b));
  assert.equal(s.store.get(E, other.id).version, 1);
  s.clock.at += 24 * 3600_000;
  assert.equal((await s.send(j, blend('w'))).status, 404);
  assert.match(s.o.of(E, card.id).now.problem, /a day/);
});

test('nothing goes out before a yes, and a no says so on the card', async (t) => {
  const s = setUp(t),
    card = await s.card('a.blend', blend('x')),
    start = () => s.o.start(E, { note: card.id, to: `${s.id}/blender` });
  const r = await start(),
    b = blend('y');
  assert.equal(r.now.state, 'asking');
  assert.equal((await start()).status, 409, 'once at a time');
  assert.equal((await s.send(r.now.job, b)).status, 503, 'no save before it is open, and it may come again');
  assert.equal(s.store.get(E, card.id).version, 1);
  s.say(r.now.job, { took: true });
  s.say(r.now.job, { asks: true });
  s.say(r.now.job, { text: 'words' });
  s.say(r.now.job, { error: 'Not allowed on that computer.' });
  await until(() => s.o.of(E, card.id).now.state === 'ended');
  assert.equal(s.o.of(E, card.id).now.problem, 'Not allowed on that computer.');
  assert.equal((await s.o.give(s.row, r.now.job)).status, 404);
  const again = await start();
  s.o.stop(E, again.now.job);
  assert.equal(s.o.of(E, card.id).now.state, 'ended');
  assert.deepEqual(s.down.at(-1), { type: 'stop', job: again.now.job });
  await new Promise((f) => setTimeout(f, 10));
  assert.equal(s.o.of(E, card.id).now.problem, '', 'whoever ended it knows');
});

test('what isn’t such a file, or came broken, isn’t kept', async (t) => {
  const s = setUp(t),
    card = await s.card('a.blend', blend('x')),
    j = await s.go(card.id),
    b = blend('y'),
    whole = { at: 0, size: b.length, sha: sha(b) };
  assert.equal((await s.send(j, Buffer.from('<html>'.repeat(20)))).status, 400);
  assert.match(s.o.of(E, card.id).now.problem, /isn’t a \.blend/);
  assert.equal((await s.send(j, b, sha('other'))).status, 502, 'not what it said it was');
  assert.equal((await s.o.take(s.row, j, { ...whole, size: 201 << 20 }, b)).status, 400);
  assert.equal((await s.o.take(s.row, j, { ...whole, sha: 'x' }, b)).status, 400);
  assert.equal((await s.o.take(s.row, j, { ...whole, size: NaN }, b)).status, 400);
  assert.equal((await s.o.take(s.row, j, whole, b.subarray(5))).status, 400);
  assert.deepEqual(await s.o.take(s.row, j, { ...whole, at: 5 }, b), {
    status: 409,
    error: 'That isn’t the next part.',
    got: 0,
  });
  assert.equal(s.store.get(E, card.id).version, 1);
  s.seen.down = true;
  assert.equal((await s.send(j, b)).status, 502);
  s.seen.down = false;
  assert.equal((await s.send(j, b)).done, true);
  assert.equal(s.o.of(E, card.id).now.problem, '');
  for (const [end, good, bad] of [
    ['png', [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], [0xff, 0xd8, 0xff]],
    ['jpg', [0xff, 0xd8, 0xff], [0x89, 0x50]],
    ['blend', [0x28, 0xb5, 0x2f, 0xfd], [0x50, 0x4b]],
    ['blend', [0x1f, 0x8b], []],
  ]) {
    assert.ok(fits(end, Buffer.from(good)));
    assert.ok(!fits(end, Buffer.from(bad)));
  }
});

test('a card that changed meanwhile keeps both, and one in the bin takes no more', async (t) => {
  const s = setUp(t),
    card = await s.card('a.blend', blend('x')),
    j = await s.go(card.id),
    other = await s.card('c.blend', blend('mine'));
  // Someone replaces the file just as the save comes in: the save goes on top of it, and the replaced one is a version of its own.
  let once = true;
  s.seen.before = (m, p) => {
    if (m === 'PUT' && p === `notes/${card.id}` && once) {
      once = false;
      s.store.saveNote(E, card.id, { text: s.store.get(E, other.id).content.replace('# c', '# a') });
    }
  };
  assert.equal((await s.send(j, blend('theirs'))).done, true);
  s.seen.before = null;
  assert.equal(s.store.get(E, card.id).version, 3);
  assert.equal(s.o.of(E, card.id).now.crossed, true);
  assert.ok(s.now(card.id).equals(blend('theirs')));
  s.store.toBin(E, card.id);
  assert.equal((await s.send(j, blend('late'))).status, 404);
  assert.match(s.o.of(E, card.id).now.problem, /bin/);
});

test('ended while a save comes in: it isn’t kept', async (t) => {
  const s = setUp(t),
    card = await s.card('a.blend', blend('x')),
    j = await s.go(card.id);
  s.seen.before = (m, p) => {
    if (m === 'GET' && p === `notes/${card.id}`) s.o.stop(E, j);
  };
  assert.equal((await s.send(j, blend('y'))).status, 404);
  assert.equal(s.store.get(E, card.id).version, 1);
});

test('limits: what is open, an hour, the saves, and a slicer sends nothing back', async (t) => {
  const s = setUp(t),
    stl = await s.card('a.stl', Buffer.from('solid x')),
    j = await s.go(stl.id, 'prusaslicer');
  assert.equal(s.o.of(E, stl.id).now.state, 'ended', 'nothing to wait for');
  assert.equal(s.o.awaits(s.row, j).status, 404);
  const got = await s.o.give(s.row, j);
  assert.equal(got.status, 404, 'over');
  assert.equal((await s.o.start(E, { note: stl.id, to: `${s.id}/blender` })).status, 400);
  assert.equal((await s.o.start(E, { note: stl.id, to: `${s.id}/constructor` })).status, 400);
  assert.equal((await s.o.start(E, { note: 'nope1', to: `${s.id}/blender` })).status, 404);
  assert.equal((await s.o.start(E)).status, 400);
  const cards = [];
  for (let i = 0; i < 6; i++) cards.push(await s.card(`${i}.blend`, blend(String(i))));
  const jobs = [];
  for (const c of cards.slice(0, 5)) jobs.push(await s.go(c.id));
  assert.equal((await s.o.start(E, { note: cards[5].id, to: `${s.id}/blender` })).status, 409);
  for (let i = 0; i < 50; i++) assert.equal((await s.send(jobs[0], blend(`save ${i}`))).done, true);
  assert.equal((await s.send(jobs[0], blend('one more'))).status, 404);
  assert.match(s.o.of(E, cards[0].id).now.problem, /50 times/);
  assert.deepEqual(
    s.store.history(E, cards[0].id).versions.map((v) => v.n),
    [51, 50, 49, 48, 47, 46, 45, 44, 43, 42, 1],
    'the last ten, and the one that was opened',
  );
  for (let i = 0; i < 14; i++) {
    const r = await s.go(cards[5].id);
    s.o.stop(E, r);
  }
  assert.equal((await s.o.start(E, { note: cards[5].id, to: `${s.id}/blender` })).status, 429);
  s.c.remove(E, s.id);
  assert.match(s.o.of(E, cards[1].id).now.problem, /removed/);
});

test('nothing opens that can’t be written down, and a restart ends what was still asked', async (t) => {
  const s = setUp(t),
    card = await s.card('a.blend', blend('x'));
  s.trail.full = true;
  await assert.rejects(s.o.start(E, { note: card.id, to: `${s.id}/blender` }));
  assert.equal(job(s), undefined);
  assert.equal(s.o.of(E, card.id).now, null);
  s.trail.full = false;
  await s.o.start(E, { note: card.id, to: `${s.id}/blender` });
  assert.match(s.make().of(E, card.id).now.problem, /restarted/);
});

test('marking a card as sensitive ends what is open of it, and what still waits for a yes', async (t) => {
  const s = setUp(t),
    one = await s.card('a.blend', blend('x')),
    two = await s.card('b.blend', blend('y')),
    three = await s.card('c.blend', blend('z')),
    a = await s.go(one.id),
    c = await s.go(three.id);
  await s.o.start(E, { note: two.id, to: `${s.id}/blender` });
  s.o.marked(E, [one.id, two.id]);
  for (const x of [one, two]) {
    const { state, problem } = s.o.of(E, x.id).now;
    assert.equal(state, 'ended');
    assert.match(problem, /marked as sensitive/);
  }
  await new Promise((f) => setTimeout(f, 10));
  assert.match(s.o.of(E, two.id).now.problem, /marked as sensitive/);
  assert.equal((await s.send(a, blend('late'))).status, 404);
  assert.equal(s.store.get(E, one.id).version, 1);
  assert.equal((await s.send(c, blend('fine'))).status, 200);
});

test('over the web: the client’s own doors, and the desk’s only from the desk', async (t) => {
  const n = notes(t),
    db = new DatabaseSync(':memory:'),
    c = makeClients({ db }),
    o = makeOpened({
      db,
      clients: c,
      pieces: { url: 'http://pieces', token: 'x' },
      fetchImpl: n.fetchImpl,
      trail: { act() {}, tell() {} },
    });
  const w = await bootAuth(t, {
      env: { ...OPEN_ENV, OWNER_EMAILS: E },
      clients: c,
      opened: o,
      pieces: { url: 'http://pieces', token: 'x'.repeat(32) },
      piecesFetch: n.fetchImpl,
    }),
    first = blend('one'),
    card = await n.card('a.blend', first);
  assert.equal((await w.call('/desk/api/opened?note=x&name=a.blend')).status, 401);
  await w.call('/login');
  const { token, id } = c.pair({ code: c.code(E).code, name: 'Mac', abilities: ['open'] }),
    auth = { authorization: `Bearer ${token}` },
    stop = new AbortController();
  t.after(() => stop.abort());
  await fetch(`${w.base}/desk/client/jobs?run=a`, { headers: auth, signal: stop.signal });
  c.offer(c.from(auth.authorization), { offers: OFFERS });
  assert.equal((await (await w.call(`/desk/api/opened?note=${card.id}&name=a.blend`)).json()).to.length, 1);
  const body = { note: card.id, to: `${id}/blender` };
  assert.equal(
    (
      await w.call('/desk/api/opened', {
        method: 'POST',
        body,
        headers: { origin: 'https://garden.home.test', 'sec-fetch-site': 'same-site' },
      })
    ).status,
    403,
    'no other page of home.test can open one',
  );
  const { now } = await (
      await w.call('/desk/api/opened', { method: 'POST', body, headers: { origin: w.base } })
    ).json(),
    at = `${w.base}/desk/client/file/${now.job}`;
  c.say(c.from(auth.authorization), { says: [{ job: now.job, n: 0, took: true }] });
  const cookie = [...w.jar].map(([k, v]) => `${k}=${v}`).join('; ');
  assert.equal((await fetch(at, { headers: { cookie } })).status, 401, 'a cookie is no token');
  const got = await fetch(at, { headers: auth });
  assert.equal(got.headers.get('content-type'), 'application/octet-stream');
  assert.ok(Buffer.from(await got.arrayBuffer()).equals(first));
  assert.equal((await fetch(at, { headers: auth })).status, 404);
  c.say(c.from(auth.authorization), { says: [{ job: now.job, n: 1, done: true }] });
  await until(async () => o.of(E, card.id).now.state === 'open');
  const b = blend('two'),
    put = (q, x = b) => fetch(`${at}?${q}`, { method: 'PUT', headers: auth, body: x });
  assert.equal((await put(`at=0&size=${PART + 9}&sha=${sha(b)}`, Buffer.alloc(PART + 9))).status, 413);
  assert.deepEqual(await (await put(`at=0&size=${b.length}&sha=${sha(b)}`)).json(), { done: true });
  assert.ok(n.now(card.id).equals(b));
  // A page can't pass its own version off as that program's save.
  const v = (await (await w.call(`/desk/api/notes/${card.id}`)).json()).note,
    mine = await (
      await w.call(`/desk/api/notes/${card.id}`, {
        method: 'PUT',
        body: {
          title: v.title,
          body: `${v.body}\n\nmore`,
          version: v.version,
          from: { run: now.job, program: 'Blender' },
        },
        headers: { origin: w.base },
      })
    ).json();
  assert.equal(mine.note.version, v.version + 1);
  assert.deepEqual(n.froms, [now.job, undefined]);
  assert.equal(
    (await fetch(`${at}?why=${encodeURIComponent('Ended\u202ethere')}`, { method: 'DELETE', headers: auth })).status,
    200,
  );
  assert.equal(o.of(E, card.id).now.problem, 'Ended there');
  assert.equal((await put(`at=0&size=${b.length}&sha=${sha(b)}`)).status, 404);
  assert.equal((await fetch(at.replace(/.$/, 'x'), { headers: auth })).status, 404);
  assert.equal(
    (await w.call(`/desk/api/opened/${now.job}`, { method: 'DELETE', headers: { origin: w.base } })).status,
    200,
  );
});

test('why no program can be reached: none is switched on, the Mac isn’t connected, or it was paired before it could', () => {
  const db = new DatabaseSync(':memory:'),
    c = makeClients({ db }),
    o = makeOpened({ db, clients: c, trail: { act() {}, tell() {} } }),
    why = (name = 'a.blend') => o.of(E, 'x', name).why;
  const pair = (name, abilities, system) =>
    c.from(`Bearer ${c.pair({ code: c.code(E).code, name, abilities, system }).token}`);
  const line = (row, run) =>
    c.open(row, { writeHead() {}, write: () => true, end() {}, on() {}, flushHeaders() {}, socket: null }, run);
  assert.equal(why('a.html'), null, 'no program gets those');
  pair('PC', ['model', 'render'], 'Windows (amd64)');
  assert.equal(why().is, 'none', 'only a Mac opens files');
  pair('Old Mac', ['model'], 'macOS (arm64)');
  assert.deepEqual(why('a.stl'), {
    is: 'pair',
    computer: 'Old Mac',
    programs: ['PrusaSlicer', 'OrcaSlicer', 'Bambu Studio'],
  });
  const mac = pair('Mac', ['model', 'open'], 'macOS (arm64)');
  assert.deepEqual(why(), { is: 'away', computer: 'Mac', programs: ['Blender'] });
  line(mac, 'r1');
  assert.deepEqual(why(), { is: 'off', computer: 'Mac', programs: ['Blender'] });
});
