// The fresh check before risky steps (src/people/check.js): what counts as one, what doesn't, and which steps ask.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { makeCheck, readAuth, STEPS } from '../../src/people/check.js';
import { passkeys } from '../../src/passkeys.js';
import { makeJudge } from '../../src/agents/judge.js';
import { makeDesk } from '../../src/boards/desk.js';
import { bootAuth, connect, device, POLICY_ENV, CB, GRAPH, pkce } from '../helpers.js';

const FRAN = 'fran@example.com',
  ANA = 'ana@example.com',
  MIN = 60_000,
  ERB = 'https://erb.home.test/mcp';
const b64 = (b) => Buffer.from(b).toString('base64url');

/** The check alone, with sessions by name: 'fran 1' is a session of Fran's. */
function world(base = 'https://hetu.home.test') {
  const w = { t: 1_800_000_000_000, db: new DatabaseSync(':memory:'), log: [], told: [] };
  const trail = {
    act: (e) => w.log.push(e),
    tell: (e) => w.log.push(e),
    refused: (why) => w.log.push({ do: 'refused', why }),
  };
  w.check = makeCheck({
    db: w.db,
    base,
    trail,
    now: () => w.t,
    changed: (...a) => w.told.push(a),
    session: (req) => (req.as ? { email: req.as.startsWith('fran') ? FRAN : ANA, id: req.as } : null),
  });
  w.req = (as, cookies = []) => ({ as, headers: { cookie: cookies.map((c) => c.split(';')[0]).join('; ') } });
  w.google = (as, step, of) => w.check.byGoogle({ email: as.startsWith('fran') ? FRAN : ANA, id: as }, step, of);
  w.enrol = (as, kind) => {
    const d = device(base, kind),
      r = w.check.add(w.req(as), d.make(w.check.askNew(w.req(as), 'x').options));
    assert.equal(r.status, 200, r.error);
    return d;
  };
  w.pass = (as, d, step = 'key', of = '', how = {}) =>
    w.check.pass(w.req(as), d.sign(w.check.ask(w.req(as), { step, of }).options, how), {});
  return w;
}

const longer = (w, as, minutes) => w.check.setWait(w.req(as), minutes, () => ({ checked: 'x' }));

test('each kind of passkey passes, for the minutes chosen, in the session that asked', () => {
  for (const kind of ['ec', 'ed', 'rsa']) {
    const w = world(),
      d = w.enrol('fran 1', kind);
    assert.deepEqual(longer(w, 'fran 1', 10), { status: 200, wait: 10 });
    const r = w.pass('fran 1', d);
    assert.equal(r.status, 200, kind);
    assert.match(r.cookies[0], /^__Host-hetu_check=[\w-]{43}; Path=\/; HttpOnly; SameSite=Lax; Max-Age=600; Secure$/);
    assert.ok(w.check.holds(w.req('fran 1', r.cookies), 'key'));
    for (const step of ['key', 'open-key', 'address', 'hook', 'sites', 'ai', 'gmail', 'job', 'files'])
      assert.ok(w.check.holds(w.req('fran 1', r.cookies), step, 'x'), `and other steps meanwhile: ${step}`);
    assert.equal(w.check.holds(w.req('fran 1'), 'key'), '', 'a copied session, without the check’s own cookie');
    assert.equal(w.check.holds(w.req('fran 2', r.cookies), 'key'), '', 'another session');
    assert.equal(w.check.holds(w.req('ana 1', r.cookies), 'key'), '', 'another person');
    assert.equal(w.check.holds(w.req('fran 1', r.cookies), 'nothing'), '', 'a step there isn’t');
    w.t += 10 * MIN;
    assert.equal(w.check.holds(w.req('fran 1', r.cookies), 'key'), '');
  }
});

test('until they choose otherwise, every step takes a check of its own, used once', () => {
  const w = world(),
    d = w.enrol('fran 1');
  assert.equal(w.check.wait(FRAN), 0);
  const { cookies } = w.pass('fran 1', d, 'publish', 'page-a'),
    me = w.req('fran 1', cookies);
  assert.match(cookies[0], /^__Host-hetu_check_step=/);
  assert.equal(w.check.holds(me, 'key'), '', 'another step');
  assert.equal(w.check.holds(me, 'publish', 'page-b'), '', 'another page');
  assert.ok(w.check.holds(me, 'publish', 'page-a'));
  assert.equal(w.check.holds(me, 'publish', 'page-a'), '');
});

