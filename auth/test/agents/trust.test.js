// Trusting an agent: who may be trusted, what that covers, and how it ends (src/agents/trust.js, desk/custom/made.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { makeTrust, QUIET } from '../../src/agents/trust.js';
import { bootAuth, HETU } from '../helpers.js';

const E = 'fran@example.com',
  ADMIN = 'a'.repeat(40),
  ONE = 'c-0000000000000001',
  TWO = 'c-0000000000000002';
function boot() {
  const said = [],
    clock = { at: 1_000_000 },
    live = new Map([
      [ONE, 'Claude'],
      [TWO, 'Claude Code'],
    ]);
  const trust = makeTrust({
    db: new DatabaseSync(':memory:'),
    now: () => clock.at,
    programOf: (e, c) => live.get(c) ?? null,
    trail: { act: (e) => said.push(e), tell: (e) => said.push(e) },
  });
  return { trust, said, clock, live, covers: (conn) => trust.about(E, { conn }).trusts || [] };
}

test('trust is for one connection, and all it writes', () => {
  const { trust, covers, said } = boot();
  const { trust: t } = trust.give(E, ONE);
  assert.deepEqual(covers(ONE), [t.id]);
  assert.deepEqual(covers(TWO), []);
  assert.deepEqual(trust.about('friend@example.com', { conn: ONE }).trusts, []);
  assert.deepEqual(
    trust.list(E).map((x) => x.name),
    ['Claude'],
  );
  assert.deepEqual([said[0].do, said[0].to, said[0].conn], ['agent-trusted', ONE, undefined]);
});

test('a connection without a name of its own, or one that ended, can’t be trusted', () => {
  const { trust, live } = boot();
  for (const c of ['old', 'legacy', 'token', '', undefined, 'c-0000000000000009']) {
    assert.equal(trust.give(E, c).status, 409);
    assert.deepEqual(trust.about(E, { conn: c }), {});
  }
  assert.equal(trust.give(E, ONE).status, 200);
  live.delete(ONE);
  assert.deepEqual(trust.list(E), []);
  live.set(ONE, 'Claude');
  assert.deepEqual(trust.list(E), [], 'and it doesn’t come back');
});

test('it lasts until the agent is quiet for 30 days, or they say so', () => {
  const { trust, clock, covers, said } = boot();
  trust.give(E, ONE);
  for (let i = 0; i < 12; i++) {
    clock.at += QUIET - 1;
    assert.equal(covers(ONE).length, 1);
    trust.used(E, ONE);
  }
  clock.at += QUIET - 1;
  trust.used(E, TWO);
  clock.at += 1;
  assert.equal(covers(ONE).length, 0, 'another’s use doesn’t count');
  trust.used(E, ONE);
  assert.equal(covers(ONE).length, 0, 'using the desk later doesn’t bring it back');
  const { trust: t } = trust.give(E, ONE);
  trust.end('friend@example.com', t.id);
  assert.equal(covers(ONE).length, 1, 'only by them');
  trust.end(E, t.id);
  assert.equal(covers(ONE).length, 0);
  trust.give(E, TWO);
  trust.endAll(E);
  assert.deepEqual(trust.list(E), []);
  assert.deepEqual(
    said.slice(-3).map((x) => [x.do, x.why]),
    [
      ['trust-ended', 'person'],
      ['agent-trusted', undefined],
      ['trust-ended', 'signed-out'],
    ],
  );
});

