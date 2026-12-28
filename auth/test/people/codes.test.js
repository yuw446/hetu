// Invite codes (src/people/codes.js): who one lets in, and who it doesn't.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { makeCodes, lettersOf, LASTS, WRONG } from '../../src/people/codes.js';
import { bootAuth, POLICY_ENV } from '../helpers.js';

const FRAN = 'fran@example.com',
  HOUR = 3600_000;

function world() {
  const w = {
    t: 1_800_000_000_000,
    in: new Map(),
    blocked: new Set(),
    told: [],
    room: 50,
    may: new Set(['erb', 'invento']),
  };
  w.db = new DatabaseSync(':memory:');
  w.codes = makeCodes({
    db: w.db,
    secret: 's'.repeat(64),
    now: () => w.t,
    may: (by, app) => by === FRAN && w.may.has(app),
    isOwner: (e) => e === FRAN,
    blocked: (e) => w.blocked.has(e),
    signedUp: (e) => e === FRAN || (w.in.has(e) && !w.blocked.has(e)),
    room: () => w.room - w.in.size,
    admit: (by, e, apps) => w.in.set(e, [...(w.in.get(e) || []), ...apps]),
    told: (e) => w.told.push(e),
  });
  w.make = (more = {}) => w.codes.create(FRAN, { apps: '', most: '1', lasts: 'day', ...more }).id;
  w.see = (id) => w.codes.get(FRAN, id);
  w.letters = (id) => w.codes.reveal(FRAN, id);
  w.come = (id, who) => w.codes.arrive(id, `${who}@example.com`).state;
  return w;
}

test('a code for one person lets the first one in, and nobody after', () => {
  const w = world(),
    id = w.make(),
    letters = w.letters(id);
  assert.match(letters, /^[0-9A-HJKMNP-TV-Z]{4}(-[0-9A-HJKMNP-TV-Z]{4}){2}$/);
  assert.equal(w.codes.find(letters).id, id);
  assert.equal(w.come(id, 'ana'), 'in');
  assert.deepEqual([...w.in], [['ana@example.com', []]]);
  assert.equal(w.come(id, 'ben'), 'no', 'also one who was on the way when it was used');
  assert.equal(w.in.size, 1);
  assert.equal(w.come(id, 'ana'), 'already');
  assert.deepEqual(w.told, [{ email: 'ana@example.com', by: FRAN, waits: false, code: id }]);
  assert.deepEqual(w.codes.list(FRAN), [], 'a used one leaves the list');
  assert.equal(w.letters(id), '');
  assert.equal(w.see(id).people.length, 1);
  assert.equal(JSON.stringify(w.see(id)).includes(letters), false);
});

test('one with an app in it, or for longer than a day, waits like the others', () => {
  for (const more of [{ apps: 'erb' }, { lasts: 'week' }]) {
    const w = world(),
      id = w.make(more);
    assert.equal(w.come(id, 'ana'), 'waits');
    assert.equal(w.come(id, 'ben'), 'no', 'no more wait than there are places');
    assert.equal(w.in.size, 0);
    assert.equal(w.codes.answer(FRAN, w.see(id).people[0].id, true).ok, true);
    assert.deepEqual(w.in.get('ana@example.com'), more.apps ? ['erb'] : []);
  }
});

test('with a code for several each one waits, and only a yes lets them in', () => {
  const w = world(),
    id = w.make({ most: '3' });
  for (const who of ['ana', 'ben', 'cy']) assert.equal(w.come(id, who), 'waits');
  assert.equal(w.come(id, 'ana'), 'waits');
  assert.equal(w.told.length, 3, 'coming back is no news');
  assert.equal(w.in.size, 0);
  const [ana, ben, cy] = w.see(id).people.map((p) => p.id);
  assert.equal(w.codes.waiting('ben@example.com', ana), null);
  assert.equal(w.codes.answer(FRAN, ana, true).ok, true);
  assert.equal(w.codes.answer(FRAN, ana, true).ok, false, 'once');
  assert.equal(w.codes.answer(FRAN, ben, false).ok, true);
  assert.equal(w.come(id, 'ben'), 'no', 'a no holds for that code');
  assert.equal(w.codes.answer(FRAN, cy, true).ok, true);
  assert.deepEqual([...w.in.keys()], ['ana@example.com', 'cy@example.com']);
  assert.equal(w.come(id, 'dee'), 'waits', 'the place of the one who got a no');
  w.t += 24 * HOUR;
  w.codes.tidy();
  assert.deepEqual(
    w.see(id).people.map((p) => p.email),
    ['ana@example.com', 'cy@example.com'],
    'who wasn’t let in is forgotten',
  );
});