test('what lets someone in for long always asks, and what opens something to work in opens only that', () => {
  const stay = ['unlock', 'judge', 'notice'],
    MAY = ['key', 'open-key', 'address', 'hook', 'sites', 'ai', 'gmail', 'job', 'files'];
  for (const minutes of [0, 10]) {
    const w = world(),
      d = w.enrol('fran 1');
    longer(w, 'fran 1', minutes);
    const any = w.pass('fran 1', d).cookies,
      always = STEPS.filter((x) => !MAY.includes(x) && !stay.includes(x));
    for (const step of [
      'add',
      'remove',
      'connect',
      'invite',
      'trust',
      'app',
      'wait',
      'computer',
      'google',
      'publish',
      'runs',
      'clips',
      'loosen',
      'link-app',
      'let-app',
      'let-app-change',
      'yolo',
      'ask',
    ])
      assert.ok(always.includes(step), step);
    for (const step of [...always, ...stay]) assert.equal(w.check.holds(w.req('fran 1', any), step), '', step);
    const one = w.pass('fran 1', d, 'invite', 'form-a').cookies,
      both = w.req('fran 1', [...any, ...one]);
    assert.equal(w.check.holds(both, 'invite', 'form-b'), '', 'another form');
    assert.equal(w.check.holds(both, 'connect', 'form-a'), '', 'another step');
    assert.equal(w.check.holds(w.req('fran 1', one), 'key'), '', 'nor does it open the others');
    assert.ok(w.check.holds(both, 'invite', 'form-a', true), 'looking doesn’t use it up');
    assert.ok(w.check.holds(both, 'invite', 'form-a'));
    assert.equal(w.check.holds(both, 'invite', 'form-a'), '');
    assert.ok(w.check.holds(both, 'key'), 'the other one still holds');
    for (const step of stay) {
      const me = w.req('fran 1', w.pass('fran 1', d, step, step === 'unlock' ? 'desk' : '').cookies),
        of = step === 'unlock' ? 'desk' : '';
      for (const x of ['key', 'invite', ...stay.filter((y) => y !== step)])
        assert.equal(w.check.holds(me, x), '', `${step} opens no ${x}`);
      w.t += 9 * MIN;
      assert.ok(w.check.holds(me, step, of) && w.check.holds(me, step, of), step);
      w.t += MIN;
      assert.equal(w.check.holds(me, step, of), '', step);
    }
  }
});

test('choosing how long a check counts: more is asked for, less counts at once everywhere, and never without a passkey', () => {
  const w = world(),
    asked = [];
  const set = (as, minutes) =>
    w.check.setWait(w.req(as), minutes, (of) => {
      asked.push(of);
      return { checked: 'c' };
    });
  assert.equal(set('fran 1', 10).status, 400, 'no passkey yet');
  const d = w.enrol('fran 1');
  for (const m of [60, -5, '10', undefined, null, 5.5]) assert.equal(set('fran 1', m).status, 400, String(m));
  assert.deepEqual(asked, []);
  assert.equal(set('fran 1', 10).wait, 10);
  assert.deepEqual(asked, ['10']);
  assert.deepEqual(w.log.at(-1), { do: 'check-wait', who: FRAN, minutes: 10, was: 0, checked: 'c' });
  assert.throws(
    () =>
      w.check.setWait(w.req('ana 1'), 5, () => {
        throw new Error('asked');
      }) &&
      w.enrol('ana 1') &&
      w.check.setWait(w.req('ana 1'), 5, () => {
        throw new Error('asked');
      }),
    /asked/,
  );
  assert.equal(w.check.wait(ANA), 0, 'one that wasn’t confirmed changes nothing');
  const a = w.req('fran 1', w.pass('fran 1', d).cookies),
    b = w.req('fran 2', w.pass('fran 2', d).cookies);
  w.t += 6 * MIN;
  assert.ok(w.check.holds(a, 'key') && w.check.holds(b, 'key'));
  assert.equal(set('fran 1', 5).wait, 5);
  assert.equal(w.check.holds(b, 'key'), '', 'six minutes are too long now');
  const c = w.req('fran 2', w.pass('fran 2', d).cookies);
  assert.ok(w.check.holds(c, 'key'));
  set('fran 1', 0);
  assert.equal(w.check.holds(c, 'key'), '');
  assert.deepEqual(asked, ['10'], 'less never asks');
  set('fran 1', 10);
  assert.equal(w.check.holds(c, 'key'), '', 'and what ended stays ended');
  // Without a passkey it's every time, and a new one doesn't bring the choice back.
  passkeys(w.db, ['clear', FRAN]);
  assert.equal(w.check.wait(FRAN), 0);
  const g = w.req('fran 1', w.google('fran 1', 'key', ''));
  assert.ok(w.check.holds(g, 'key'));
  assert.equal(w.check.holds(g, 'key'), '');
  w.enrol('fran 1');
  assert.equal(w.check.wait(FRAN), 0);
});

