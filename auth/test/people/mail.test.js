import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { makeAuth, readPolicy, keyFromPem, newKeyPem } from '../../src/people/core.js';
import { sendWith, oneAddress } from '../../src/people/mail.js';
import { setup } from '../../src/server.js';
import { bootAuth, ERB } from '../helpers.js';

const FRAN = 'fran@example.com',
  ANA = 'ana@example.com',
  BEN = 'ben@example.com';
const ENV = {
  OWNER_EMAILS: FRAN,
  SIGNIN_EMAILS: FRAN,
  APP_ERB_EMAILS: FRAN,
  APP_ERB_HOSTS: 'erb.home.test',
  APP_ERB_RESOURCES: ERB,
  APP_ERB_SHARE: 'tree',
  APP_ERB_SHARE_DEPTH: '2',
  APP_GARDEN_EMAILS: FRAN,
  APP_GARDEN_HOSTS: 'garden.home.test',
  APP_GARDEN_SHARE: 'owner',
  INVITE_BURST: '3',
  NEW_PLACES_PER_HOUR: '2',
};
const MINUTE = 60_000,
  DAY = 24 * 60 * MINUTE;
const OK = () => Response.json({ data: { succeeded: 1, failed: 0, failures: [] } });

/** The sign-in service with email on, a clock, and a stand-in for SMTP2GO that keeps what it's given. */
function world({ answer = OK, env = ENV, db = new DatabaseSync(':memory:') } = {}) {
  const w = { db, out: [], calls: [], answer, t: Date.now(), jar: new Map() };
  const fetchImpl = async (url, o) => {
    w.calls.push({ url, ...o });
    w.out.push(JSON.parse(o.body));
    return w.answer(w);
  };
  w.start = () => {
    w.auth = makeAuth({
      db,
      secret: 's'.repeat(64),
      key: keyFromPem(newKeyPem()),
      baseUrl: 'https://hetu.home.test',
      google: { clientId: 'x', authUrl: 'https://g.example/' },
      policy: readPolicy(env),
      now: () => w.t,
      mail: { key: 'api-0123456789abcdef', secret: 'm'.repeat(64), fetchImpl },
    });
  };
  w.start();
  w.req = (email) => ({ headers: { cookie: w.jar.get(email) || '', 'x-forwarded-for': '203.0.113.1' }, socket: {} });
  w.signIn = (email, ip = '203.0.113.1') => {
    const c = w.auth._testSession(email, ip, 'notice');
    if (c) w.jar.set(email, c.map((x) => x.split(';')[0]).join('; '));
  };
  w.invite = (by, email, app = 'erb', can = '1') => w.auth.inviteFrom(w.req(by), { app, email, can_invite: can });
  w.pass = async (ms) => {
    w.t += ms;
    await w.auth.mail.tick();
  };
  w.rows = () => db.prepare('SELECT * FROM mail ORDER BY id').all();
  w.states = () => w.rows().map((r) => r.state);
  w.post = (what, f) => w.auth.mailFrom(w.req(FRAN), what, 'POST', f);
  w.signIn(FRAN);
  return w;
}
const field = (page, name) => page.match(new RegExp(`name="${name}" value="([^"]*)"`))?.[1];

