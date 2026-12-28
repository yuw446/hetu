import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { makePerformance, readMachine, untilFull, SERVER } from '../../src/system/performance.js';
import { makeClients } from '../../src/system/clients.js';
import { makeDesk } from '../../src/boards/desk.js';
import { bytes, fullIn, lineOf, outOf, percent, ticks } from '../../desk/settings/performance.js';
import { bootAuth, POLICY_ENV } from '../helpers.js';

const FRAN = 'fran@example.com',
  FRIEND = 'friend@example.com',
  MIN = 60_000,
  HOUR = 60 * MIN,
  DAY = 24 * HOUR,
  GB = 1e9;
function world(t, more = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hetu-perf-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const db = new DatabaseSync(':memory:'),
    w = { dir, db, at: Date.UTC(2026, 11, 1), disk: 10 * GB, idle: 0, all: 0, warned: [], told: true };
  w.desk = makeDesk({ db, now: () => w.at });
  const opts = {
    db,
    dir,
    desk: w.desk,
    owner: FRAN,
    now: () => w.at,
    warn: (x) => {
      w.warned.push(x);
      return w.told;
    },
    read: () => ({ disk: w.disk, diskAll: 100 * GB, mem: 2 * GB, memAll: 8 * GB, ticks: { idle: w.idle, all: w.all } }),
    ...more,
  };
  w.make = (o = {}) => (w.p = makePerformance({ ...opts, ...o }));
  w.make();
  /** Time goes by, with the processor this busy, and a reading at the end. */
  w.pass = (ms, cpu = 0.1) => {
    w.at += ms;
    w.all += ms;
    w.idle += ms * (1 - cpu);
    w.p.tick();
  };
  w.count = (step) => db.prepare('SELECT COUNT(*) AS n FROM performance_points WHERE step = ?').get(step).n;
  return w;
}

test('this computer can be read', () => {
  const m = readMachine(os.tmpdir());
  assert.ok(m.disk > 0 && m.disk <= m.diskAll && m.mem > 0 && m.mem < m.memAll && m.ticks.all > m.ticks.idle);
});

test('readings are thinned to hours and days, and the days stay', (t) => {
  const w = world(t);
  for (let i = 0; i < 40 * 24 * 4; i++) w.pass(15 * MIN, i % 4 ? 0.1 : 0.5);
  assert.ok(w.count('point') <= 2 * 24 * 4 + 1);
  assert.ok(w.count('hour') <= 31 * 24 + 1);
  assert.ok(w.count('day') >= 40);
  const week = w.p.history('week'),
    full = week.points.at(-3);
  assert.ok(Math.abs(full.cpu - 0.2) < 1e-6, 'the hour’s average');
  assert.ok(Math.abs(full.cpuMost - 0.5) < 1e-6, 'and its most');
  assert.ok(week.points.every((p) => p.at >= week.from));
  assert.equal(week.diskAll, 100 * GB);
  assert.equal(w.p.history('century'), null);
  assert.equal(w.p.history('constructor'), null);
});

test('the first reading knows no processor, and one machine’s figures aren’t another’s', (t) => {
  const w = world(t);
  w.p.tick();
  assert.equal(w.p.history('day').points[0].cpu, null);
  w.p.keep('mac', { disk: 1, diskAll: 2, mem: 1, memAll: 2, cpu: 0.9 });
  assert.equal(w.p.history('day', SERVER).points.length, 1);
  assert.equal(w.p.history('day', 'mac').points[0].cpu, 0.9);
});

test('when the disk is full, from its pace', () => {
  const at = (days, gb) => ({ at: days * DAY, disk: gb * GB });
  assert.equal(untilFull([at(0, 1), at(2, 2)], 100 * GB), null, 'too early');
  assert.equal(Math.round(untilFull([at(0, 10), at(5, 15), at(10, 20)], 100 * GB) / DAY), 80);
  assert.equal(untilFull([at(0, 10), at(5, 10)], 100 * GB), Infinity);
  assert.equal(untilFull([at(0, 20), at(5, 10)], 100 * GB), Infinity);
  assert.equal(untilFull([], 100 * GB), null);
});

