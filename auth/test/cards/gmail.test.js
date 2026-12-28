import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { makeDesk } from '../../src/boards/desk.js';
import { BACK, SCOPE, letter, makeGmail } from '../../src/cards/gmail.js';
import { mailsOf, rowGuests, signOf, typedGuests } from '../../desk/cards/gmail-rules.js';
import { portsOf } from '../../desk/cords/patch.js';
import { POLICY_ENV, bootAuth } from '../helpers.js';

const E = 'fran@example.com',
  ID = 'the-client',
  TOKEN = '1//the-refresh-token';
const GOOGLE = {
  clientId: ID,
  secret: 'the-secret',
  authUrl: 'https://accounts.google.com/o/oauth2/v2/auth',
  tokenUrl: 'https://oauth2.googleapis.com/token',
};
const idToken = (c = {}) =>
  `x.${Buffer.from(JSON.stringify({ aud: ID, email: 'al.home@example.com', email_verified: true, ...c })).toString('base64url')}.x`;
const mail = (key, to = `${key}@example.com`, text = 'Hi') => ({ key, to, subject: 'Koi night', text });
/** What a draft that went to Gmail says: { head, body }. */
const readRaw = (body) => {
  const [head, text] = Buffer.from(JSON.parse(body).message.raw, 'base64url').toString().split('\r\n\r\n');
  return { head, body: Buffer.from(text, 'base64').toString() };
};

/** Hetu with a Gmail card, and a pretend Google. answer(method, url, body): what Gmail says, or nothing for a draft that works. */
function boot({ answer = () => null, token = {}, more = {} } = {}) {
  const db = more.db || new DatabaseSync(':memory:'),
    desk = makeDesk({ db }),
    sent = [],
    x = { answer, token, may: true, t: 1_000_000 };
  let n = 0;
  if (!more.db) {
    const [b] = desk.list(E);
    desk.put(E, b.id, {
      name: 'Desk',
      version: b.version,
      layout: { panes: [{ id: 'mail', app: 'gmail', x: 0, y: 0, w: 600, h: 400 }], cables: [] },
    });
  }
  const fetchImpl = async (url, o) => {
    sent.push({ method: o.method, url, body: String(o.body), headers: o.headers });
    if (url === GOOGLE.tokenUrl) {
      const f = new URLSearchParams(String(o.body));
      return Response.json(
        x.token.error
          ? x.token
          : {
              access_token: `pass-${sent.length}`,
              expires_in: 3600,
              scope: `openid ${SCOPE}`,
              id_token: idToken(),
              ...(f.get('grant_type') === 'authorization_code' ? { refresh_token: TOKEN } : {}),
              ...x.token,
            },
        { status: x.token.error ? 400 : 200 },
      );
    }
    if (url.endsWith('/revoke')) return new Response('');
    const r = x.answer(o.method, url, o.body);
    if (r) return r;
    return Response.json({ id: o.method === 'PUT' ? url.split('/').at(-1) : `r-${++n}`, message: { id: 'm' } });
  };
  const gmail = makeGmail({
    db,
    desk,
    google: GOOGLE,
    secret: Buffer.alloc(32, 7),
    base: 'https://hetu.example',
    may: () => x.may,
    fetchImpl,
    now: () => x.t,
    ...more,
  });
  const connect = async (session = 's1') => {
    const state = new URL(gmail.begin(E, session).go).searchParams.get('state');
    return gmail.finish(E, session, new URLSearchParams({ state, code: 'c' }));
  };
  return {
    db,
    desk,
    gmail,
    sent,
    x,
    connect,
    toGmail: () => sent.filter((s) => s.url.startsWith('https://gmail.')),
    make: (mails) => gmail.make(E, 'mail', mails, 'al.home@example.com'),
  };
}