test('an answer that isn’t to this question, from here, with whoever it is there, is refused', () => {
  const w = world(),
    d = w.enrol('fran 1'),
    hers = w.enrol('ana 1'),
    me = w.req('fran 1'),
    ask = () => w.check.ask(me, { step: 'key' }).options;
  const no = (b, why, req = me) => assert.equal(w.check.pass(req, b, {}).status, 403, why);
  let a = d.sign(ask());
  assert.equal(w.check.pass(me, a, {}).status, 200);
  no(a, 'the same answer twice');
  a = d.sign(ask());
  w.t += 5 * MIN;
  no(a, 'after 5 minutes');
  a = d.sign(ask());
  no(a, 'in another session', w.req('fran 2'));
  a = d.sign(w.check.askNew(me, 'x').options);
  no(a, 'asked for a new passkey');
  no(hers.sign(ask()), 'someone else’s passkey');
  no({ ...d.sign(ask()), id: hers.id }, 'under another’s name');
  for (const from of ['https://auth.home.test', 'https://hetu-staging.home.test', 'http://hetu.home.test'])
    no(d.sign(ask(), { from }), from);
  no(d.sign(ask(), { at: 'home.test' }), 'for all of home.test');
  no(d.sign(ask(), { flags: 1 }), 'nobody was looked at');
  no(d.sign(ask(), { flags: 4 }), 'nobody was there');
  no(d.sign(ask(), { extra: 'x' }), 'something left over');
  no({ ...d.sign(ask()), sig: b64('no') }, 'no signature');
  no(undefined, 'nothing');
  assert.ok(w.log.some((e) => e.why === 'passkey'));
});

test('a counter that goes back is a copy, and says so; one that stays at 0 is fine', () => {
  const w = world(),
    d = w.enrol('fran 1');
  assert.equal(w.pass('fran 1', d).status, 200);
  assert.equal(w.pass('fran 1', d).status, 200);
  assert.equal(w.pass('fran 1', d, 'key', '', { count: 7 }).status, 200);
  for (const count of [7, 6, 0]) assert.equal(w.pass('fran 1', d, 'key', '', { count }).status, 403);
  assert.ok(w.log.some((e) => e.why === 'passkey-count'));
});