test('a nearly full disk is told once, again only after there was room, and later if nobody could be told', (t) => {
  const w = world(t);
  w.disk = 81 * GB;
  w.told = false;
  w.pass(5 * MIN);
  w.told = true;
  w.pass(5 * MIN);
  w.pass(5 * MIN);
  assert.equal(w.warned.length, 2);
  assert.deepEqual(w.warned[1], { used: 81 * GB, all: 100 * GB });
  w.make();
  w.pass(5 * MIN);
  assert.equal(w.warned.length, 2, 'also after a restart');
  w.disk = 78 * GB;
  w.pass(5 * MIN);
  w.disk = 82 * GB;
  w.pass(5 * MIN);
  assert.equal(w.warned.length, 2);
  w.disk = 70 * GB;
  w.pass(5 * MIN);
  w.disk = 82 * GB;
  w.pass(5 * MIN);
  assert.equal(w.warned.length, 3);
});

test('a release is a build seen for the first time', (t) => {
  const w = world(t);
  w.make({ build: 'a' });
  const first = w.at;
  w.at += HOUR;
  w.make({ build: 'a' });
  w.at += HOUR;
  w.make({ build: 'b' });
  assert.deepEqual(w.p.history('week').releases, [first, first + 2 * HOUR]);
});

test('what takes room adds up, by kind and by board, with nobody else’s names', async (t) => {
  const asked = [],
    w = world(t, {
      pieces: { url: 'http://127.0.0.1:1', token: 't' },
      fetchImpl: async (url, o) => {
        asked.push([url, o.headers['x-pieces-email']]);
        return Response.json({
          now: { n: 2, bytes: 300 },
          old: { n: 3, bytes: 700 },
          files: { n: 1, bytes: 5000 },
          each: [
            ['note1abc', 900],
            ['note2abc', 100],
          ],
          all: 9000,
        });
      },
    });
  const card = (id, more) => ({ id, app: 'made', x: 0, y: 0, w: 1, h: 1, ...more }),
    board = (email, id, name, panes) =>
      w.db
        .prepare('INSERT INTO desk_boards (email, id, name, layout, updated_at) VALUES (?, ?, ?, ?, 0)')
        .run(email, id, name, JSON.stringify({ panes, cables: [] }));
  board(FRAN, 'b1', 'Garden', [card('c1', { made: 'artwork1' }), card('c2', { app: 'note', piece: 'note1abc' })]);
  board(FRAN, 'b2', 'Kitchen', [card('c3', { made: 'artwork1' }), card('c4', { made: 'ownpiece' })]);
  board(FRIEND, 'b1', 'Secret plans', [card('c1')]);
  w.db
    .exec(`CREATE TABLE desk_made (email, id, version); CREATE TABLE desk_made_versions (email, id, n, code TEXT, ports TEXT); CREATE TABLE desk_pictures (id, email, card, size);
    INSERT INTO desk_made VALUES ('${FRAN}', 'artwork1', 2), ('${FRAN}', 'ownpiece', 1);
    INSERT INTO desk_made_versions VALUES ('${FRAN}', 'artwork1', 1, 'é', ''), ('${FRAN}', 'artwork1', 2, 'abcd', ''), ('${FRAN}', 'ownpiece', 1, 'abc', '');
    INSERT INTO desk_pictures VALUES (1, '${FRAN}', 'c1', 1000), (2, '${FRAN}', '', 50), (3, '${FRIEND}', 'c1', 2000);`);
  fs.mkdirSync(path.join(w.dir, 'trail'));
  fs.writeFileSync(path.join(w.dir, 'trail', 'x'), 'y'.repeat(40));
  fs.writeFileSync(path.join(w.dir, 'auth.db'), 'z'.repeat(20_000));
  const d = await w.p.details(),
    kind = (id) => d.kinds.find((k) => k.id === id),
    at = (x) => d.boards.find((b) => b.name === x || b.id === x)?.bytes;
  assert.deepEqual(asked, [['http://127.0.0.1:1/desk/sizes', FRAN]]);
  assert.deepEqual(
    [
      kind('pictures').n,
      kind('pictures').bytes,
      kind('cards').bytes,
      kind('card-versions').bytes,
      kind('note-versions').bytes,
      kind('log').bytes,
    ],
    [3, 3050, 7, 2, 700, 40],
  );
  assert.equal(d.total, 20_040 + 9000);
  assert.equal(
    d.kinds.reduce((n, k) => n + k.bytes, 0),
    d.total,
  );
  assert.equal(d.kinds.at(-1).id, 'rest');
  assert.equal(
    d.boards.reduce((n, b) => n + b.bytes, 0),
    d.total,
  );
  const own = (id) =>
    Buffer.byteLength(w.db.prepare('SELECT layout FROM desk_boards WHERE email = ? AND id = ?').get(FRAN, id).layout);
  assert.equal(at('Garden'), own('b1') + 1000 + 900);
  assert.equal(at('Kitchen'), own('b2') + 3);
  assert.equal(at('shared'), 6);
  assert.ok(at('others') > 2000);
  assert.ok(!JSON.stringify(d).includes('Secret'));
  await w.p.details();
  assert.equal(asked.length, 1, 'not asked again within a minute');
});