test('each guest gets their own words, name and link', () => {
  const guests = rowGuests(
    JSON.stringify([
      { id: 'r1', Name: 'Bao', Email: 'bao@example.com' },
      { id: 'r2', Name: 'Ines', Email: 'ines@example.com' },
      { id: 'r3', Name: 'Marek', Email: 'marek@' },
      { id: 'r4', Name: 'Bao too', Email: 'BAO@example.com' },
      { id: 'r5', Name: 'Kit', Email: '' },
    ]),
  );
  const links = JSON.stringify([
    { id: 'r2', Name: 'Ines', Link: 'https://hetu.example/i/2' },
    { id: 'r1', Name: 'Bao', Link: 'https://hetu.example/i/1' },
  ]);
  const all = mailsOf({ subject: 'Koi night, {name}', words: 'Hi {name}: {link}', guests, links });
  assert.deepEqual(
    all.map((m) => m.no),
    ['', '', 'Not an email address', 'Same address as above', 'No email'],
  );
  assert.deepEqual(
    [all[0].subject, all[0].text, all[1].text],
    ['Koi night, Bao', 'Hi Bao: https://hetu.example/i/1', 'Hi Ines: https://hetu.example/i/2'],
  );
  assert.match(
    mailsOf({ subject: 's', words: 'Come over', guests, links })[0].text,
    /^Come over\n\nhttps:\/\/hetu\.example\/i\/1$/,
    'a link is never left out',
  );
  assert.equal(mailsOf({ subject: 's', words: 'x', guests: [guests[0]], links: '' })[0].no, 'No link yet');
  assert.equal(mailsOf({ subject: 's', words: 'x', guests: [guests[0]] })[0].no, '');
  assert.deepEqual(
    typedGuests('Bao bao@example.com\nInes Ruiz <ines@example.com>\nkit@example.com\nMarek').map((g) => [g.name, g.to]),
    [
      ['Bao', 'bao@example.com'],
      ['Ines Ruiz', 'ines@example.com'],
      ['', 'kit@example.com'],
      ['Marek', ''],
    ],
  );
  const sly = mailsOf({
    subject: 'x',
    words: '{name}',
    guests: [{ key: 'a', name: '{link}', to: 'a@example.com' }],
    links: JSON.stringify([{ Name: '', Link: 'https://hetu.example/i/9' }]),
  })[0];
  assert.match(sly.text, /^\{link\}/, 'a name isn’t filled in again');
});

test('an email is one email to one address, whatever is typed', () => {
  const raw = letter({
      to: 'bao@example.com',
      subject: 'Koi 之夜 '.repeat(20) + '\r\nBcc: x@example.com',
      text: 'Hi\n之夜',
    }),
    [head, body] = raw.split('\r\n\r\n');
  assert.doesNotMatch(head, /^Bcc/im);
  assert.ok(head.split('\r\n').every((l) => l.length < 79));
  assert.equal(Buffer.from(body, 'base64').toString(), 'Hi\r\n之夜');
  const back = [...head.matchAll(/=\?UTF-8\?B\?([^?]*)\?=/g)]
    .map((m) => Buffer.from(m[1], 'base64').toString())
    .join('');
  assert.match(back, /^Koi 之夜 Koi 之夜/);
  assert.doesNotMatch(back, /\ufffd/);
  for (const to of ['a@b.co, c@d.co', 'a@b.co\r\nBcc: c@d.co', 'A <a@b.co>', '"a b"@b.co', 'a@b', ''])
    assert.throws(() => letter({ to, subject: 's', text: 't' }), to);
});