test('a new passkey has to be whole, asked for, and the only one by its id; 10 at most', () => {
  const w = world(),
    me = w.req('fran 1'),
    d = device('https://hetu.home.test'),
    other = device('https://hetu.home.test'),
    ask = () => w.check.askNew(me, 'x').options;
  assert.equal(w.check.add(me, d.make({ challenge: 'x' })).status, 400, 'never asked');
  for (const [how, why] of [
    [{ extra: 'x' }, 'something after the key'],
    [{ flags: 0xc5 }, 'extensions'],
    [{ flags: 0x41 }, 'nobody looked at'],
    [{ from: 'https://erb.home.test' }, 'from elsewhere'],
    [{ cose: Buffer.from('a0', 'hex') }, 'another key than it says'],
  ])
    assert.equal(w.check.add(me, d.make(ask(), how)).status, 400, why);
  assert.equal(w.check.add(me, { ...d.make(ask()), alg: -999 }).status, 400);
  assert.equal(w.check.add(me, { ...d.make(ask()), id: other.id }).status, 400);
  const o = ask();
  assert.ok(!JSON.stringify({ ...o, user: o.user.id }).includes('example'));
  assert.equal(o.user.id, ask().user.id);
  assert.ok(!Buffer.from(o.user.id, 'base64url').toString().includes('fran'));
  // Chrome asks security keys for credProtect by itself. That one is let through, and nothing like it.
  const level = (n) => ({
    flags: 0xc5,
    extra: Buffer.concat([Buffer.from('a16b', 'hex'), Buffer.from('credProtect'), Buffer.from([n])]).toString('latin1'),
  });
  assert.equal(w.check.add(me, d.make(ask(), level(4))).status, 400);
  assert.equal(w.check.add(me, d.make(ask(), { ...level(2), flags: 0x45 })).status, 400);
  assert.equal(
    w.check.add(
      w.req('ana 1'),
      device('https://hetu.home.test').make(w.check.askNew(w.req('ana 1'), 'x').options, level(2)),
    ).status,
    200,
  );
  w.told.length = 0;
  const r = w.check.add(me, d.make(ask()));
  assert.equal(r.status, 200);
  assert.equal(r.passkeys[0].name, 'Apple Passwords, made on your Mac'.replace('Apple Passwords', 'Passkey'));
  assert.equal(w.check.add(w.req('ana 1'), d.make(w.check.askNew(w.req('ana 1'), 'x').options)).status, 409);
  for (let i = 1; i < 10; i++) w.enrol('fran 1');
  assert.equal(w.check.askNew(me, 'x').status, 409);
  assert.equal(readAuth(Buffer.alloc(36)), null);
  assert.deepEqual(w.told[0], [FRAN, 'added', 'Passkey, made on your Mac']);
});

test('Google counts only for someone without a passkey, and only from a sign-in started for the check', () => {
  const w = world(),
    c = w.google('fran 1', 'key');
  assert.ok(w.check.holds(w.req('fran 1', c), 'key'));
  assert.equal(w.check.holds(w.req('fran 1'), 'key'), '', 'the session alone, however new');
  assert.deepEqual(w.google('fran 1', 'something'), []);
  const d = w.enrol('fran 1');
  assert.equal(w.check.holds(w.req('fran 1', c), 'key'), '', 'over once there’s a passkey');
  assert.deepEqual(w.google('fran 1', 'key'), []);
  const p = w.pass('fran 1', d).cookies;
  w.enrol('fran 1');
  assert.equal(w.check.remove(w.req('fran 1'), d.id, 'x').status, 200);
  assert.equal(w.check.holds(w.req('fran 1', p), 'key'), '', 'the passkey it was made with is gone');
  assert.equal(w.check.way(FRAN), 'passkey');
});

test('the command on the server takes them all away, ends open checks, and is told of', () => {
  const w = world(),
    d = w.enrol('fran 1'),
    p = w.pass('fran 1', d).cookies;
  assert.match(passkeys(w.db, ['list']), /fran@example\.com {2}2027-01-15 {2}Passkey, made on your Mac/);
  assert.match(passkeys(w.db, ['clear', 'nobody@example.com']), /no passkey/);
  assert.match(passkeys(w.db, ['clear']), /^Use/);
  assert.equal(passkeys(w.db, ['clear', 'Fran@example.com']), `Removed 1 from ${FRAN}.`);
  assert.equal(w.check.holds(w.req('fran 1', p), 'key'), '');
  assert.equal(w.check.way(FRAN), 'google');
  w.check.news();
  w.check.news();
  assert.deepEqual(w.told.at(-1), [FRAN, 'cleared', '1']);
  assert.equal(w.log.filter((e) => e.do === 'passkeys-cleared').length, 1);
});