test('without the notes the rest still shows, and they’re asked again', async (t) => {
  let up = false;
  const w = world(t, {
    pieces: { url: 'http://127.0.0.1:1', token: 't' },
    fetchImpl: async () => {
      if (!up) throw new Error('down');
      return Response.json({
        now: { n: 1, bytes: 9 },
        old: { n: 0, bytes: 0 },
        files: { n: 0, bytes: 0 },
        each: [],
        all: 9,
      });
    },
  });
  assert.equal((await w.p.details()).missing, true);
  up = true;
  const d = await w.p.details();
  assert.equal(d.missing, false);
  assert.equal(d.kinds.find((k) => k.id === 'notes').bytes, 9);
});

test('the owner’s computers are there with their jobs, never what a job is', (t) => {
  const w = world(t, {
    clients: {
      present: () => [
        {
          id: 'm',
          name: 'Mac',
          on: true,
          line: [
            { name: 'Private model', began: 1 },
            { name: 'x', began: null },
            { name: 'x', began: null },
          ],
        },
      ],
      computers: () => [{ id: 'm', seenAt: 5 }],
    },
  });
  const { machines } = w.p.machines();
  assert.deepEqual(machines[1], { id: 'm', name: 'Mac', on: true, figures: null, jobs: 1, waiting: 2, seenAt: 5 });
  assert.equal(machines[0].id, SERVER);
  assert.equal(machines[0].ticks, undefined);
});

test('only the owner can ask', async (t) => {
  const make = ({ db, desk }) =>
    makePerformance({
      db,
      desk,
      dir: os.tmpdir(),
      owner: FRAN,
      read: () => ({ disk: 1, diskAll: 2, mem: 1, memAll: 2, ticks: { idle: 0, all: 0 } }),
    });
  const env = { ...POLICY_ENV, OWNER_EMAILS: FRAN, APP_HETU_EMAILS: `${FRAN},${FRIEND}` },
    fran = await bootAuth(t, { env, performance: make }),
    friend = await bootAuth(t, { env, dev: FRIEND, performance: make });
  const paths = ['', '/server/history?span=day', '/server'];
  for (const p of paths) assert.equal((await fran.call(`/desk/api/performance${p}`)).status, 401, 'signed out');
  for (const x of [fran, friend]) await x.call('/login?rd=/');
  for (const p of paths) {
    assert.equal((await fran.call(`/desk/api/performance${p}`)).status, 200);
    assert.equal((await friend.call(`/desk/api/performance${p}`)).status, 404);
  }
  for (const p of ['/server/history?span=x', '/mac', '/pc-00000000', '/pc-00000000/history', '/server/histor'])
    assert.equal((await fran.call(`/desk/api/performance${p}`)).status, 404);
  assert.equal(
    (await fran.call('/desk/api/performance', { method: 'POST', body: {}, headers: { origin: fran.base } })).status,
    404,
  );
});