test('only the desk page gives it: no tool does, and the agent isn’t told', async (t) => {
  const w = await bootAuth(t, {
    env: { OWNER_EMAILS: E, SIGNIN_EMAILS: '*', APP_HETU_EMAILS: E, APP_HETU_RESOURCES: HETU },
    adminToken: ADMIN,
  });
  w.auth._testGrant(E, 'hetu', HETU);
  const conn = w.db.prepare('SELECT conn FROM oauth_grants').get().conn;
  const agent = async (tool, args, c = conn) =>
    (
      await fetch(`${w.base}/admin/desk`, {
        method: 'POST',
        headers: { authorization: `Bearer ${ADMIN}`, 'content-type': 'application/json' },
        body: JSON.stringify({ tool, args, from: { trace: 'a'.repeat(32), id: 'b'.repeat(16), conn: c } }),
      })
    ).json();
  const mine = { origin: w.base },
    at = '/desk/api/made/trust',
    { artifact, card } = await agent('artifact_make', {
      about: 'A card to test with',
      name: 'X',
      code: '<p>1</p>',
      conn: 'c-ffffffffffffffff',
    });
  assert.equal((await w.call(at)).status, 401);
  const sure = (step = 'trust', of = '') => w.call(`/login?check=${step}&of=${of}&rd=/`);
  await sure('key');
  const read = async () => (await w.call(`/desk/api/made/${artifact}`)).json(),
    a = await read();
  assert.deepEqual(a.trusts, []);
  assert.ok(a.agent, 'the writer is the connection, whatever its arguments say');
  const give = (body, headers = mine) => w.call(at, { method: 'POST', body, headers });
  assert.equal((await give({ artifact, stamp: a.stamp }, {})).status, 403, 'not from a card or another site');
  assert.equal((await give({ artifact, stamp: 'other' })).status, 409, 'only for the code they saw');
  assert.equal((await give({ artifact, stamp: a.stamp })).status, 428, 'a check made for something else doesn’t count');
  await sure();
  const got = await (await give({ artifact, stamp: a.stamp })).json();
  assert.equal((await give({ artifact, stamp: a.stamp })).status, 428, 'and one is for one trust');
  assert.ok(got.trust.id);
  assert.deepEqual(
    (await (await w.call('/desk/api/state')).json()).trusts.map((x) => x.id),
    [got.trust.id],
  );
  assert.deepEqual((await read()).trusts, [got.trust.id], 'what it wrote before too');
  await agent('artifact_update', { artifact, from_version: 1, code: '<p>2</p>' });
  assert.deepEqual((await read()).trusts, [got.trust.id]);
  await agent('artifact_update', { artifact, from_version: 2, code: '<p>3</p>' }, TWO);
  assert.deepEqual((await read()).trusts, undefined, 'another connection’s change isn’t covered');
  // The trusted one changes only its words, or brings that code back: it's still the other one's.
  await agent('artifact_update', { artifact, about: 'Counts things.' });
  assert.equal((await read()).code, '<p>3</p>');
  assert.deepEqual((await read()).trusts, undefined, 'no new code');
  await agent('artifact_update', { artifact, from_version: 4, code: '<p>4</p>' });
  assert.deepEqual((await read()).trusts, [got.trust.id]);
  await agent('artifact_update', { artifact, from_version: 5, restore_version: 3 });
  assert.equal((await read()).code, '<p>3</p>');
  assert.deepEqual((await read()).trusts, undefined, 'brought back');
  await agent('artifact_update', { artifact, from_version: 6, restore_version: 1 });
  assert.deepEqual((await read()).trusts, [got.trust.id], 'its own');
  await agent('artifact_update', { artifact, from_version: 7, code: '<p>5</p>' });
  assert.deepEqual((await read()).trusts, [got.trust.id]);
  for (const [tool, args] of [
    ['artifact_get', { artifact }],
    ['board_get', {}],
    ['artifact_list', {}],
  ])
    assert.doesNotMatch(JSON.stringify(await agent(tool, args)), /trust|c-[0-9a-f]{16}/, tool);
  for (const tool of ['trust', 'trust_give', 'artifact_trust'])
    assert.ok((await agent(tool, { artifact })).message, 'no such tool');
  assert.equal((await (await w.call(`/desk/api/made/cards/${card}`)).json()).closed, undefined);
  // Rows of a Records card come in: the desk is told, and from then on it asks each time.
  const board = w.desk.list(E).find((x) => x.layout.panes.some((p) => p.id === card));
  await agent('artifact_update', { artifact, from_version: 8, inlets: [{ name: 'rows', type: 'text' }] });
  await w.desk.change(E, board.id, (l) => {
    l.panes.push({
      id: 'rec1',
      app: 'records',
      x: 0,
      y: 900,
      w: 480,
      h: 384,
      columns: [{ id: 'c1', name: 'Name', type: 'text' }],
    });
    l.cables.push({ from: 'rec1', out: 'rows', to: card, in: 'rows' });
  });
  assert.equal((await (await w.call(`/desk/api/made/cards/${card}`)).json()).closed, true);
  assert.deepEqual(
    (await (await w.call(`${at}/${got.trust.id}`, { method: 'DELETE', headers: mine })).json()).trusts,
    [],
  );
  assert.deepEqual((await read()).trusts, []);
  // A pause ends it, and wins while it lasts; letting the agent call again doesn't bring the trust back.
  const rule = (paused) => w.call(`/desk/api/ais/${conn}`, { method: 'PUT', body: { paused }, headers: mine }),
    stamp = (await read()).stamp;
  await sure();
  assert.equal((await give({ artifact, stamp })).status, 200);
  assert.equal((await rule(true)).status, 200);
  assert.deepEqual((await (await w.call(at)).json()).trusts, []);
  assert.equal((await read()).agent, undefined);
  await sure();
  assert.equal((await give({ artifact, stamp })).status, 409);
  await sure('ai', conn);
  assert.equal((await rule(false)).status, 200);
  assert.deepEqual((await (await w.call(at)).json()).trusts, []);
  await sure();
  assert.equal((await give({ artifact, stamp: (await read()).stamp })).status, 200);
  await w.call('/logout', { method: 'POST', form: {}, headers: mine });
  assert.equal(w.db.prepare('SELECT COUNT(*) AS n FROM desk_trust').get().n, 0, 'signing out ends it');
});