test('an invite from the site goes out after 2 minutes, in fixed words and as plain text', async () => {
  const w = world();
  assert.match(w.invite(FRAN, 'Ana@Example.com').message, /emails them in 2 minutes/);
  await w.pass(MINUTE);
  assert.equal(w.out.length, 0);
  await w.pass(MINUTE + 1);
  assert.equal(w.out.length, 1);
  const [m] = w.out,
    [c] = w.calls;
  assert.deepEqual([m.sender, m.to, m.subject], ['Hetu <hetu@home.test>', [ANA], 'You’re invited to erb on home.test']);
  assert.match(m.text_body, /fran@example\.com has invited you to erb/);
  assert.match(m.text_body, /https:\/\/erb\.home\.test\//);
  assert.equal(m.html_body, undefined);
  assert.equal(c.url, 'https://api.smtp2go.com/v3/email/send');
  assert.equal(c.redirect, 'error');
  assert.ok(!c.body.includes('api-0123'), 'the key goes in the header only');
  const stop = m.text_body.match(/https:\/\/hetu\.home\.test\/mail\/stop\/\S+/)[0];
  assert.ok(!stop.includes('ana') && !stop.includes('%40'), 'the link holds no address');
  assert.ok(m.custom_headers.some((h) => h.header === 'List-Unsubscribe' && h.value === `<${stop}>`));
  await w.pass(DAY);
  assert.equal(w.out.length, 1, 'once');
});

test('without email settings an invitation says what it always said', () => {
  const auth = makeAuth({
    db: new DatabaseSync(':memory:'),
    secret: 's'.repeat(64),
    key: keyFromPem(newKeyPem()),
    baseUrl: 'https://hetu.home.test',
    google: {},
    policy: readPolicy(ENV),
  });
  const req = {
    headers: {
      cookie: auth
        ._testSession(FRAN, '203.0.113.1', 'notice')
        .map((x) => x.split(';')[0])
        .join('; '),
    },
    socket: {},
  };
  assert.equal(
    auth.inviteFrom(req, { app: 'erb', email: ANA }).message,
    'ana@example.com can now sign in to erb with that Google account.',
  );
  assert.equal(auth.mailFrom({ headers: {} }, 'test', 'POST'), null);
});

test('an invitation an agent asked for sends nothing until Fran’s yes, and then goes out like hers', async () => {
  const w = world();
  assert.match(w.auth.admin.invite({ app: 'erb', email: ANA }).message, /waits for Fran/);
  await w.pass(DAY);
  assert.equal(w.rows().length, 0);
  const [{ id }] = w.auth.asked.list(FRAN);
  w.signIn(FRAN);
  assert.match(w.auth.allowAsked(w.req(FRAN), id).message, /emails them in 2 minutes/);
  await w.pass(3 * MINUTE);
  assert.deepEqual(
    w.out.map((m) => m.to[0]),
    [ANA],
  );
});

test('an email that waits for Send, from before agents’ invitations waited themselves, goes when they press it, or never', async () => {
  const w = world();
  w.invite(FRAN, ANA);
  w.invite(FRAN, BEN);
  w.db.exec("UPDATE mail SET state = 'held', due = 0");
  await w.pass(DAY);
  assert.equal(w.out.length, 0);
  w.signIn(FRAN);
  assert.match(w.auth.home(w.req(FRAN)), /made by Claude\. It waits for you/);
  const [ana, ben] = w.rows();
  w.signIn(ANA);
  assert.equal(
    w.auth.mailFrom(w.req(ANA), 'invite', 'POST', { id: String(ana.id), send: '1' }).status,
    403,
    'Fran only',
  );
  assert.equal(w.post('invite', { id: String(ana.id), send: '1' }).status, 200);
  assert.equal(w.post('invite', { id: String(ben.id), send: '0' }).status, 200);
  await w.pass(1);
  assert.deepEqual(
    w.out.map((m) => m.to[0]),
    [ANA],
  );
  assert.equal(w.post('invite', { id: String(ben.id), send: '1' }).status, 404);
});

test('a cut-off stops what is waiting to them and because of them, and they hear nothing', async () => {
  const w = world();
  w.invite(FRAN, ANA);
  await w.pass(3 * MINUTE);
  w.signIn(ANA);
  w.invite(ANA, BEN);
  w.auth.cutOffFrom(w.req(FRAN), { email: ANA, app: 'erb' });
  await w.pass(DAY);
  assert.deepEqual(
    w.out.map((m) => m.to[0]),
    [ANA],
    'only the first invite, from before',
  );
  assert.deepEqual(w.states(), ['sent', 'cancelled']);
});

test('access is looked at again just before sending', async () => {
  const w = world();
  w.invite(FRAN, ANA);
  w.db.exec('UPDATE members SET revoked_at = 1');
  await w.pass(3 * MINUTE);
  assert.equal(w.out.length, 0);
  assert.equal(w.rows()[0].why, 'no longer has the app');
});

test('one invite per person and app in 7 days, though one that never went out doesn’t count', async () => {
  const w = world();
  w.invite(FRAN, ANA);
  const again = () => {
    w.db.exec('UPDATE members SET revoked_at = 1 WHERE revoked_at IS NULL');
    return w.invite(FRAN, ANA).message;
  };
  await w.pass(3 * MINUTE);
  assert.match(again(), /won’t email them this time/);
  assert.match(w.invite(FRAN, ANA, 'garden').message, /in 2 minutes/, 'another app is another invite');
  w.t += 7 * DAY;
  assert.match(again(), /in 2 minutes/);
});

test('asking for no more email: the page changes nothing, the button does, and it can be undone', async () => {
  const w = world();
  w.invite(FRAN, ANA);
  await w.pass(3 * MINUTE);
  const code = w.rows()[0].code;
  assert.match(w.auth.mailStop(code, 'GET').page, /Stop all email/);
  assert.ok(w.auth.mail.preview({ app: 'erb', subject: 'a', text: 'b' }).to.includes(ANA), 'opening it stops nothing');
  const page = w.auth.mailStop(code, 'POST').page;
  assert.match(page, /won’t email this address again/);
  assert.ok(!page.includes(ANA));
  w.auth.mailStop(code, 'POST');
  assert.match(w.auth.mail.preview({ app: 'erb', subject: 'a', text: 'b' }).message, /Nobody would get it/);
  assert.match(w.invite(FRAN, ANA, 'garden').message, /won’t email them/);
  assert.ok(
    !JSON.stringify(w.db.prepare('SELECT * FROM mail_stopped').all()).includes('ana'),
    'kept without the address',
  );
  w.t += 40 * DAY;
  await w.auth.mail.tick();
  assert.equal(w.rows()[0].email, '');
  assert.match(
    w.auth.mailStop(code, 'POST', { again: '1' }).page,
    /Stop email from Hetu/,
    'the link still works later',
  );
  assert.equal(w.auth.mailStop('x'.repeat(24), 'GET').status, 404);
});

test('a notice: seen first, sent once, one email each, and only as it was seen', async () => {
  const w = world();
  w.invite(FRAN, ANA);
  w.invite(FRAN, BEN);
  await w.pass(3 * MINUTE);
  w.out.length = 0;
  const seen = w.post('notice', { app: 'erb', subject: 'Moving <b>house</b>', text: 'Sign in again.\r\nThank you.' });
  assert.equal(seen.status, 200);
  assert.match(seen.page, /Send this to 2 people\?/);
  assert.match(seen.page, /Moving &lt;b&gt;house/);
  assert.match(seen.page, /ana@example\.com\nben@example\.com/);
  const f = {
    app: 'erb',
    subject: 'Moving <b>house</b>',
    text: 'Sign in again.\nThank you.',
    ok: field(seen.page, 'ok'),
  };
  assert.equal(w.post('send', { ...f, text: 'Something else' }).status, 409);
  assert.equal(w.post('send', { ...f, ok: '' }).status, 409);
  w.auth.cutOffFrom(w.req(FRAN), { email: BEN, app: 'erb' });
  assert.equal(w.post('send', f).status, 409, 'the people changed');
  const now = w.post('notice', f);
  assert.equal(w.post('send', { ...f, ok: field(now.page, 'ok') }).status, 200);
  assert.equal(w.post('send', { ...f, ok: field(now.page, 'ok') }).status, 409, 'pressed twice');
  await w.pass(1);
  assert.deepEqual(
    w.out.map((m) => m.to),
    [[ANA]],
  );
  assert.match(w.out[0].text_body, /^Sign in again\.\nThank you\.\n\n--\n/);
});

test('a notice needs Fran, signed in within 10 minutes, and a preview from then too', () => {
  const w = world();
  w.invite(FRAN, ANA);
  w.signIn(ANA);
  const n = { app: 'erb', subject: 'Hi', text: 'There' };
  for (const what of ['notice', 'send', 'invite', 'test'])
    assert.equal(w.auth.mailFrom(w.req(ANA), what, 'POST', n).status, 403, what);
  assert.equal(w.auth.mailFrom({ headers: {} }, 'notice', 'GET').status, 401);
  const ok = field(w.post('notice', n).page, 'ok');
  w.t += 11 * MINUTE;
  assert.equal(w.post('send', { ...n, ok }).status, 403);
  assert.match(w.auth.mailFrom(w.req(FRAN), 'notice', 'GET').redirect, /^https:\/\/g\.example/);
  w.signIn(FRAN);
  assert.equal(w.post('send', { ...n, ok }).status, 409, 'that preview is too old');
  assert.equal(w.post('notice', { ...n, subject: 'Hi\nBcc: x@example.com' }).status, 400);
});

test('each email is tried once unless it certainly never left', async () => {
  const w = world();
  w.invite(FRAN, ANA);
  w.answer = () => {
    throw Object.assign(new TypeError('fetch failed'), { cause: { code: 'ECONNREFUSED' } });
  };
  await w.pass(3 * MINUTE);
  assert.deepEqual(w.states(), ['queued']);
  w.answer = () => {
    throw new Error('timed out');
  };
  await w.pass(6 * MINUTE);
  assert.deepEqual(w.states(), ['failed']);
  w.answer = OK;
  await w.pass(DAY);
  assert.equal(w.out.length, 2);
});

test('a restart while sending gives that email up, and never sends it twice', async () => {
  const w = world();
  w.invite(FRAN, ANA);
  let let_go;
  w.answer = () =>
    new Promise((r) => {
      let_go = () => r(OK());
    });
  w.t += 3 * MINUTE;
  const going = w.auth.mail.tick();
  await new Promise(setImmediate);
  assert.deepEqual(w.states(), ['sending']);
  w.start();
  assert.deepEqual(w.states(), ['failed']);
  await w.pass(DAY);
  assert.equal(w.out.length, 1);
  let_go();
  await going;
});

test('what SMTP2GO answers is read with care, and the key and their words stay out of the log', async () => {
  const say = async (r) => sendWith('api-secret-key-1234', { to: ANA, subject: 's', text: 't' }, async () => r);
  assert.equal((await say(OK())).state, 'sent');
  assert.equal(
    (await say(Response.json({ data: { succeeded: 0, failed: 1, failures: ['api-secret-key-1234'] } }))).state,
    'refused',
  );
  const no = await say(
    Response.json(
      { data: { error_code: 'E_ApiResponseCodes.API_EXCEPTION', error: 'key api-secret-key-1234 is wrong' } },
      { status: 400 },
    ),
  );
  assert.deepEqual(no, { state: 'refused', why: 'SMTP2GO refused it (400, E_ApiResponseCodes.API_EXCEPTION)' });
  assert.equal((await say(new Response('oops', { status: 502 }))).state, 'unsure');
  assert.equal((await say(new Response('oops'))).state, 'unsure');
  assert.equal((await say(new Response('', { status: 429 }))).state, 'again');
});

test('at most 50 a day, 40 of them invites; the rest wait', async () => {
  const w = world();
  const add = w.auth.mail.invite;
  for (let i = 0; i < 45; i++) {
    w.auth.sharing.importMembers(
      { name: 'erb', share: 'tree', shareDepth: 2 },
      { people: [{ email: `p${i}@example.com`, invited_by: FRAN }] },
    );
    add({ by: FRAN, app: 'erb', email: `p${i}@example.com` });
  }
  await w.pass(3 * MINUTE);
  assert.equal(w.out.length, 40);
  assert.match(
    w.auth.mail.preview({ app: 'erb', subject: 'a', text: 'b' }).message,
    /45 people, and Hetu can send 5 more/,
  );
  await w.pass(DAY + 1);
  assert.equal(w.out.length, 45);
});

test('a notice counts what is still waiting to go', () => {
  const w = world();
  w.auth.sharing.importMembers(
    { name: 'erb', share: 'tree', shareDepth: 2 },
    { people: Array.from({ length: 30 }, (_, i) => ({ email: `p${i}@example.com`, invited_by: FRAN })) },
  );
  const send = (n) => w.post('send', { ...n, ok: field(w.post('notice', n).page, 'ok') });
  assert.equal(send({ app: 'erb', subject: 'One', text: 'x' }).status, 200);
  assert.match(
    w.post('notice', { app: 'erb', subject: 'Two', text: 'x' }).page,
    /30 people, and Hetu can send 20 more/,
  );
});

test('email that breaks never stands in the way of a cut-off, an invitation or signing in', () => {
  const w = world();
  w.invite(FRAN, ANA);
  w.signIn(ANA);
  const token = w.auth._testGrant(ANA, 'erb', ERB);
  w.db.exec('DROP TABLE mail');
  assert.equal(w.auth.cutOffFrom(w.req(FRAN), { email: ANA, app: 'erb' }).status, 200);
  assert.equal(w.auth.verify(w.req(ANA), 'erb').status, 401);
  assert.throws(() =>
    w.auth.tokenGrant({ grant_type: 'refresh_token', refresh_token: token.refresh, client_id: token.client }),
  );
  assert.equal(w.db.prepare('SELECT COUNT(*) AS n FROM sessions WHERE email = ?').get(ANA).n, 0);
  const r = w.invite(FRAN, BEN);
  assert.equal(r.status, 200);
  assert.match(r.message, /can now sign in to erb.*let them know yourself/);
  // An automatic one raises its alert first.
  w.signIn(BEN, '203.0.113.2');
  w.signIn(BEN, '203.0.113.3');
  w.signIn(BEN, '203.0.113.4');
  assert.equal(w.db.prepare('SELECT COUNT(*) AS n FROM sessions WHERE email = ?').get(BEN).n, 0);
});

test('email that can’t start leaves sign-in as it is', () => {
  const db = new DatabaseSync(':memory:');
  db.exec('CREATE TABLE mail (other TEXT)');
  const w = world({ db });
  assert.equal(w.auth.mail, null);
  assert.equal(w.auth.verify(w.req(FRAN), 'erb').status, 200);
});

test('bringing people over emails nobody', async () => {
  const w = world();
  w.auth.admin.import({ app: 'erb', people: [{ email: ANA }] });
  await w.pass(DAY);
  assert.equal(w.rows().length, 0);
});

test('Fran hears about automatic cut-offs, 20 a day and then once that there were more', async () => {
  const w = world();
  w.invite(FRAN, ANA);
  w.signIn(ANA, '203.0.113.2');
  w.signIn(ANA, '203.0.113.3');
  w.signIn(ANA, '203.0.113.4');
  await w.pass(3 * MINUTE);
  assert.deepEqual(
    w.out.map((m) => [m.to[0], m.subject]),
    [[FRAN, 'Hetu cut someone off']],
    'and the invite was called off',
  );
  assert.match(w.out[0].text_body, /signed in from 3 places within an hour/);
  for (let i = 0; i < 30; i++)
    w.auth.mail.alert({ kind: 'auto-cutoff', email: BEN, app: 'erb', reason: 'x', people: [] });
  await w.pass(1);
  assert.equal(w.out.length, 21);
  assert.match(w.out.at(-1).subject, /left out/);
});

test('a nearly full disk is emailed to the owner', async () => {
  const w = world();
  w.auth.mail.alert({ kind: 'disk', used: 81e9, all: 100e9 });
  await w.pass(1);
  assert.deepEqual(
    w.out.map((m) => m.to[0]),
    [FRAN],
  );
  assert.match(w.out[0].subject, /disk is nearly full/);
  assert.match(w.out[0].text_body, /81% full: 81 of 100 GB/);
});

test('only one plain address is ever a recipient', () => {
  assert.ok(oneAddress('a.b+c@example.co.uk'));
  for (const bad of [
    'a@example.com\n',
    'a@example.com,b@example.com',
    'A <a@example.com>',
    'a@example.com b@example.com',
    'a\r\nBcc:b@example.com',
    'a\x00@example.com',
    '(x)a@example.com',
    '',
    null,
    ['a@example.com'],
  ])
    assert.ok(!oneAddress(bad), JSON.stringify(bad));
});

test('a bad key turns off email and nothing else', () => {
  const DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'hetu-mail-'));
  const cfg = { ...ENV, DATA_DIR, BASE_URL: 'https://hetu.home.test' };
  assert.equal(setup({ ...cfg, SMTP2GO_API_KEY: 'has a space in it, so no' }).auth.mail, null);
  assert.ok(setup({ ...cfg, SMTP2GO_API_KEY: 'api-0123456789abcdef' }).auth.mail);
  assert.equal(fs.statSync(path.join(DATA_DIR, 'mail-secret')).mode & 0o777, 0o600);
});