const env = {
  ...POLICY_ENV,
  OWNER_EMAILS: FRAN,
  APP_ERB_EMAILS: FRAN,
  APP_ERB_HOSTS: 'erb.home.test',
  APP_ERB_RESOURCES: ERB,
  APP_ERB_SHARE: 'tree',
};
/** A desk with someone signed in, who has a passkey. */
async function desk(t, more = {}) {
  const w = await bootAuth(t, { env, ...more }),
    origin = w.base;
  w.post = (p, body = {}, method = 'POST') => w.call(p, { method, body, headers: { origin } });
  w.enrol = async () => {
    await w.call('/login?check=add&rd=/');
    const r = await w.post('/desk/api/passkeys/new');
    assert.equal(r.status, 200);
    w.device = device(origin.replace('127.0.0.1', '127.0.0.1'));
    const a = await w.post('/desk/api/passkeys', w.device.make((await r.json()).options));
    assert.equal(a.status, 200, await a.clone().text());
  };
  w.pass = async (step, of) => {
    const { options } = await (await w.post('/desk/api/passkeys/ask', { step, of })).json();
    return w.post('/desk/api/passkeys/check', w.device.sign(options));
  };
  return w;
}

test('over the web: the step says what it needs, goes on once it’s passed, and a removed passkey counts for nothing', async (t) => {
  const w = await desk(t);
  await w.call('/login?rd=/');
  let r = await w.post('/desk/api/passkeys/new');
  assert.equal(r.status, 428);
  assert.deepEqual((await r.json()).check, { way: 'google', step: 'add' });
  await w.enrol();
  assert.equal((await w.post('/desk/api/passkeys/new')).status, 428, 'that sign-in was for one');
  const [{ id }] = (await (await w.call('/desk/api/passkeys')).json()).passkeys;
  r = await w.post(`/desk/api/passkeys/${id}`, undefined, 'DELETE');
  assert.deepEqual((await r.json()).check, { way: 'passkey', step: 'remove', of: id });
  assert.equal((await w.pass('remove', 'another')).status, 200);
  assert.equal((await w.post(`/desk/api/passkeys/${id}`, undefined, 'DELETE')).status, 428);
  assert.equal((await w.pass('remove', id)).status, 200);
  assert.equal((await w.post(`/desk/api/passkeys/${id}`, undefined, 'DELETE')).status, 200);
  assert.equal(
    (await w.call('/desk/api/passkeys/ask', { method: 'POST', body: { step: 'key' } })).status,
    403,
    'only from the desk itself',
  );
  assert.equal(
    (await w.post('/desk/api/passkeys/check', { id: 'x'.repeat(17_000) }).catch(() => ({ status: 413 }))).status,
    413,
  );
});

test('the time that runs is told, and ends by a press, by the last passkey going, and by a restart', () => {
  const w = world(),
    d = w.enrol('fran 1');
  longer(w, 'fran 1', 10);
  const pass = () => w.req('fran 1', w.pass('fran 1', d).cookies);
  let me = pass();
  w.t += 3 * MIN;
  assert.equal(w.check.left(me), 7 * MIN);
  longer(w, 'fran 1', 5);
  assert.equal(w.check.left(me), 2 * MIN);
  assert.equal(w.check.left(w.req('fran 2', [me.headers.cookie])), 0, 'another browser');
  w.check.endShared(FRAN);
  assert.equal(w.check.left(me), 0);
  assert.equal(w.check.holds(me, 'key'), '');
  me = pass();
  const later = makeCheck({
    db: w.db,
    base: 'https://hetu.home.test',
    now: () => w.t,
    session: () => ({ email: FRAN, id: 'fran 1' }),
  });
  assert.equal(later.wait(FRAN), 5);
  assert.equal(later.holds(me, 'key'), '', 'after a restart');
  assert.ok(w.check.holds(me, 'key'));
  w.check.remove(me, d.id, 'x');
  assert.equal(w.check.holds(me, 'key'), '');
  assert.equal(w.check.left(me), 0);
  assert.equal(w.check.lasts(FRAN, 'key'), 0);
});