test('no more wait than places left, and no more are here by code than the server is set to take', () => {
  const w = world(),
    id = w.make({ most: '2' });
  assert.deepEqual(
    ['ana', 'ben', 'cy'].map((x) => w.come(id, x)),
    ['waits', 'waits', 'no'],
  );
  w.room = 1;
  const straight = w.make();
  assert.deepEqual(
    w.see(id).people.map((x) => w.codes.answer(FRAN, x.id, true).ok),
    [true, false],
  );
  assert.equal(w.come(straight, 'dee'), 'no');
  assert.equal(w.codes.create(FRAN, { apps: '', most: '1', lasts: 'day' }).ok, false);
  assert.equal(w.in.size, 1);
});

test('ended, cancelled, cut off, or not Fran’s to give any more: nobody gets in', () => {
  const w = world(),
    old = w.make({ lasts: 'hour' }),
    before = w.letters(old);
  w.t += HOUR;
  assert.equal(w.codes.find(before).ok, false);
  assert.equal(w.come(old, 'ana'), 'no', 'also when it ended while they signed in');

  const off = w.make({ most: '3' }),
    said = w.letters(off);
  w.come(off, 'ana');
  const [ana] = w.see(off).people;
  assert.equal(w.codes.end('ben@example.com', off), false);
  assert.equal(w.codes.end(FRAN, off), true);
  assert.equal(w.codes.find(said).ok, false);
  assert.equal(w.come(off, 'ana'), 'no');
  assert.equal(w.codes.answer(FRAN, ana.id, true).ok, false);

  const id = w.make({ apps: 'erb' });
  w.blocked.add('mal@example.com');
  assert.equal(w.come(id, 'mal'), 'no');
  assert.equal(w.see(id).left, 1, 'and it isn’t used up');
  w.may.delete('erb');
  assert.equal(w.come(id, 'ana'), 'no');
  assert.equal(w.in.size, 0);
});

test('someone who’s here already uses nothing up, and gets nothing', () => {
  const w = world(),
    id = w.make({ apps: 'erb' });
  w.in.set('ana@example.com', []);
  assert.deepEqual(w.codes.arrive(id, 'ana@example.com'), { state: 'already', apps: ['erb'] });
  assert.equal(w.codes.arrive(id, FRAN).state, 'already');
  assert.equal(w.see(id).left, 1);
  assert.deepEqual(w.in.get('ana@example.com'), []);
  assert.deepEqual([w.see(id).people, w.told], [[], []]);
});

test('guessing stops after 10 wrong ones from one address, and the database doesn’t give a code away', () => {
  const w = world(),
    letters = w.letters(w.make());
  for (let i = 0; i < 10; i++) assert.equal(w.codes.find('0000-0000-0000', '1.2.3.4').why, WRONG);
  assert.equal(w.codes.find(letters, '1.2.3.4').status, 429);
  assert.equal(w.codes.find(letters, '5.6.7.8').ok, true);
  for (let i = 0; i < 10; i++) w.codes.find('x', `2001:db8:1:2::${i + 1}`);
  assert.equal(w.codes.find(letters, '2001:db8:1:2:ffff::9').status, 429, 'a home’s IPv6 addresses count as one');
  assert.equal(w.codes.find(letters, '2001:db8:1:3::1').ok, true);
  for (let i = 0; i < 280; i++) w.codes.find('x', `10.0.${i}.1`);
  assert.equal(w.codes.find('x', '5.6.7.8').status, 429, 'and everyone together has a limit');
  assert.equal(w.codes.find(letters, '5.6.7.8').ok, true, 'which doesn’t keep out a friend whose code is right');
  assert.equal(w.codes.find(letters, '1.2.3.4').status, 429, 'an address that used up its own still waits');
  w.t += 10 * 60_000;
  assert.equal(w.codes.find(letters, '1.2.3.4').ok, true);
  const rows = JSON.stringify([
    w.db.prepare('SELECT * FROM codes').all(),
    w.db.prepare('SELECT * FROM code_people').all(),
  ]);
  assert.equal(rows.includes(letters.replaceAll('-', '')), false);
  assert.equal(lettersOf(' abcd efgh-jkm0 '), 'ABCDEFGHJKM0');
  assert.equal(lettersOf('oiIL-0000-0000'), '011100000000');
  for (const no of ['', null, 'ABCD', 'ABCD-EFGH-JKMU', 'ABCD-EFGH-JKMNP']) assert.equal(lettersOf(no), '');
});

