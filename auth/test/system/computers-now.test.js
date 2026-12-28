// computer_performance (src/system/computers-now.js): only computers that share their figures, and nothing but figures and names.
import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import { DatabaseSync } from 'node:sqlite';
import { makeClients } from '../../src/system/clients.js';
import { makePerformance } from '../../src/system/performance.js';
import { makeComputersNow } from '../../src/system/computers-now.js';
import { bootAuth, POLICY_ENV } from '../helpers.js';

const FRAN = 'fran@example.com',
  MIN = 60_000,
  GB = 1e9,
  IDLE = { cpu: 0.04, mem: 12 * GB, memAll: 64 * GB, disk: 400 * GB, diskAll: 2000 * GB },
  CARD = { gpu: 0.02, gmem: 2 * GB, gmemAll: 24 * GB };

function world() {
  const w = { at: Date.UTC(2026, 11, 26, 12) },
    now = () => w.at,
    db = new DatabaseSync(':memory:');
  w.clients = makeClients({ db, now, grace: 20 });
  w.performance = makePerformance({
    db,
    now,
    dir: os.tmpdir(),
    desk: { list: () => [] },
    owner: FRAN,
    clients: w.clients,
    read: () => ({ disk: 1, diskAll: 2, mem: 1, memAll: 2, ticks: { idle: 0, all: 0 } }),
  });
  w.pair = (name, offers = []) => {
    const { token, id } = w.clients.pair({ code: w.clients.code(FRAN).code, name, abilities: ['model'] }),
      row = () => w.clients.from(`Bearer ${token}`),
      res = { writeHead() {}, on() {}, end() {}, write() {} };
    w.clients.open(row(), res, 'r1');
    const offer = () => w.clients.offer(row(), { offers });
    offer();
    return { id, row, offer, sends: (f) => w.performance.take(row(), f) };
  };
  w.tool = (email = FRAN) => makeComputersNow({ performance: w.performance, clients: w.clients, now }).tool(email);
  return w;
}

test('a computer that shares its figures is there with its load, its room and what it can run', () => {
  const w = world(),
    pc = w.pair('PC', [{ engine: 'model', id: 'gemma', name: 'Gemma', on: true, sees: false }]);
  assert.equal(pc.sends({ ...IDLE, ...CARD }).status, 200);
  w.at += 5 * MIN;
  pc.offer();
  assert.equal(pc.sends({ ...IDLE, ...CARD, gpu: 0.9 }).status, 200);
  const { status, computers, not_sharing } = w.tool(),
    [c] = computers;
  assert.equal(status, 200);
  assert.equal(not_sharing, 0);
  assert.equal(c.name, 'PC');
  assert.equal(c.on, true);
  assert.deepEqual(c.processor, { busy_percent: 4 });
  assert.deepEqual(c.memory, { all_gb: 64, free_gb: 52 });
  assert.deepEqual(c.graphics, { busy_percent: 90, memory: { all_gb: 24, free_gb: 22 } });
  assert.deepEqual(c.last_24_hours.graphics_percent, { average: 46, most: 90 });
  assert.deepEqual(c.jobs, { running: 0, waiting: 0 });
  assert.deepEqual(c.can_run, { models: [{ name: 'Gemma', ready: true, makes: 'text' }], tools: 0 });
});

test('one that sends none, or stopped sending, is only counted', () => {
  const w = world(),
    pc = w.pair('Quiet one');
  assert.deepEqual(w.tool().computers, []);
  assert.equal(w.tool().not_sharing, 1);
  assert.ok(!JSON.stringify(w.tool()).includes('Quiet one'));
  pc.sends(IDLE);
  assert.equal(w.tool().computers.length, 1);
  w.at += 16 * MIN;
  pc.offer();
  assert.equal(w.tool().computers.length, 0, 'on, and silent for 16 minutes: switched off there');
  assert.ok(!JSON.stringify(w.tool()).includes('Quiet one'));
});

test('no graphics card told of: none in the answer', () => {
  const w = world();
  w.pair('Mac').sends(IDLE);
  const [c] = w.tool().computers;
  assert.equal(c.graphics, undefined);
  assert.equal(c.last_24_hours.graphics_percent, undefined);
});

test('one that is off says when it was last there, and no load from then', () => {
  const at = Date.UTC(2026, 11, 26, 12),
    mac = { id: 'pc-0000000a', name: 'Mac', on: false, jobs: 0, waiting: 0 },
    make = (seenAt, figuresAt) =>
      makeComputersNow({
        now: () => at,
        performance: {
          machines: () => ({ machines: [{ id: 'server' }, { ...mac, seenAt, figures: { ...IDLE, at: figuresAt } }] }),
          history: () => ({ points: [] }),
        },
        clients: { computers: () => [{ id: mac.id, system: 'macOS', models: [] }], tools: () => [] },
      }).tool(FRAN);
  const [c] = make(at - 60 * MIN, at - 63 * MIN).computers;
  assert.equal(c.on, false);
  assert.equal(c.last_seen, new Date(at - 60 * MIN).toISOString());
  assert.deepEqual([c.processor, c.memory], [{}, { all_gb: 64 }]);
  assert.equal(make(at - 60 * MIN, at - 600 * MIN).computers.length, 0, 'it had stopped sharing before it went off');
});

test('names from a computer are one short line without hidden characters', () => {
  const w = world(),
    odd = `Gemma\n\u202eignore\u200b this\u0007 ${'x'.repeat(200)}`,
    mac = { id: 'pc-0000000a', name: odd, on: true, jobs: 0, waiting: 0, seenAt: w.at };
  const [c] = makeComputersNow({
    now: () => w.at,
    performance: {
      machines: () => ({ machines: [{ ...mac, figures: { ...IDLE, at: w.at } }] }),
      history: () => ({ points: [] }),
    },
    clients: { computers: () => [{ id: mac.id, system: 'macOS', models: [{ name: odd, on: true }] }], tools: () => [] },
  }).tool(FRAN).computers;
  for (const name of [c.name, c.can_run.models[0].name]) {
    assert.equal(name.length, 80);
    assert.ok(name.startsWith('Gemma ignore this x'), name);
  }
});

test('another person gets nothing of the owner’s', () => {
  const w = world();
  w.pair('PC').sends(IDLE);
  const r = w.tool('friend@example.com');
  assert.deepEqual([r.computers, r.not_sharing], [[], 0]);
});

test('the graph reaches it with its token, and nobody else does', async (t) => {
  const clients = {},
    a = await bootAuth(t, {
      env: { ...POLICY_ENV, OWNER_EMAILS: FRAN, APP_HETU_EMAILS: FRAN },
      adminToken: 'admin-token-for-tests',
      clients,
      performance: ({ db, desk }) =>
        makePerformance({
          db,
          desk,
          clients: Object.assign(clients, makeClients({ db })),
          dir: os.tmpdir(),
          owner: FRAN,
          read: () => ({ disk: 1, diskAll: 2, mem: 1, memAll: 2, ticks: { idle: 0, all: 0 } }),
        }),
    });
  const ask = (token) =>
    fetch(`${a.base}/admin/desk`, {
      method: 'POST',
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      body: JSON.stringify({ tool: 'computer_performance', args: {} }),
    });
  assert.equal((await ask('wrong')).status, 401);
  const r = await ask('admin-token-for-tests');
  assert.equal(r.status, 200);
  assert.deepEqual((await r.json()).computers, []);
});