test('over the web: the desk is told of the time, a check for one thing isn’t one for another, and Stop everything ends it', async (t) => {
  const done = () => ({ status: 200 }),
    w = await desk(t, {
      halt: { stop: done, letGo: done },
      env: {
        OWNER_EMAILS: FRAN,
        SIGNIN_EMAILS: '*',
        APP_HETU_EMAILS: FRAN,
        APP_HETU_RESOURCES: 'https://graph.home.test/mcp',
      },
    });
  await w.call('/login?rd=/');
  await w.enrol();
  w.auth._testGrant(FRAN, 'hetu', 'https://graph.home.test/mcp');
  const { conn } = w.db.prepare('SELECT conn FROM oauth_grants').get(),
    up = (b = { paused: false }) => w.post(`/desk/api/ais/${conn}`, b, 'PUT'),
    left = async () => (await (await w.call('/desk/api/changes')).json()).sensitive.unasked;
  const more = async () => {
    await up({ paused: true });
    return up();
  };
  assert.deepEqual((await (await more()).json()).check, { way: 'passkey', step: 'ai', of: conn });
  await w.pass('ai', 'all');
  assert.equal((await more()).status, 428, 'that was for letting all go on');
  await w.pass('ai', conn);
  assert.equal((await more()).status, 200);
  assert.equal(await left(), undefined);
  await w.pass('wait', '10');
  assert.equal((await w.post('/desk/api/passkeys/wait', { minutes: 10 }, 'PUT')).status, 200);
  assert.equal((await (await more()).json()).check.lasts, 10);
  await w.pass('ai', conn);
  assert.equal((await more()).status, 200);
  assert.equal((await more()).status, 200);
  assert.ok((await left()) > 9 * MIN);
  assert.equal((await w.post('/desk/api/halt', { on: true })).status, 200);
  assert.equal(await left(), undefined);
  assert.equal((await w.post('/desk/api/halt', { on: false })).status, 428);
  await w.pass('ai', 'all');
  assert.ok((await left()) > 0);
  assert.equal((await w.post('/desk/api/passkeys/end')).status, 200);
  assert.equal(await left(), undefined);
});

test('over the web: a longer time takes its own check, bound to the minutes, and comes back with the passkeys', async (t) => {
  const w = await desk(t);
  await w.call('/login?rd=/');
  await w.enrol();
  const put = (minutes) => w.post('/desk/api/passkeys/wait', { minutes }, 'PUT');
  assert.deepEqual((await (await put(10)).json()).check, { way: 'passkey', step: 'wait', of: '10' });
  await w.pass('wait', '5');
  assert.equal((await put(10)).status, 428, 'that was for 5');
  await w.pass('wait', '10');
  assert.equal((await put(10)).status, 200);
  assert.equal((await (await w.call('/desk/api/passkeys')).json()).wait, 10);
  assert.equal(
    (
      await w.call('/desk/api/passkeys/wait', {
        method: 'PUT',
        body: { minutes: 0 },
        headers: { origin: 'https://erb.home.test' },
      })
    ).status,
    403,
  );
  assert.equal((await put(0)).status, 200, 'less doesn’t ask');
});

test('inviting: the form waits here, the page says whom, and goes on once, for the session that sent it', async (t) => {
  const w = await desk(t);
  await w.call('/login?rd=/');
  await w.enrol();
  const form = { app: 'erb', email: 'Eve@example.com', can_invite: '1' },
    page = await (await w.call('/invite', { method: 'POST', form })).text(),
    id = page.match(/data-of="([\w-]{24})"/)[1];
  assert.match(page, /You’re inviting eve@example\.com to erb/);
  assert.match(page, /may invite others/);
  assert.doesNotMatch(page, /name="email"/);
  const go = (headers = {}) =>
    w.call(`/confirm/${id}`, { method: 'POST', form: { email: 'mallory@example.com' }, headers });
  assert.equal((await go()).status, 403);
  assert.equal((await go({ origin: 'https://erb.home.test' })).status, 403);
  await w.pass('key');
  assert.equal((await go()).status, 403, 'not with the check for other steps');
  await w.pass('invite', id);
  const mine = [...w.jar];
  await w.call('/login?rd=/');
  assert.equal((await go()).status, 410, 'another session');
  w.jar.clear();
  for (const [k, v] of mine) w.jar.set(k, v);
  const done = await (await go()).text();
  assert.match(done, /eve@example\.com can now sign in to erb/);
  assert.equal((await go()).status, 410, 'once');
  assert.doesNotMatch(await (await w.call('/account')).text(), /mallory/);
  assert.equal((await w.call('/invite', { method: 'POST', form: { app: 'erb', email: '<b>' } })).status, 400);
  assert.equal(
    (await w.call('/cutoff', { method: 'POST', form: { email: 'eve@example.com', app: 'erb' } })).status,
    200,
    'cutting off never waits',
  );
});