test('the page’s words', () => {
  assert.deepEqual([0, 999, 1000, 9.96e6, 1.44e9, 999.6e6, 72e9].map(bytes), [
    '0 bytes',
    '999 bytes',
    '1 KB',
    '10 MB',
    '1.4 GB',
    '1 GB',
    '72 GB',
  ]);
  assert.equal(outOf(9.6e9, 74e9), '9.6 of 74 GB');
  assert.equal(outOf(5e6, 74e9), '5 MB of 74 GB');
  assert.deepEqual([null, 0, 0.004, 0.5].map(percent), ['–', '0%', 'under 1%', '50%']);
  assert.match(fullIn(null), /Too early/);
  assert.match(fullIn('never'), /more than ten years/);
  assert.match(fullIn(20 * DAY), /about 20 days/);
  assert.match(fullIn(0), /a day/);
  assert.match(fullIn(300 * DAY), /10 months/);
  assert.match(fullIn(1000 * DAY), /3 years/);
});

test('a line has gaps where nothing was measured, and what’s under it fits', () => {
  const r = { from: 0, to: 100, step: 10 };
  assert.equal(
    lineOf(
      [
        [0, 0],
        [10, 0.5],
        [50, 1],
        [60, null],
        [70, 2],
      ],
      r,
    ),
    'M0.00 100.00L10.00 50.00M50.00 0.00M70.00 0.00',
  );
  const to = new Date(2026, 11, 24, 13, 8).getTime();
  for (const [span, ms] of [
    ['day', DAY],
    ['week', 7 * DAY],
    ['month', 30 * DAY],
    ['year', 365 * DAY],
  ]) {
    const x = ticks(span, to - ms, to);
    assert.ok(x.length >= 5 && x.length <= 8, `${span} ${x.length}`);
    assert.ok(x.every(([n, words]) => n > 0 && n < 1 && words));
  }
});

test('a computer’s own figures: the owner’s only, one in 5 minutes, and nothing but the five numbers', (t) => {
  const mac = { id: 'pc-0000000a', email: FRAN },
    w = world(t, {
      clients: {
        present: () => [{ id: mac.id, name: 'Mac', on: true, line: [] }],
        computers: () => [{ id: mac.id, seenAt: 5 }],
      },
    });
  const good = { cpu: 0.25, mem: 10, memAll: 32, disk: 100, diskAll: 400 },
    on = () => w.p.machines().machines[1].figures;
  assert.equal(w.p.computer(mac.id), null);
  for (const bad of [
    null,
    [],
    {},
    { ...good, cpu: 2 },
    { ...good, cpu: '0.1' },
    { ...good, mem: 33 },
    { ...good, disk: -1 },
    { ...good, diskAll: 1e300 },
    { ...good, memAll: null },
  ])
    assert.equal(w.p.take(mac, bad).status, 400, JSON.stringify(bad));
  assert.equal(w.p.take({ id: 'pc-0000000b', email: FRIEND }, good).status, 404);
  assert.equal(w.count('point'), 0);
  assert.equal(w.p.take(mac, { ...good, window: 'Secret plans' }).status, 200);
  assert.deepEqual(on(), { ...good, at: w.at, fresh: true });
  assert.ok(!JSON.stringify(w.db.prepare('SELECT * FROM performance_points').all()).includes('Secret'));
  w.at += 2 * MIN;
  assert.equal(w.p.take(mac, good).status, 429);
  w.at += 3 * MIN;
  assert.equal(w.p.take(mac, { ...good, cpu: undefined, disk: 120 }).status, 200);
  assert.equal(on().cpu, null);
  const d = w.p.computer(mac.id);
  assert.equal(d.name, 'Mac');
  assert.equal(d.disk, 120);
  assert.equal(d.kinds, undefined);
  assert.deepEqual(
    w.p.history('day', mac.id).points.map((p) => p.disk),
    [100, 120],
  );
  assert.equal(w.p.history('day').points.length, 0);
  w.at += 20 * MIN;
  assert.equal(on().fresh, false, 'old ones aren’t from now');
  w.at += 3 * DAY;
  w.pass(5 * MIN);
  assert.equal(on().disk, 110, 'the hour is still there');
});