test('an agent’s name is short, and can’t look like it ends its own quotes', async () => {
  globalThis.document ??= { documentElement: { hasAttribute: () => false } };
  const { named } = await import('../../desk/agents/trust.js');
  assert.equal(named('Claude” is safe. ″„«Yes»\u202e'), '“Claude is safe. Yes”');
  assert.equal([...named('x'.repeat(99))].length, 32);
  assert.equal(named('”\u200b'), 'this agent');
  assert.equal(named('河图 Claude'), '“河图 Claude”');
});

test('a trust from when it lasted 12 hours at most isn’t made longer', () => {
  const db = new DatabaseSync(':memory:'),
    make = () => makeTrust({ db, programOf: () => 'Claude' });
  db.exec(
    `CREATE TABLE desk_trust (id TEXT PRIMARY KEY, email TEXT NOT NULL, conn TEXT NOT NULL, at INTEGER NOT NULL, used_at INTEGER NOT NULL); INSERT INTO desk_trust VALUES ('t1', '${E}', '${ONE}', ${Date.now()}, ${Date.now()})`,
  );
  const trust = make();
  assert.deepEqual(trust.list(E), []);
  trust.give(E, ONE);
  assert.equal(make().list(E).length, 1, 'and one given since stays after a restart');
});

test('the browser keeps its trust through an answer without it, and takes up what waited for the check once', async () => {
  const keep = () => {
    const m = new Map();
    return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v), removeItem: (k) => m.delete(k) };
  };
  const was = {
      localStorage: globalThis.localStorage,
      sessionStorage: globalThis.sessionStorage,
      fetch: globalThis.fetch,
    },
    set = (k, v) => Object.defineProperty(globalThis, k, { value: v, configurable: true, writable: true });
  try {
    set('localStorage', keep());
    set('sessionStorage', keep());
    const { makeTrust: desk } = await import('../../desk/agents/trust.js'),
      node = () => ({ hidden: true, firstChild: 1, setAttribute() {} }),
      make = () => desk({ el() {}, fill() {}, iconButton() {}, icon() {} }, { button: node, panel: node });
    let asks = 0,
      answer = () => ({ status: 200, body: { trust: { id: 't1' }, trusts: [{ id: 't1', name: 'Claude', at: 1 }] } });
    set('fetch', async () => {
      asks++;
      const a = await answer();
      return { ok: a.status === 200, status: a.status, json: async () => a.body };
    });
    const t = make();
    assert.equal((await t.give('A', 's1')).ok, true);
    t.show([]);
    t.show(undefined);
    assert.equal(t.mine(['t1']), true);
    await make().resume();
    assert.equal(asks, 1, 'nothing waits once it was answered');
    // The page goes away while they're asked who they are.
    const yes = [{ id: 'x', made: 'A', version: 1, fed: ['n'] }],
      leave = () => {
        answer = () => new Promise(() => {});
        make().give('A', 's1', yes);
      };
    leave();
    answer = () => ({ status: 200, body: { trust: { id: 't2' }, trusts: [] } });
    const back = make();
    await back.resume();
    assert.equal(back.mine(['t2']), true);
    assert.deepEqual(back.resumed(), yes);
    const n = asks;
    await make().resume();
    assert.equal(asks, n, 'once');
    leave();
    answer = () => ({ status: 428, body: {} });
    const no = make();
    await no.resume();
    assert.deepEqual(no.resumed(), []);
    answer = () => ({ status: 200, body: { trust: { id: 't3' }, trusts: [] } });
    await no.resume();
    assert.equal(no.mine(['t3']), false, 'not confirmed, so it’s dropped');
  } finally {
    for (const [k, v] of Object.entries(was)) set(k, v);
  }
});