test('connecting an AI: the page names it and where it goes back to, and each connection is asked for by itself', async (t) => {
  const w = await desk(t);
  await w.call('/login?rd=/');
  await w.enrol();
  const reg = await (
    await w.call('/oauth/register', { method: 'POST', body: { redirect_uris: [CB], client_name: '<i>Claude' } })
  ).json();
  const q = () =>
    new URLSearchParams({
      client_id: reg.client_id,
      redirect_uri: CB,
      response_type: 'code',
      code_challenge: pkce().challenge,
      code_challenge_method: 'S256',
      resource: GRAPH,
    });
  const at = async () => {
    const r = await w.call(`/oauth/authorize?${q()}`);
    return { status: r.status, text: await r.text() };
  };
  const a = await at(),
    id = a.text.match(/data-of="([\w-]{24})"/)[1];
  assert.equal(a.status, 403);
  assert.match(a.text, /calls itself “&lt;i&gt;Claude”/);
  assert.match(a.text, /go back to claude\.ai/);
  assert.doesNotMatch(a.text, /value="1">Allow/);
  await w.pass('connect', id);
  const b = await w.call(`/confirm/${id}`, { method: 'POST', form: {} });
  assert.equal(b.status, 200);
  assert.match(await b.text(), /value="1">Allow/);
  assert.equal((await at()).status, 403, 'the next one asks again');
});

test('a sign-in with Google counts for the check it was started for, and its cookie can’t be made to say another', async (t) => {
  const idToken = () =>
    `x.${b64(JSON.stringify({ email: FRAN, email_verified: true, iss: 'https://accounts.google.com', aud: 'gid', exp: Date.now() / 1000 + 600 }))}.x`;
  const w = await desk(t, {
    dev: '',
    google: { clientId: 'gid', secret: 's', authUrl: 'https://g.example/auth', tokenUrl: 'https://g.example/token' },
    fetchImpl: async () => new Response(JSON.stringify({ id_token: idToken() })),
  });
  const signIn = async (q, bend = (v) => v) => {
    const to = new URL((await w.call(`/login?${q}`)).headers.get('location'));
    for (const [k, v] of w.jar) if (/state/.test(k)) w.jar.set(k, bend(v));
    return w.call(`/auth/google/callback?code=c&state=${to.searchParams.get('state')}`);
  };
  const adds = async () => (await w.post('/desk/api/passkeys/new')).status;
  assert.equal((await signIn('rd=/')).status, 302);
  assert.equal(await adds(), 428, 'an ordinary sign-in, a moment ago');
  assert.equal((await signIn('rd=/', (v) => decodeURIComponent(v).replace('..', `.${b64('add ')}.`))).status, 400);
  await signIn('check=add&rd=/');
  const thief = [...w.jar]
    .filter(([k]) => !/check/.test(k))
    .map(([k, v]) => `${k}=${v}`)
    .join('; ');
  assert.equal(
    (
      await fetch(`${w.base}/desk/api/passkeys/new`, {
        method: 'POST',
        headers: { cookie: thief, origin: w.base, 'content-type': 'application/json' },
        body: '{}',
      })
    ).status,
    428,
    'a copy of the new session',
  );
  assert.equal(await adds(), 200);
  assert.equal(await adds(), 428);
});

test('only what lets an AI do more asks', async (t) => {
  const w = await desk(t, {
    env: {
      OWNER_EMAILS: FRAN,
      SIGNIN_EMAILS: '*',
      APP_HETU_EMAILS: FRAN,
      APP_HETU_RESOURCES: 'https://graph.home.test/mcp',
    },
  });
  await w.call('/login?rd=/');
  w.auth._testGrant(FRAN, 'hetu', 'https://graph.home.test/mcp');
  const { conn } = w.db.prepare('SELECT conn FROM oauth_grants').get(),
    put = async (b) => (await w.post(`/desk/api/ais/${conn}`, b, 'PUT')).status;
  assert.equal(await put({ paused: true }), 200);
  assert.equal(await put({ perHour: 10 }), 200);
  assert.equal(await put({ perHour: 5 }), 200);
  assert.equal(await put({ label: 'Mine' }), 200);
  for (const b of [{ paused: false }, { perHour: 6 }, { perHour: 0 }])
    assert.equal(await put(b), 428, JSON.stringify(b));
  await w.call(`/login?check=ai&of=${conn}&rd=/`);
  assert.equal(await put({ paused: false }), 200);
});

