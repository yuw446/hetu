// What an AI asks for that lets someone in (src/people/asked.js): it waits for Fran's own yes, and that needs a fresh check.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { makeAsked } from '../../src/people/asked.js';
import { bootAuth, POLICY_ENV, ERB, GRAPH } from '../helpers.js';

const FRAN = 'fran@example.com',
  ANA = 'ana@example.com',
  DAY = 24 * 3600_000,
  ADMIN = 'a'.repeat(40);

function world() {
  const w = { t: 1_800_000_000_000, log: [], told: 0, gone: new Set(), blocked: new Set() };
  const trail = {
    act: (e) => {
      if (w.full) throw new Error('full');
      w.log.push(e);
    },
    tell: (e) => w.log.push(e),
  };
  w.asked = makeAsked({
    db: new DatabaseSync(':memory:'),
    trail,
    now: () => w.t,
    told: () => {
      w.told++;
    },
    there: (_, conn) => !w.gone.has(conn),
    can: (kind, f) =>
      kind === 'unblock'
        ? { ok: w.blocked.has(f.email), why: 'not cut off' }
        : { ok: f.app === 'erb', why: 'not shared' },
  });
  w.ask = (email, more = {}, conn = 'c-1') => w.asked.ask(FRAN, 'invite', { app: 'erb', email, ...more }, conn);
  w.waits = () => w.asked.list(FRAN).map((r) => r.email);
  return w;
}

test('asking waits, is written down, and asking again changes nothing', () => {
  const w = world();
  assert.match(
    w.ask(' Ana@Example.com').message,
    /^Nothing has changed yet: inviting ana@example\.com to erb waits for Fran/,
  );
  assert.deepEqual([w.log[0].do, w.log[0].whom, w.log[0].conn], ['asked-to-let-in', ANA, 'c-1']);
  assert.equal(w.told, 1);
  const [was] = w.asked.list(FRAN);
  assert.match(
    w.ask(ANA, { can_invite: '1' }, 'c-2').message,
    /waits for Fran already, without letting them invite others, and that wasn’t changed/,
  );
  assert.deepEqual(w.asked.list(FRAN), [was]);
  assert.deepEqual(w.asked.list('ben@example.com'), []);
  assert.equal(w.asked.get('ben@example.com', was.id), null);
  assert.equal(w.asked.refuse('ben@example.com', was.id), false);
  assert.equal(w.asked.refuse(FRAN, was.id), true);
  assert.deepEqual(w.waits(), []);
  assert.equal(w.log.at(-1).do, 'not-let-in');
});

test('what couldn’t be done, or doesn’t read as what it is, never gets to them', () => {
  const w = world();
  for (const e of ['аna@example.com', 'ana\u202e@example.com', 'ana @example.com', '', 'x'.repeat(260)])
    assert.equal(w.ask(e).status, 400, e);
  assert.equal(w.ask(ANA, { app: 'hetu' }).status, 400);
  assert.equal(w.asked.ask(FRAN, 'unblock', { email: ANA }).status, 400);
  assert.equal(w.asked.ask(null, 'invite', { app: 'erb', email: ANA }).status, 401);
  w.full = true;
  assert.throws(() => w.ask(ANA));
  assert.deepEqual(w.waits(), [], 'nor does what couldn’t be written down');
});

test('10 at most, for 3 days, and they go with their AI, its pause, or a cut-off', () => {
  const w = world();
  for (let i = 0; i < 10; i++) assert.equal(w.ask(`p${i}@example.com`, {}, i < 5 ? 'c-1' : 'c-2').status, 200);
  assert.equal(w.ask(ANA).status, 429);
  w.gone.add('c-1');
  assert.equal(w.waits().length, 5);
  assert.equal(w.ask(ANA, {}, 'c-3').status, 200, 'those of an AI that’s gone make room');
  w.gone.clear();
  assert.equal(w.waits().length, 6, 'and don’t come back');
  w.asked.stopFor(FRAN, 'c-2');
  assert.deepEqual(w.waits(), [ANA]);
  w.asked.forget(ANA, ['invento']);
  assert.deepEqual(w.waits(), [ANA]);
  w.asked.forget(ANA, ['erb']);
  assert.deepEqual(w.waits(), []);
  w.ask(ANA);
  w.t += 3 * DAY;
  assert.deepEqual(w.waits(), []);
  assert.equal(w.ask(ANA).waiting, true, 'and it can be asked again');
});