test('drafts are made once, changed when the email changes, and nothing is ever sent', async () => {
  const g = boot();
  assert.equal(await g.connect(), '');
  let r = await g.make([mail('bao'), mail('ines')]);
  assert.deepEqual([r.status, r.made, r.trouble], [200, 2, undefined]);
  assert.deepEqual(readRaw(g.toGmail()[0].body), {
    head: 'To: bao@example.com\r\nSubject: Koi night\r\nMIME-Version: 1.0\r\nContent-Type: text/plain; charset=UTF-8\r\nContent-Transfer-Encoding: base64',
    body: 'Hi',
  });
  r = await g.make([mail('bao'), mail('ines')]);
  assert.equal(r.made + r.changed, 0);
  assert.equal(g.toGmail().length, 2);
  r = await g.make([mail('bao'), mail('ines', 'ines@example.com', 'Hello')]);
  assert.deepEqual([r.made, r.changed], [0, 1]);
  assert.equal(r.drafts.ines.sign, signOf(mail('ines', 'ines@example.com', 'Hello')));
  assert.deepEqual(
    g.toGmail().map((s) => `${s.method} ${new URL(s.url).pathname}`),
    ['POST /gmail/v1/users/me/drafts', 'POST /gmail/v1/users/me/drafts', 'PUT /gmail/v1/users/me/drafts/r-2'],
  );
  assert.ok(!JSON.stringify(g.gmail.state(E, 'mail')).includes('pass-'));
  assert.ok(!JSON.stringify(g.gmail.state(E, 'mail')).includes(TOKEN));
});

test('one that was sent or deleted, or may be there already, waits for a press', async () => {
  const g = boot();
  await g.connect();
  await g.make([mail('bao')]);
  g.x.answer = (m) => (m === 'PUT' ? Response.json({}, { status: 404 }) : null);
  let r = await g.make([mail('bao', 'bao@example.com', 'New')]);
  assert.equal(r.drafts.bao.state, 'gone');
  const before = g.toGmail().length;
  await g.make([mail('bao', 'bao@example.com', 'New')]);
  assert.equal(g.toGmail().length, before);
  r = await g.make([{ ...mail('bao', 'bao@example.com', 'New'), again: true }]);
  assert.deepEqual([r.made, r.drafts.bao.state], [1, 'made']);
  g.x.answer = () => {
    throw new TypeError('fetch failed');
  };
  r = await g.make([mail('ines'), mail('kit')]);
  assert.equal(r.drafts.ines.state, 'unsure');
  assert.equal(r.drafts.kit, undefined);
  assert.match(r.trouble, /may or may not/);
  g.x.answer = () => null;
  r = await g.make([mail('ines'), mail('kit')]);
  assert.deepEqual([r.made, r.drafts.ines.state], [1, 'unsure']);
  g.x.answer = () =>
    Response.json(
      { error: { status: 'PERMISSION_DENIED', details: [{ reason: 'SERVICE_DISABLED' }] } },
      { status: 403 },
    );
  r = await g.make([mail('lou')]);
  assert.equal(r.drafts.lou, undefined, 'turned down is not made');
  assert.match(r.trouble, /isn’t switched on/);
});

test('only the browser that began it can connect Gmail, and only for drafts', async () => {
  const g = boot(),
    u = new URL(g.gmail.begin(E, 's1').go),
    at = (state) => new URLSearchParams({ state, code: 'c' }),
    mine = at(u.searchParams.get('state'));
  assert.deepEqual(
    [
      g.gmail.began(E, 's1', mine),
      g.gmail.began(E, 's2', mine),
      g.gmail.began('x@example.com', 's1', mine),
      g.gmail.began(E, 's1', at('made-up')),
    ],
    [true, false, false, false],
    'only a known one is written down',
  );
  assert.deepEqual(
    [
      u.searchParams.get('scope'),
      u.searchParams.get('access_type'),
      u.searchParams.get('redirect_uri'),
      u.searchParams.get('code_challenge_method'),
    ],
    [`openid email ${SCOPE}`, 'offline', `https://hetu.example${BACK}`, 'S256'],
  );
  assert.match(await g.gmail.finish(E, 's2', at(u.searchParams.get('state'))), /started somewhere else/);
  assert.match(
    await g.gmail.finish(E, 's1', at(u.searchParams.get('state'))),
    /started somewhere else/,
    'and it’s used up',
  );
  assert.match(await g.gmail.finish(E, 's1', at('')), /started somewhere else/);
  assert.equal(g.sent.length, 0);
  g.x.token = { scope: 'openid' };
  assert.match(await g.connect(), /wasn’t ticked/);
  g.x.token = { id_token: idToken({ aud: 'other' }) };
  assert.match(await g.connect(), /which account/);
  g.x.token = { refresh_token: '' };
  assert.match(await g.connect(), /an hour only/);
  assert.equal(g.gmail.state(E, 'mail').account, '');
  assert.equal((await g.make([mail('bao')])).status, 409);
  g.x.may = false;
  assert.equal(g.gmail.begin(E, 's1').status, 403);
});