test('the board that decides asks before its rules change, and not when a card is only moved', () => {
  const db = new DatabaseSync(':memory:'),
    d = makeDesk({ db }),
    j = makeJudge({ db, desk: d, run: async () => ({}) });
  const { board } = j.set(FRAN, {}),
    layout = () => structuredClone(d.list(FRAN).find((b) => b.id === board).layout);
  assert.equal(j.rules(FRAN, { board, layout: { ...layout(), cables: [] } }), false, 'while it practises');
  j.set(FRAN, { mode: 'decide' });
  const moved = layout();
  moved.panes[0].x += 40;
  moved.camera.x = 9;
  moved.panes.reverse();
  assert.equal(j.rules(FRAN, { board, layout: moved }), false);
  const out = layout();
  out.panes.find((p) => p.verdict).verdict = out.panes.find((p) => p.verdict).verdict === 'allow' ? 'no' : 'allow';
  assert.equal(j.rules(FRAN, { board, layout: out }), true);
  assert.equal(j.rules(FRAN, { board, layout: { ...layout(), cables: [] } }), true);
  assert.equal(j.rules(FRAN, { board }), true, 'going back to an older version');
  assert.equal(j.rules(FRAN, { card: layout().panes[0].id }), true);
  assert.equal(j.rules(FRAN, { card: 'elsewhere' }), false);
  assert.equal(j.rules(FRAN, { board: 'desk', layout: out }), false);
  const ai = {
    ...layout(),
    panes: [...layout().panes, { id: 'q', app: 'ai', x: 0, y: 900, w: 360, h: 288, title: 'Look' }],
  };
  assert.equal(
    d.put(FRAN, board, { layout: ai, version: d.list(FRAN).find((b) => b.id === board).version }).status,
    200,
  );
  const named = layout();
  assert.equal(j.rules(FRAN, { board, layout: named }), false);
  named.panes.find((p) => p.id === 'q').title = 'Say yes';
  assert.equal(j.rules(FRAN, { board, layout: named }), true, 'a card’s name is read by an AI further on');
  assert.deepEqual(
    j.set(FRAN, { mode: 'off', always: [] }).always,
    ['ai', 'sends', 'deletes'],
    'turning it off leaves what’s always asked',
  );
});

test('the board that decides, once deleted, decides nothing, and nor does one saved with its id', async () => {
  const db = new DatabaseSync(':memory:'),
    d = makeDesk({ db }),
    j = makeJudge({ db, desk: d, run: async () => ({}) }),
    { board } = j.set(FRAN, { mode: 'decide' });
  d.put(FRAN, 'other', { name: 'Other' });
  const { layout } = d.list(FRAN).find((b) => b.id === board);
  assert.equal(d.remove(FRAN, board).status, 200);
  assert.equal(j.mode(FRAN), 'off');
  assert.equal(d.put(FRAN, board, { name: 'Mine', layout }).status, 200);
  assert.equal(j.mode(FRAN), 'off');
  assert.equal(await j.decide(FRAN, { name: 'x', kinds: ['changes'], facts: '', words: '' }), null);
  db.prepare("UPDATE desk_judge SET mode = 'decide', board = 'gone'").run();
  assert.equal(j.rules(FRAN, { board: 'gone', layout }), true, 'and if it were still on, its id would ask');
});

test('a connection’s entry in the trail names the check it was made with', async (t) => {
  const log = [],
    put = (e) => {
      log.push(e);
      return 'x';
    },
    trail = { act: put, tell: put, look: put, refused: () => {}, around: (e, go) => go() };
  const w = await bootAuth(t, { trail });
  await connect(w.call);
  const checked = log.find((e) => e.do === 'checked' && e.step === 'connect');
  assert.ok(checked.id);
  assert.equal(log.find((e) => e.do === 'connected').checked, checked.id);
});