test('their no lasts a day whoever asks, and three in a row silence that AI until they let it ask again', () => {
  const w = world(),
    no = (email, conn) => {
      assert.equal(w.ask(email, {}, conn).status, 200, email);
      w.asked.refuse(FRAN, w.asked.list(FRAN).at(-1).id);
    };
  no(ANA);
  assert.match(w.ask(ANA).message, /^Fran said no to this/);
  assert.equal(w.ask(ANA, {}, 'c-2').status, 403, 'nor by another');
  w.t += DAY;
  assert.equal(w.ask(ANA).status, 200);
  w.asked.taken(FRAN, w.asked.list(FRAN)[0].id);
  no('b1@example.com');
  no('b2@example.com');
  assert.deepEqual(w.asked.quiet(FRAN), [], 'a yes starts the count again');
  no('b3@example.com');
  assert.deepEqual(w.asked.quiet(FRAN), ['c-1']);
  assert.match(w.ask('b4@example.com').message, /3 times in a row/);
  assert.equal(w.ask('b4@example.com', {}, 'c-2').status, 200, 'another AI may');
  assert.equal(w.asked.hear(FRAN, 'c-2'), false);
  assert.equal(w.asked.hear(FRAN, 'c-1'), true);
  assert.equal(w.log.at(-1).do, 'may-ask-again');
  assert.equal(w.ask('b5@example.com').status, 200);
});