test('what Google gave is sealed, ends when Google says so, and is taken back on disconnecting', async () => {
  const g = boot();
  await g.connect();
  const box = Buffer.from(g.db.prepare('SELECT box FROM desk_gmail').get().box);
  assert.ok(!box.includes(TOKEN));
  g.x.t += 2 * 3600_000;
  await g.make([mail('bao')]);
  assert.ok(g.sent.some((s) => s.body.includes('grant_type=refresh_token')));
  assert.deepEqual(await g.gmail.disconnect(E), { status: 200, ended: true });
  assert.equal(g.sent.at(-1).body, new URLSearchParams({ token: TOKEN }).toString());
  assert.equal(g.gmail.state(E, 'mail').account, '');
  await g.connect();
  g.x.t += 2 * 3600_000;
  g.x.token = { error: 'invalid_grant' };
  assert.match((await g.make([mail('ines')])).trouble, /Connect Gmail again/);
  assert.equal(g.gmail.state(E, 'mail').account, '');
  g.x.token = {};
  await g.connect();
  g.db.prepare('UPDATE desk_gmail SET account = ?').run('other@gmail.com');
  g.x.t += 2 * 3600_000;
  assert.match((await g.gmail.make(E, 'mail', [mail('kit')], 'other@gmail.com')).trouble, /can’t open/);
});

test('two weeks without a draft end the connection, here and at Google', async () => {
  const told = [],
    trail = {
      act: () => 'a1',
      tell: (e) => told.push(e),
      around: (e, go) => {
        told.push(e);
        return go();
      },
    },
    g = boot({ more: { trail } }),
    day = 24 * 3600_000;
  await g.connect();
  g.x.t += 13 * day;
  await g.make([mail('bao')]);
  g.x.t += 13 * day;
  g.gmail.tidy();
  assert.equal(g.gmail.state(E, 'mail').account, 'al.home@example.com', 'a draft starts the two weeks again');
  g.x.t += 2 * day;
  g.gmail.tidy();
  await new Promise(setImmediate);
  assert.equal(g.gmail.state(E, 'mail').account, '');
  assert.match(g.sent.at(-1).url, /\/revoke$/);
  assert.deepEqual(told.at(-1), { do: 'gmail-disconnected', who: E, why: 'unused' });
});

test('drafts are written down before they’re made, or not made', async () => {
  const told = [],
    trail = {
      act: (e) => {
        told.push(e);
        if (told.full) throw new Error('full');
        return 'a1';
      },
      tell: (e) => told.push(e),
      around: (e, go) => go(),
    },
    g = boot({ more: { trail } });
  await g.connect();
  await g.make([mail('bao'), mail('ines')]);
  assert.deepEqual(told, [
    { do: 'drafts-made', who: E, card: 'mail', drafts: 2, phase: 'begin' },
    { id: 'a1', do: 'drafts-made', phase: 'end', ended: 'done', drafts: 2, changed: 0 },
  ]);
  told.full = true;
  const before = g.toGmail().length;
  await assert.rejects(g.make([mail('kit')]), /full/);
  assert.equal(g.toGmail().length, before);
  told.full = false;
  assert.equal((await g.make([mail('kit')])).made, 1, 'and it isn’t stuck');
});