test('what a code can be, and how many', () => {
  const w = world(),
    no = (more, by = FRAN) => w.codes.create(by, { apps: '', most: '1', lasts: 'day', ...more }).ok;
  assert.equal(no({}, 'ana@example.com'), false);
  assert.equal(no({ apps: 'hetu' }), false);
  for (const most of ['0', '21', '1.5', '', 'x']) assert.equal(no({ most }), false, most);
  for (const lasts of ['year', '', 'toString']) assert.equal(no({ lasts }), false, lasts);
  for (let i = 0; i < 10; i++) assert.ok(w.make());
  assert.equal(no({}), false);
  w.t += LASTS.day[0];
  assert.equal(no({}), true);
});

// ---------- over the web, with a pretend Google ----------
async function site(t) {
  let who = FRAN;
  const google = { verified: true };
  const fetchImpl = async () =>
    Response.json({
      id_token: `x.${Buffer.from(JSON.stringify({ iss: 'https://accounts.google.com', aud: 'gid', exp: Math.floor(Date.now() / 1000) + 60, email: who, email_verified: google.verified })).toString('base64url')}.y`,
    });
  const w = await bootAuth(t, {
    dev: '',
    env: {
      ...POLICY_ENV,
      SIGNIN_EMAILS: FRAN,
      OWNER_EMAILS: FRAN,
      APP_ERB_EMAILS: FRAN,
      APP_ERB_HOSTS: 'erb.home.test',
      APP_ERB_SHARE: 'tree',
    },
    google: {
      clientId: 'gid',
      secret: 'gs',
      authUrl: 'https://accounts.google.test/auth',
      tokenUrl: 'https://oauth.google.test/token',
    },
    fetchImpl,
  });
  const jars = new Map();
  /** Be someone else, in a browser of their own. */
  const as = (email) => {
    jars.set(who, [...w.jar]);
    w.jar.clear();
    for (const [k, v] of jars.get(email) || []) w.jar.set(k, v);
    who = email;
  };
  const back = async (r) => {
    assert.equal(r.status, 302);
    const state = new URL(r.headers.get('location')).searchParams.get('state');
    return w.call(`/auth/google/callback?state=${state}&code=c`);
  };
  const post = (p, form = {}, headers = {}) => w.call(p, { method: 'POST', form, headers });
  /** Something that asks for a check, passed by signing in with Google again. */
  const pass = async (r) => {
    const id = (await r.text()).match(/\/confirm\/([\w-]{24})/)[1];
    await back(await w.call(`/login?check=invite&of=${id}&rd=/confirm/${id}`));
    return post(`/confirm/${id}`);
  };
  const make = async (form) => {
    const r = await pass(await post('/codes', form));
    assert.equal(r.status, 200);
    const page = await r.text(),
      at = /data-at="(\/codes\/[\w-]{24})"/.exec(page)[1];
    return { at, id: at.slice(7), page, letters: /class="letters">([\w-]{14})</.exec(page)[1] };
  };
  await back(await w.call('/login?rd=/'));
  const join = (code) => post('/join', { code, go: '1' });
  return { ...w, google, as, back, post, pass, make, join };
}

test('Fran makes a code after a check, and a friend signs in with it', async (t) => {
  const w = await site(t);
  let r = await w.post('/codes', { most: '1', lasts: 'day' });
  assert.equal(r.status, 403);
  assert.match(await r.text(), /invites 1 person to Hetu\. It works for 1 day\.[\s\S]*straight in/);
  assert.equal(w.db.prepare('SELECT COUNT(*) AS n FROM codes').get().n, 0, 'nothing is made before the check');
  const c = await w.make({ most: '1', lasts: 'day' });

  // Whoever has only a copy of their session's cookie sees no letters, and can't get them.
  for (const p of [c.at, '/account']) assert.equal((await (await w.call(p)).text()).includes(c.letters), false, p);
  r = await w.post('/codes/show', { id: c.id });
  assert.equal(r.status, 403);
  assert.match(await (await w.pass(r)).text(), new RegExp(c.letters));

  w.as('ana@example.com');
  r = await w.back(await w.call('/login'));
  assert.equal(r.status, 400, 'without a code they aren’t let in');
  r = await w.post('/join', { code: c.letters.toLowerCase() });
  assert.equal(r.status, 200);
  assert.match(await r.text(), /Fran invites you to Hetu</);
  r = await w.back(await w.join(c.letters));
  assert.equal(r.status, 302);
  assert.equal((await w.call('/account')).status, 200);
  assert.equal((await w.call('/verify?app=erb')).status, 403);
  assert.equal((await w.call('/verify?app=hetu')).status, 403);
  assert.equal(
    w.auth.isOwner('ana@example.com') || w.auth.mayConnect('ana@example.com'),
    false,
    'nor an AI on their boards',
  );
  assert.doesNotMatch(await (await w.call('/account')).text(), /Invite with a code|name="email"/);
  assert.equal((await w.call(c.at)).status, 404);
  assert.equal((await w.post('/codes', { most: '1', lasts: 'day' })).status, 404);

  w.as('ben@example.com');
  assert.equal((await w.back(await w.join(c.letters))).status, 400);
  assert.equal((await w.call('/verify?app=erb')).status, 401);

  // Cut off, all who came by it: they're out, and no code lets them back in.
  w.as(FRAN);
  assert.match(await (await w.call(c.at)).text(), /ana@example\.com[\s\S]*Cut off/);
  assert.match(await (await w.post('/codes/cutoff', { id: c.id })).text(), /Cut off ana@example\.com/);
  const again = await w.make({ most: '1', lasts: 'day' });
  w.as('ana@example.com');
  assert.equal((await w.call('/verify?app=erb')).status, 401);
  assert.equal((await w.back(await w.join(again.letters))).status, 400);
});