async function desk(t) {
  const env = {
      ...POLICY_ENV,
      OWNER_EMAILS: FRAN,
      APP_ERB_EMAILS: FRAN,
      APP_ERB_RESOURCES: ERB,
      APP_ERB_HOSTS: 'erb.home.test',
      APP_ERB_SHARE: 'tree',
    },
    log = [];
  const trail = {
    act: (e) => {
      log.push(e);
      return 'x';
    },
    tell: (e) => {
      log.push(e);
      return 'x';
    },
    look: () => 'x',
    refused: (why) => log.push({ do: 'refused', why }),
    around: (e, go) => {
      log.push(e);
      return go();
    },
  };
  const w = await bootAuth(t, { env, adminToken: ADMIN, trail });
  await w.call('/login?rd=/');
  w.auth._testGrant(FRAN, 'hetu', GRAPH);
  const conn = w.auth.connections(FRAN)[0].conn,
    from = { trace: 'a'.repeat(32), id: 'b'.repeat(16), conn };
  const tool = async (path, body) =>
    (
      await fetch(w.base + path, {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${ADMIN}` },
        body: JSON.stringify({ ...body, from }),
      })
    ).json();
  const press = (body) => w.call('/desk/api/ais/asked', { method: 'POST', body, headers: { origin: w.base } }),
    people = () => w.auth.admin.people('erb').people.map((p) => p.email);
  return { ...w, log, conn, tool, press, people, asks: () => w.live.state(FRAN).asked };
}

test('on the desk: the AI’s row shows it, no is enough, and yes needs a check for this very one', async (t) => {
  const w = await desk(t);
  await w.tool('/admin/invite', { app: 'erb', email: ANA, can_invite: '1' });
  await w.tool('/admin/invite', { app: 'erb', email: 'ben@example.com' });
  const [ana, ben] = w.asks();
  assert.deepEqual([ana.conn, ana.kind, ana.email, ana.may], [w.conn, 'invite', ANA, true]);
  assert.ok(w.live.state(FRAN).connections[0].waiting);
  let r = await w.press({ id: ana.id, yes: true });
  assert.equal(r.status, 428);
  assert.deepEqual((await r.json()).check, { way: 'google', step: 'invite', of: ana.id });
  assert.deepEqual(w.people(), []);
  await w.call(`/login?check=invite&of=${ben.id}&rd=/`);
  assert.equal((await w.press({ id: ana.id, yes: true })).status, 428, 'a check for another');
  assert.equal((await w.press({ id: ben.id })).status, 200);
  assert.deepEqual(w.people(), []);
  assert.equal(w.asks().length, 1);
  assert.equal((await w.press({ id: ben.id, yes: true })).status, 404, 'their no stands');
  await w.call(`/login?check=invite&of=${ana.id}&rd=/`);
  r = await w.press({ id: ana.id, yes: true });
  assert.equal(r.status, 200);
  assert.match((await r.json()).said, /^ana@example\.com can now sign in to erb/);
  assert.deepEqual(w.people(), [ANA]);
  assert.equal(w.auth.admin.people('erb').people[0].may_invite, true);
  assert.equal((await w.press({ id: ana.id, yes: true })).status, 404, 'once');
  const last = w.log.findLast((e) => e.do === 'invite');
  assert.ok(last.checked);
  assert.deepEqual([last.whom, last.asked], [ANA, w.conn]);
});

test('letting back in waits too, cutting off doesn’t and takes what waits, and the public site takes no answer from elsewhere', async (t) => {
  const w = await desk(t);
  assert.equal((await w.tool('/admin/unblock', { email: ANA })).ok, false, 'nobody to let back in');
  await w.tool('/admin/invite', { app: 'erb', email: ANA });
  await w.tool('/admin/cutoff', { email: ANA });
  assert.deepEqual(w.asks(), []);
  assert.ok(w.auth.sharing.blocked(ANA));
  await w.tool('/admin/unblock', { email: ANA });
  assert.ok(w.auth.sharing.blocked(ANA));
  const [{ id }] = w.asks();
  assert.match(await (await w.call('/account')).text(), /wants to let them back in/);
  assert.equal(
    (await w.call('/asked', { method: 'POST', form: { id, yes: '1' }, headers: { origin: 'https://erb.home.test' } }))
      .status,
    403,
  );
  assert.match(
    await (await w.call('/asked', { method: 'POST', form: { id, yes: '1' } })).text(),
    /You’re letting ana@example\.com back in/,
  );
  assert.ok(w.auth.sharing.blocked(ANA));
  assert.equal((await w.confirmed('/asked', { id, yes: '1' })).status, 200);
  assert.ok(!w.auth.sharing.blocked(ANA));
  assert.deepEqual(w.asks(), []);
  await w.tool('/admin/invite', { app: 'erb', email: ANA });
  w.rules.set(FRAN, w.conn, { paused: true });
  assert.deepEqual(w.asks(), [], 'pausing the AI takes them away');
  assert.match(
    (await w.tool('/admin/invite', { app: 'erb', email: ANA })).message,
    /paused/,
    'and a call that was under way adds none',
  );
  assert.deepEqual(w.asks(), []);
});

test('an AI that heard no three times asks nothing until they press for it, on the desk or on /account', async (t) => {
  const w = await desk(t),
    three = async (n) => {
      for (let i = 0; i < 3; i++) {
        await w.tool('/admin/invite', { app: 'erb', email: `${n}${i}@example.com` });
        await w.press({ id: w.asks()[0].id });
      }
    };
  await three('a');
  assert.deepEqual(w.live.state(FRAN).quiet, [w.conn]);
  assert.equal((await w.tool('/admin/invite', { app: 'erb', email: ANA })).ok, false);
  assert.equal((await w.press({ again: w.conn })).status, 200);
  assert.deepEqual(w.live.state(FRAN).quiet, []);
  await three('b');
  assert.match(await (await w.call('/account')).text(), /Can’t ask to let anyone in/);
  assert.equal((await w.call('/asked', { method: 'POST', form: { again: w.conn } })).status, 200);
  assert.equal((await w.tool('/admin/invite', { app: 'erb', email: ANA })).ok, true);
});