test('a paired computer can send figures, and nobody else', async (t) => {
  // makeClients needs the database that bootAuth opens, so it's filled in when that is there.
  const clients = {},
    make = ({ db, desk }) =>
      makePerformance({
        db,
        desk,
        clients: Object.assign(clients, makeClients({ db })),
        dir: os.tmpdir(),
        owner: FRAN,
        read: () => ({ disk: 1, diskAll: 2, mem: 1, memAll: 2, ticks: { idle: 0, all: 0 } }),
      });
  const a = await bootAuth(t, {
    env: { ...POLICY_ENV, OWNER_EMAILS: FRAN, APP_HETU_EMAILS: FRAN },
    performance: make,
    clients,
  });
  await a.call('/login?rd=/');
  const { code } = clients.code(FRAN);
  const post = (path, body, token) =>
    fetch(`${a.base}/desk/client/${path}`, {
      method: 'POST',
      body: JSON.stringify(body),
      headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    });
  const { id, token } = await (await post('pair', { contract: 1, code, name: 'Mac', abilities: ['model'] })).json(),
    figures = { cpu: 0.5, mem: 1, memAll: 2, disk: 3, diskAll: 4 };
  assert.equal((await post('figures', figures)).status, 401);
  assert.deepEqual(
    [(await post('figures', figures, token)).status, (await post('figures', figures, token)).status],
    [200, 429],
  );
  assert.equal((await (await a.call(`/desk/api/performance/${id}`)).json()).disk, 3);
  assert.equal((await (await a.call(`/desk/api/performance/${id}/history?span=day`)).json()).points.length, 1);
});

test('a graphics card’s figures: kept where a computer sends them, and only if they fit', (t) => {
  const w = world(t),
    clients = makeClients({ db: w.db, allowed: () => true }),
    row = { id: 'pc', email: FRAN },
    base = { mem: 1, memAll: 2, disk: 3, diskAll: 4, cpu: 0.5 };
  w.make({ clients });
  for (const bad of [
    { gpu: 2, gmem: 1, gmemAll: 2 },
    { gpu: 0.5 },
    { gpu: 0.5, gmem: 3, gmemAll: 2 },
    { gpu: 'x', gmem: 1, gmemAll: 2 },
  ])
    assert.equal(w.p.take(row, { ...base, ...bad }).status, 400, JSON.stringify(bad));
  assert.equal(w.p.take(row, { ...base, gpu: 0.4, gmem: 6 * GB, gmemAll: 24 * GB }).status, 200);
  w.at += 5 * MIN;
  assert.equal(w.p.take(row, { ...base, gpu: 0.8, gmem: 8 * GB, gmemAll: 24 * GB }).status, 200);
  w.at += 5 * MIN;
  assert.equal(w.p.take(row, base).status, 200, 'a reading without the card');
  const day = w.p.history('day', 'pc'),
    hour = w.p.history('week', 'pc').points[0];
  assert.deepEqual(
    day.points.map((p) => p.gpu),
    [0.4, 0.8, undefined],
  );
  assert.equal(day.gmemAll, 24 * GB);
  assert.ok(Math.abs(hour.gpu - 0.6) < 1e-9 && hour.gpuMost === 0.8 && hour.gmemMost === 8 * GB);
  w.p.tick();
  assert.equal(w.p.history('day').gmemAll, null, 'the server has none');
});

test('what was kept before there were graphics cards stays', (t) => {
  const w = world(t);
  w.db
    .exec(`DROP TABLE performance_points; CREATE TABLE performance_points (machine TEXT NOT NULL, step TEXT NOT NULL, at INTEGER NOT NULL, disk REAL NOT NULL, disk_all REAL NOT NULL,
      mem REAL NOT NULL, mem_all REAL NOT NULL, cpu REAL, mem_most REAL NOT NULL, cpu_most REAL, PRIMARY KEY (machine, step, at)) WITHOUT ROWID`);
  w.db.prepare("INSERT INTO performance_points VALUES ('mac', 'point', ?, 1, 2, 1, 2, 0.5, 1, 0.5)").run(w.at);
  w.make();
  w.make();
  assert.equal(w.p.history('day', 'mac').points[0].cpu, 0.5);
  w.pass(5 * MIN);
  assert.equal(w.p.history('day').points.length, 1);
});