test('over http: forms from another home.test app are refused, and a mail app’s own Unsubscribe works', async (t) => {
  const mail = { key: 'api-0123456789abcdef', secret: 'm'.repeat(64), fetchImpl: async () => OK() };
  const { call, confirmed, auth, db } = await bootAuth(t, { env: ENV, mail });
  await call('/login?check=notice&rd=/');
  assert.equal((await call('/mail/notice')).status, 200);
  const evil = { origin: 'https://erb.home.test' };
  for (const p of ['/mail/notice', '/mail/notice/send', '/mail/invite', '/mail/test'])
    assert.equal((await call(p, { method: 'POST', form: {}, headers: evil })).status, 403, p);
  assert.equal((await call('/mail/test', { method: 'POST', form: {} })).status, 200);
  assert.equal((await call('/mail/invite')).status, 404, 'a GET does nothing');
  await confirmed('/invite', { app: 'erb', email: ANA });
  const { code } = db.prepare("SELECT code FROM mail WHERE kind = 'invite'").get();
  const r = await fetch(new URL(`/mail/stop/${code}`, (await call('/healthz')).url), {
    method: 'POST',
    body: (() => {
      const f = new FormData();
      f.set('List-Unsubscribe', 'One-Click');
      return f;
    })(),
  });
  assert.equal(r.status, 200);
  assert.equal(r.headers.get('referrer-policy'), 'no-referrer');
  assert.deepEqual(auth.mail.person(code), { stopped: true });
  assert.equal(
    (await call(`/mail/stop/${code}`, { method: 'POST', form: { again: '1' }, headers: { origin: 'null' } })).status,
    200,
  );
  assert.deepEqual(auth.mail.person(code), { stopped: false });
});