test('two who come at once with a code for one: one gets in. An unconfirmed address, or a code cancelled on the way, doesn’t', async (t) => {
  const w = await site(t),
    c = await w.make({ most: '1', lasts: 'day' }),
    off = await w.make({ most: '1', lasts: 'day' });
  w.as('una@example.com');
  w.google.verified = false;
  assert.equal((await w.back(await w.join(c.letters))).status, 400);
  w.google.verified = true;
  w.as('ana@example.com');
  const ana = await w.join(c.letters);
  w.as('ben@example.com');
  const late = await w.join(off.letters);
  w.as(FRAN);
  assert.equal((await w.post('/codes/end', { id: off.id })).status, 302);
  w.as('ben@example.com');
  assert.equal((await w.back(late)).status, 400);
  assert.equal((await w.back(await w.join(c.letters))).status, 302);
  w.as('ana@example.com');
  assert.equal((await w.back(ana)).status, 400);
});

test('hetu can’t be in a code, and someone who’s in gets no app by one', async (t) => {
  const w = await site(t);
  assert.equal((await w.post('/codes', { most: '1', lasts: 'day', app_hetu: '1' })).status, 400);
  assert.equal((await w.post('/codes', { most: '1', lasts: 'day', app_nope: '1' })).status, 400);
  const one = await w.make({ most: '1', lasts: 'day' }),
    erb = await w.make({ most: '1', lasts: 'day', app_erb: '1' });
  w.as('ana@example.com');
  await w.back(await w.join(one.letters));
  const r = await w.back(await w.join(erb.letters));
  assert.match(r.headers.get('location'), /\/join\/already$/);
  assert.equal((await w.call('/verify?app=erb')).status, 403);
});

test('with a code for several, a friend waits until Fran passes a check for them', async (t) => {
  const w = await site(t),
    c = await w.make({ most: '3', lasts: 'week' });
  w.as('ana@example.com');
  let r = await w.back(await w.join(c.letters));
  assert.equal(r.status, 200);
  assert.match(await r.text(), /has to say yes/);
  assert.equal((await w.call('/verify?app=invento')).status, 401);

  w.as(FRAN);
  const account = await (await w.call('/account')).text(),
    id = /action="\/codes\/answer"><input type="hidden" name="id" value="([\w-]{24})"/.exec(account)[1];
  r = await w.post('/codes/answer', { id, yes: '1' });
  assert.equal(r.status, 403);
  w.as('ana@example.com');
  assert.equal((await w.back(await w.join(c.letters))).status, 200, 'the press alone lets nobody in');
  w.as(FRAN);
  assert.equal((await w.pass(await w.post('/codes/answer', { id, yes: '1' }))).status, 303);
  w.as('ana@example.com');
  assert.equal((await w.back(await w.call('/login'))).status, 302);
  assert.equal(w.auth.sharing.member('ana@example.com', { name: 'erb', share: 'tree' }), null, 'and gets no app');
});

test('codes can’t be made or used from another site, and aren’t in the sign-in’s address', async (t) => {
  const w = await site(t);
  for (const p of ['/codes', '/codes/show', '/codes/answer', '/codes/end', '/codes/cutoff', '/join'])
    assert.equal((await w.post(p, {}, { origin: 'https://erb.home.test' })).status, 403, p);
  const c = await w.make({ most: '1', lasts: 'hour' });
  const r = await w.join(c.letters);
  assert.equal(r.headers.get('location').includes(c.letters), false);
  assert.equal((await w.post('/join', { code: 'nope' })).status, 400);
  assert.equal((await w.post('/codes/end', { id: c.id })).status, 302);
  assert.match(await (await w.call(c.at)).text(), /Cancelled/);
  assert.equal((await w.join(c.letters)).status, 400);
});