test('what can’t be a draft is turned down before anything goes out', async () => {
  const g = boot();
  await g.connect();
  const before = g.sent.length;
  for (const bad of [
    [],
    'x',
    [mail('a'), mail('a')],
    [mail('a', 'a@b.co\r\nBcc: c@d.co')],
    [{ ...mail('a'), text: ' ' }],
    [null],
    Array.from({ length: 21 }, (_, i) => mail(`g${i}`)),
  ])
    assert.equal((await g.make(bad)).status, 400);
  assert.equal((await g.gmail.make(E, 'mail', [mail('a')], 'someone@gmail.com')).status, 409);
  assert.equal((await g.gmail.make(E, 'elsewhere', [mail('a')], 'al.home@example.com')).status, 404);
  assert.equal(g.sent.length, before);
});

test('over the web: an owner, from the desk’s own page, after a fresh check', async (t) => {
  const s = await bootAuth(t, {
    env: { ...POLICY_ENV, OWNER_EMAILS: E },
    gmail: ({ db, desk, base }) => makeGmail({ db, desk, google: GOOGLE, secret: crypto.randomBytes(32), base }),
  });
  assert.equal(
    (await s.call('/desk/api/gmail/connect', { method: 'POST', body: {}, headers: { origin: s.base } })).status,
    401,
  );
  await s.call('/login?rd=/');
  assert.equal(
    (
      await s.call('/desk/api/gmail/connect', {
        method: 'POST',
        body: {},
        headers: { origin: 'https://elsewhere.example' },
      })
    ).status,
    403,
  );
  const asks = await s.call('/desk/api/gmail/connect', { method: 'POST', body: {}, headers: { origin: s.base } });
  assert.equal(asks.status, 428);
  assert.equal((await asks.json()).check.step, 'gmail');
  await s.call('/login?check=gmail&rd=/');
  const r = await s.call('/desk/api/gmail/connect', { method: 'POST', body: {}, headers: { origin: s.base } });
  assert.equal(r.status, 200);
  assert.match((await r.json()).go, /^https:\/\/accounts\.google\.com\//);
  const back = await s.call(`${BACK}?state=made-up&code=x`);
  assert.equal(back.status, 400);
  assert.match(await back.text(), /started somewhere else/);
});

test('the card takes a message, guests and links, and gives nothing out', () => {
  const { in: ins, out } = portsOf({ app: 'gmail' });
  assert.deepEqual([ins.map((x) => x.name), out], [['text', 'guests', 'links'], []]);
});

test('what a card held goes a week after it, and an emoji is never cut in half', async () => {
  const g = boot();
  await g.connect();
  await g.make([mail('bao')]);
  const [b] = g.desk.list(E),
    put = (panes) =>
      assert.equal(
        g.desk.put(E, b.id, { name: 'Desk', version: g.desk.list(E)[0].version, layout: { panes, cables: [] } }).status,
        200,
      );
  put([]);
  g.x.t += 8 * 24 * 3600_000;
  g.gmail.tidy();
  for (const table of ['cards', 'drafts'])
    assert.equal(g.db.prepare(`SELECT count(*) n FROM desk_gmail_${table}`).get().n, 0);
  const [m] = mailsOf({ subject: 'x'.repeat(199) + '🐟', words: 'hi', guests: typedGuests('Bao bao@example.com') });
  assert.ok(m.subject.isWellFormed());
  assert.equal(m.subject.length, 199);
});
test('a Gmail card on a closed board keeps what it held', async () => {
  const g = boot(),
    n = () => g.db.prepare('SELECT count(*) n FROM desk_gmail_drafts').get().n,
    later = () => {
      g.x.t += 8 * 24 * 3600_000;
      g.gmail.tidy();
    };
  await g.connect();
  await g.make([mail('bao')]);
  g.desk.put(E, 'b-2', { name: 'Other', position: 2, layout: {} });
  g.desk.close(E, 'desk');
  later();
  later();
  assert.equal(n(), 1);
  g.desk.forget(E, 'desk');
  later();
  assert.equal(n(), 0);
});
