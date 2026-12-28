// How much of the AI plans is used (src/system/plan-use.js): what a computer may say, who sees it, and when it's too old to be shown as now.
import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { makeClients } from '../../src/system/clients.js';
import { makePlanUse } from '../../src/system/plan-use.js';
import { bootAuth, POLICY_ENV } from '../helpers.js';

const FRAN = 'fran@example.com',
  MIN = 60_000,
  HOUR = 60 * MIN,
  START = Date.UTC(2026, 11, 28, 12);
const after = (ms) => Math.floor((START + ms) / 1000);
const claude = (over = {}) => ({
  maker: 'claude',
  name: 'Claude',
  tier: 'Max',
  limits: [
    { name: '5 hours', used: 0.62, resets: after(2 * HOUR) },
    { name: 'Week', used: 0.87, resets: after(70 * HOUR) },
  ],
  ...over,
});
const other = { maker: 'some-other', name: 'Another AI', limits: [{ name: 'Month', used: 0.1 }] };

function world() {
  const w = { at: START },
    now = () => w.at,
    db = new DatabaseSync(':memory:'),
    clients = makeClients({ db, now });
  w.use = makePlanUse({ db, owner: FRAN, clients, now });
  w.pair = (name, email = FRAN) => {
    const { token } = clients.pair({ code: clients.code(email).code, name, abilities: ['model'] });
    return (...plans) => w.use.take(clients.from(`Bearer ${token}`), { plans }).status;
  };
  w.rows = () => db.prepare('SELECT count(*) AS n FROM desk_plan_use').get().n;
  return w;
}

test('any maker’s plan is shown as it was named, and only to the owner', () => {
  const w = world(),
    mac = w.pair('Mac');
  assert.deepEqual(w.use.shown(FRAN), { plans: [], can: true });
  assert.equal(mac(claude(), other), 200);
  const [a, c] = w.use.list(FRAN);
  assert.deepEqual(
    [a.name, a.tier, a.limits],
    ['Another AI', '', [{ name: 'Month', used: 0.1, resets: null, again: false }]],
  );
  assert.deepEqual([c.name, c.tier, c.from, c.late], ['Claude', 'Max', 'Mac', false]);
  assert.deepEqual(w.use.shown('friend@example.com'), { plans: [], can: false });
  assert.equal(w.pair('Theirs', 'friend@example.com')(claude()), 404);
});

test('what doesn’t fit is refused whole, and so is one too often', () => {
  const w = world(),
    mac = w.pair('Mac'),
    limit = (l) => claude({ limits: [{ name: 'Week', used: 0.5, ...l }] });
  for (const bad of [
    claude({ maker: 'No Such' }),
    claude({ name: '  ' }),
    claude({ limits: [] }),
    limit({ used: 1.2 }),
    limit({ used: '0.5' }),
    limit({ resets: -1 }),
    limit({ name: '\u200b' }),
    null,
  ])
    assert.equal(mac(other, bad), 400, JSON.stringify(bad));
  assert.deepEqual(w.use.list(FRAN), []);
  assert.deepEqual([mac(claude()), mac(claude())], [200, 429]);
  w.at += MIN;
  assert.equal(mac(claude({ name: `Claude\n\u202e${'x'.repeat(90)}` })), 200);
  const { name } = w.use.list(FRAN)[0];
  assert.ok(name.length === 40 && name.startsWith('Claude x'), name);
});

test('two computers with the same plan make one, the newer; other accounts stay apart', () => {
  const w = world(),
    mac = w.pair('Mac'),
    pc = w.pair('PC');
  mac(claude());
  w.at += 2 * MIN;
  pc(claude({ limits: [{ name: '5 hours', used: 0.7, resets: after(2 * HOUR + MIN) }] }));
  assert.deepEqual(
    w.use.list(FRAN).map((p) => [p.from, p.limits[0].used]),
    [['PC', 0.7]],
  );
  w.at += 2 * MIN;
  pc(claude({ limits: [{ name: '5 hours', used: 0.7, resets: after(4 * HOUR) }] }));
  assert.equal(w.use.list(FRAN).length, 2);
});

test('an old reading says so, a limit that started again has no figure, and after a day it’s gone', () => {
  const w = world();
  w.pair('Mac')(claude());
  w.at += 26 * MIN;
  assert.equal(w.use.list(FRAN)[0].late, true);
  w.at = START + 3 * HOUR;
  const [p] = w.use.list(FRAN);
  assert.deepEqual(
    p.limits.map((l) => [l.used, l.again]),
    [
      [null, true],
      [0.87, false],
    ],
  );
  const [said] = w.use.tool(FRAN).plans;
  assert.deepEqual(said.limits[0], { name: '5 hours', started_again_since: true });
  assert.equal(said.limits[1].used_percent, 87);
  w.at = START + 24 * HOUR;
  assert.deepEqual(w.use.list(FRAN), []);
  w.at++;
  w.use.tidy();
  assert.equal(w.rows(), 0, 'and not only out of sight');
});

test('one that can’t say now keeps the last reading, and switched off it’s forgotten at once', () => {
  const w = world(),
    mac = w.pair('Mac');
  mac(claude(), other);
  w.at += 10 * MIN;
  assert.equal(mac(claude({ limits: null })), 200);
  assert.deepEqual(
    w.use.list(FRAN).map((p) => p.name),
    ['Claude'],
    'the other’s program is gone from there',
  );
  assert.equal(mac(), 200, 'also right after another');
  assert.deepEqual(w.use.list(FRAN), []);
  assert.match(w.use.tool(FRAN).next, /Show my AI plans in Hetu/);
});

test('a paired computer sends it, the owner’s desk and the graph read it, and nobody else', async (t) => {
  // makeClients needs the database that bootAuth opens, so both are filled in when that is there.
  const clients = {},
    planUse = {},
    a = await bootAuth(t, {
      env: { ...POLICY_ENV, OWNER_EMAILS: FRAN, APP_HETU_EMAILS: FRAN },
      adminToken: 'admin-token-for-tests',
      clients,
      planUse,
      performance: ({ db }) => {
        Object.assign(clients, makeClients({ db }));
        Object.assign(planUse, makePlanUse({ db, clients, owner: FRAN }));
        return null;
      },
    });
  const post = (path, body, token) =>
    fetch(`${a.base}${path}`, {
      method: 'POST',
      body: JSON.stringify(body),
      headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    });
  assert.notEqual((await fetch(`${a.base}/desk/api/plan-use`, { redirect: 'manual' })).status, 200);
  await a.call('/login?rd=/');
  const { token } = clients.pair({ code: clients.code(FRAN).code, name: 'Mac', abilities: ['model'] });
  assert.equal((await post('/desk/client/plans', { plans: [other] })).status, 401);
  assert.equal((await post('/desk/client/plans', { plans: [other] }, token)).status, 200);
  assert.equal((await (await a.call('/desk/api/plan-use')).json()).plans[0].name, 'Another AI');
  const ask = (key) => post('/admin/desk', { tool: 'plan_usage', args: {} }, key);
  assert.equal((await ask('wrong')).status, 401);
  assert.equal((await (await ask('admin-token-for-tests')).json()).plans[0].limits[0].used_percent, 10);
});
