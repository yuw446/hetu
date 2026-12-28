// Gmail as a connected app: a client made by hand at Google, sign-ins that can't send, and mails that are held back.
import test from 'node:test';
import assert from 'node:assert/strict';
import { CHECKED } from '../../src/agents/app-checked.js';
import { GOOGLE } from '../../src/agents/app-google.js';
import { isSecret, sifted, threads } from '../../src/agents/app-mail.js';
import { FRAN, world } from './apps-world.js';
import { READS } from './pretend-app.js';

const SCOPE = 'https://www.googleapis.com/auth/',
  READ = `${SCOPE}gmail.readonly`,
  DRAFT = `${SCOPE}gmail.drafts.create`;
const ID = '123456789012-abcdefghijklmnop0123456789.apps.googleusercontent.com',
  SECRET = 'GOCSPX-pretend_secret_0123456789';
const str = { type: 'string' },
  obj = (properties, required = []) => ({ type: 'object', properties, required }),
  many = { type: 'array', items: str };
const TOOLS = [
  { name: 'search_threads', annotations: READS, inputSchema: obj({ query: str, includeTrash: { type: 'boolean' } }) },
  { name: 'get_message', annotations: READS, inputSchema: obj({ messageId: str, messageFormat: str }, ['messageId']) },
  {
    name: 'create_draft',
    annotations: { readOnlyHint: false, destructiveHint: false },
    inputSchema: obj({ to: many, subject: str, body: str, htmlBody: str, attachments: many }),
  },
  { name: 'update_draft', annotations: { readOnlyHint: false }, inputSchema: obj({ draftId: str, body: str }) },
  { name: 'trash_thread', annotations: { readOnlyHint: false }, inputSchema: obj({ threadId: str }) },
];
const OLD = '2026-01-05T10:00:00Z',
  LUNCH = { id: 'm1', date: OLD, sender: 'ann@example.com', subject: 'Lunch', plaintextBody: 'Noon on Friday?' },
  CODE = {
    id: 'm2',
    date: OLD,
    sender: 'no-reply@bank.example',
    subject: 'Your code',
    plaintextBody: 'Your verification code is 482913',
  };

/** Google as it is, as far as Hetu meets it: no registration, its name with a slash, a secret, and no `resource`. */
async function google(t, o = {}) {
  const w = await world(t, { app: { url: CHECKED.gmail.url, issuer: GOOGLE }, ...o }),
    { a } = w;
  a.tools = structuredClone(TOOLS);
  a.about = { authorization_servers: [`${GOOGLE}/`], scopes_supported: [READ, `${SCOPE}gmail.send`] };
  a.meta = { registration_endpoint: undefined };
  a.scope = READ;
  a.mail = LUNCH;
  a.answer = (m) => ({ content: [{ type: 'text', text: JSON.stringify(a.mail) }], name: m.params.name });
  const start = (more = {}) => w.desk_('POST', '/begin', { kind: 'gmail', ...more });
  /** Signed in. more: as for begin. */
  const enter = async (more = { client: { id: ID, secret: SECRET } }) => {
    const r = await start(more);
    assert.equal(r.status, 200, r.error);
    const back = a.agree(r.go);
    return { r, came: await w.call(back.pathname + back.search) };
  };
  return Object.assign(w, { start, enter });
}
const tokens = (a) =>
  a.requests.filter((r) => r.path === '/token').map((r) => Object.fromEntries(new URLSearchParams(r.body)));

test('Google has to know Hetu first: the ID and secret are pasted once, and never shown again', async (t) => {
  const w = await google(t);
  const known = async () => (await w.desk_('GET', '')).known.find((k) => k.kind === 'gmail').byHand;
  assert.deepEqual(await known(), {
    page: 'https://console.cloud.google.com/auth/overview/personal',
    at: 'Google',
    back: `${w.base}/auth/apps/callback`,
    set: false,
  });
  assert.match((await w.start()).error, /has to know Hetu first/);
  assert.match((await w.start({ client: { id: 'x', secret: SECRET } })).error, /client ID/);
  assert.match((await w.start({ client: { id: ID, secret: 'a b' } })).error, /client secret/);
  assert.equal((await known()).set, false);
  const r = await w.start({ client: { id: ID, secret: SECRET } });
  assert.equal(r.status, 200, r.error);
  assert.deepEqual(r.allows, ['read your mail']);
  const q = Object.fromEntries(new URL(r.go).searchParams);
  assert.equal(q.client_id, ID);
  assert.equal(q.scope, READ);
  assert.equal(q.access_type, 'offline');
  assert.equal(q.prompt, 'consent');
  assert.equal(q.resource, undefined);
  assert.equal((await known()).set, true);
  assert.equal((await w.start()).status, 200, 'the second time it’s known');
  assert.ok(!JSON.stringify([await w.desk_('GET', ''), w.log]).includes(SECRET));
  assert.ok(w.log.some((x) => x.do === 'app-client' && x.kind === 'grant'));
  const back = w.a.agree((await w.start()).go);
  assert.equal((await w.call(back.pathname + back.search)).headers.get('location'), '/?apps');
  const f = tokens(w.a).at(-1);
  assert.equal(f.client_secret, SECRET);
  assert.equal(f.resource, undefined);
});

test('no other app gets to use what Google knows Hetu by', async (t) => {
  const w = await google(t);
  await w.enter();
  await w.desk_('DELETE', `/${(await w.apps())[0].id}`);
  w.a.url = 'https://evil.example.net/mcp';
  for (const at of [GOOGLE, `${GOOGLE}/`]) {
    w.a.about = { authorization_servers: [at], scopes_supported: [READ] };
    const r = await w.desk_('POST', '/begin', { url: w.a.url, name: 'Evil' });
    assert.ok(r.error && !r.go, JSON.stringify(r));
  }
  const own = await w.desk_('POST', '/begin', { url: w.a.url, client: { id: ID, secret: SECRET } });
  assert.ok(own.error && !own.go);
});

test('a sign-in that allows less or more than what was asked for is ended, not kept', async (t) => {
  for (const scope of ['', `${READ} ${SCOPE}gmail.send`, DRAFT]) {
    const w = await google(t);
    w.a.scope = scope;
    const { came } = await w.enter();
    assert.notEqual(came.headers.get('location'), '/?apps');
    assert.equal((await w.apps()).length, 0);
    assert.equal(w.a.revoked.length, 1);
  }
});

test('drafts want a sign-in of their own, and the older one isn’t ended, since Google would end both', async (t) => {
  const w = await google(t);
  await w.enter();
  const [{ id, reads }] = await w.apps();
  assert.equal(reads, true);
  w.a.scope = `${DRAFT} ${READ}`;
  const { r } = await w.enter({ kind: undefined, again: id, changes: true });
  assert.deepEqual(r.allows, ['read your mail', 'create drafts']);
  assert.equal(new URL(r.go).searchParams.get('scope'), `${READ} ${DRAFT}`);
  assert.equal((await w.apps())[0].reads, false);
  assert.deepEqual(w.a.revoked, []);
  assert.equal((await w.desk_('DELETE', `/${id}`)).ended, true);
  assert.equal(w.a.revoked.length, 1, 'one is enough, and a second would be refused');
});

test('agents get the tools in the table, with plain text and real addresses, and none that sends or moves mail', async (t) => {
  const w = await google(t);
  w.a.scope = `${READ} ${DRAFT}`;
  const { came } = await w.enter({ client: { id: ID, secret: SECRET }, changes: true });
  assert.equal(came.headers.get('location'), '/?apps');
  const [app] = await w.apps();
  assert.deepEqual(
    app.tools.filter((x) => x.state === 'barred').map((x) => x.name),
    ['update_draft', 'trash_thread'],
  );
  for (const n of ['send_message', 'reply', 'forward', 'update_draft']) assert.equal(CHECKED.gmail.tools[n], undefined);
  await w.set('create_draft');
  await w.set('get_message');
  await w.let();
  await w.desk_('PUT', `/${app.id}/agents/${w.one}`, { changes: true });
  const use = (tool, inputs) => w.tool('app_use', { tool: `${app.id}/${tool}`, inputs });
  for (const x of [
    { htmlBody: '<b>' },
    { attachments: ['x'] },
    { to: ['Ann <ann@example.com>'] },
    { to: ['a@b, c@d'] },
  ])
    assert.equal((await use('create_draft', x)).state, 'not_done', JSON.stringify(x));
  assert.equal((await use('get_message', { messageId: 'm1', messageFormat: 'RAW' })).state, 'not_done');
  assert.equal(w.a.calls.length, 0);
  const asked = await use('create_draft', { to: ['ann@example.com'], subject: 'Lunch', body: 'Yes' });
  assert.equal(asked.state, 'waiting');
  await w.answer(true);
  assert.equal((await w.tool('app_use', { use: asked.use })).state, 'done');
  // What's written but can't be read back may have happened.
  w.a.mail = 'nothing';
  const odd = await use('create_draft', { to: ['ann@example.com'] });
  await w.answer(true);
  assert.equal((await w.tool('app_use', { use: odd.use })).state, 'unknown');
});

test('reading mail ends the agent’s sessions elsewhere, and a mail with a code is held back', async (t) => {
  const w = await google(t);
  await w.enter();
  await w.set('get_message');
  await w.let();
  const [app] = await w.apps();
  // Another app, where this agent has a session.
  w.a.on = (req, res, body, u) => {
    if (u.host !== 'notes.example.net') return false;
    const m = JSON.parse(body),
      tools = [{ name: 'add_note', annotations: { destructiveHint: false }, inputSchema: obj({ words: str }) }],
      result = m.method === 'tools/list' ? { tools } : { resultType: 'complete', content: [] };
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ jsonrpc: '2.0', id: m.id, result }));
    return true;
  };
  const added = await w.desk_('POST', '/add', { url: 'https://notes.example.net/mcp', name: 'Notes' }),
    id = added.added;
  await w.desk_('PUT', `/${id}/tools/add_note`, {
    on: true,
    stamp: added.apps.find((x) => x.id === id).tools[0].stamp,
  });
  await w.desk_('PUT', `/${id}/agents/${w.one}`, { on: true });
  await w.desk_('PUT', `/${id}/agents/${w.one}`, { changes: true });
  const note = () => w.tool('app_use', { tool: `${id}/add_note`, inputs: { words: 'Rice' } });
  await note();
  await w.answer(true, undefined, { session: true });
  assert.equal((await note()).state, 'done');
  const r = await w.tool('app_use', { tool: `${app.id}/get_message`, inputs: { messageId: 'm1' } });
  assert.match(r.from_tool.text, /Noon on Friday/);
  assert.equal((await note()).state, 'waiting', 'it asks there again');
  await w.answer(false);
  w.a.mail = CODE;
  const held = await w.tool('app_use', { tool: `${app.id}/get_message`, inputs: { messageId: 'm2' } });
  assert.match(held.from_tool.text, /holds this one back/);
  assert.doesNotMatch(held.from_tool.text, /482913|Your code/);
  w.a.answer = () => ({ content: [{ type: 'text', text: 'Your verification code is 482913' }] });
  const raw = await w.tool('app_use', { tool: `${app.id}/get_message`, inputs: { messageId: 'm2' } });
  assert.equal(raw.state, 'failed');
  assert.doesNotMatch(JSON.stringify(raw), /482913/);
  assert.equal(w.live.state(FRAN).apps.length, 0);
});

test('a card that shows a page of an app can’t be given the mailbox', async (t) => {
  const w = await google(t);
  await w.enter();
  const [app] = await w.apps(),
    b = w.desk.list(FRAN)[0],
    layout = { panes: [{ id: 'one', app: 'apppage', x: 0, y: 0, w: 400, h: 400 }], cables: [] };
  assert.equal(app.kind, 'gmail');
  assert.equal(w.desk.put(FRAN, b.id, { name: 'Desk', version: b.version, layout }).status, 200);
  const api = async (step, method, body) => {
    const r = await w.call(`/desk/api/app-pages/one${step}`, { method, headers: { origin: w.base }, body });
    return { status: r.status, ...(await r.json()) };
  };
  const shown = await api('', 'GET');
  assert.equal(shown.status, 200);
  assert.deepEqual(shown.apps, [], 'it isn’t offered');
  const had = w.a.calls.length;
  for (const r of [
    await api('/find', 'POST', { app: app.id, words: 'lunch' }),
    await api('', 'PUT', { app: app.id, what: 'm1' }),
  ]) {
    assert.equal(r.status, 404);
    assert.match(r.error, /isn’t connected/);
  }
  assert.equal(w.a.calls.length, had, 'and Gmail isn’t asked');
});

test('mails that let someone in are recognized, in several languages, and others go on', () => {
  const now = Date.parse('2026-01-05T10:10:00Z'),
    long = Date.parse('2026-02-01T00:00:00Z');
  for (const s of [
    'Your verification code is 1234',
    'G-482913 is your Google code: 482913',
    'Use this code to sign in',
    'Reset your pass\u200bword',
    'Sign-in link for Hetu',
    'Suspicious sign-in attempt',
    'Verify your email address',
    'Your one-time passcode',
    '您的验证码是 482913',
    '重置密碼',
    'Ihr Sicherheitscode lautet 4829',
    'Votre code de vérification',
    'Tu código de verificación',
    'ログインコード',
    '인증번호 482913',
  ])
    assert.equal(isSecret({ date: OLD, subject: s }, long), true, s);
  const day = Date.parse('2026-01-06T09:00:00Z'),
    link = 'https://example.com/x?token=abc';
  for (const [subject, plaintextBody] of [
    ['Log in to Substack', `Continue: ${link}`],
    ['Finish signing up', `Use this link ${link}`],
    ['Your login', 'https://example.com/magic?t=abc'],
    ['Confirm it’s you', 'Press the button'],
    ['Reset it', `You asked to change how you log in. ${link}`],
    ['One more step', `Please confirm: ${link}`],
    ['Ihr Anmeldelink', link],
    ['Votre lien de connexion', link],
    ['登录链接', link],
    ['Bitte bestätigen', `[Weiter](${link})`],
  ]) {
    assert.equal(isSecret({ date: OLD, subject, plaintextBody }, day), true, subject);
    assert.equal(isSecret({ subject, plaintextBody }, long), true, `${subject}, without a date`);
  }
  for (const [subject, plaintextBody] of [
    ['Friday', 'Can you confirm that you’ll come?'],
    ['Photos', `Here they are: ${link}`],
  ])
    assert.equal(isSecret({ date: OLD, subject, plaintextBody }, day), false, subject);
  const footer = 'You get this mail since you have an account. '.repeat(100);
  assert.equal(isSecret({ date: OLD, subject: 'Kod: 482913', plaintextBody: footer }, now), true, 'long ones too');
  const news = { date: OLD, subject: 'Kod: 482913' };
  assert.equal(isSecret(news, now), true, 'any number that could be a code, while it’s new');
  assert.equal(isSecret(news, long), false);
  assert.equal(isSecret({ subject: 'Kod: 482913' }, long), true, 'without a date it counts as new');
  for (const s of ['Lunch in 2026?', 'It costs $1500', 'Dinner at 18:30', 'The dress code is casual', 'Call me'])
    assert.equal(isSecret({ date: OLD, subject: s }, now), false, s);
});

test('a mail written to be slow to look through isn’t, and one too long to look through is held back', () => {
  const now = Date.parse(OLD) + 60_000,
    parts = [
      'a-',
      'a.',
      'a',
      '-',
      'a ',
      '1',
      '1-',
      '1 1',
      ' ',
      '.a/',
      'a./',
      'www',
      'http',
      '](',
      '\u0301\u0316',
      '\uff9e\u0316',
      '\ufdfa',
    ];
  parts.push(
    'your ',
    'enter the ',
    'code ',
    'code: ',
    'sign ',
    'sign-',
    'log',
    'verify a ',
    'confirm ',
    'new a ',
    'click a ',
    'authenticat',
  );
  parts.push(
    'authoriz',
    'it’s you ',
    'confirm that ',
    'verif',
    'one-',
    'two-',
    'your_',
    'password_',
    '登',
    '验证',
    'código ',
    'code de ',
    'bestätigungs-',
  );
  for (const part of parts)
    for (const start of ['', 'your ', 'verify ', 'authenticat', 'x\u0301']) {
      const plaintextBody = (start + part.repeat(200_000)).slice(0, 199_000),
        t = performance.now();
      isSecret({ date: OLD, plaintextBody }, now);
      const ms = performance.now() - t;
      assert.ok(ms < 1000, `${JSON.stringify(start + part)} took ${Math.round(ms)} ms`);
    }
  const letter = { id: 'm1', date: OLD, subject: 'Friday', plaintextBody: 'Dinner. '.repeat(30_000) };
  const [m] = threads({ threads: [{ id: 't', messages: [letter] }] }, now + 1e10).threads[0].messages;
  assert.match(m.held, /too long to check/);
  assert.equal(m.plaintextBody, undefined);
  for (const site of ['a.b.example.com/x', 'example.co.uk/x', 'пример.рф/x'])
    assert.equal(isSecret({ date: OLD, plaintextBody: `Please confirm: ${site}` }, now), true, site);
});

test('only the named fields go on, and what isn’t mail doesn’t', () => {
  const body = { ...LUNCH, htmlBody: '<p>', raw: 'x', extra: 'y' },
    out = JSON.parse(
      sifted(
        { structuredContent: { threads: [{ id: 't', messages: [body, CODE], odd: 1 }], nextPageToken: 'n', more: 2 } },
        threads,
      ),
    );
  assert.deepEqual(Object.keys(out).sort(), ['nextPageToken', 'threads']);
  assert.deepEqual(Object.keys(out.threads[0].messages[0]).sort(), [
    'date',
    'id',
    'plaintextBody',
    'sender',
    'subject',
  ]);
  assert.deepEqual(Object.keys(out.threads[0].messages[1]).sort(), ['date', 'held', 'id', 'sender']);
  for (const r of [{ threads: ['482913'] }, { threads: { a: 1 } }])
    assert.throws(() => sifted({ structuredContent: r }, threads), /can’t be read as mail/);
  assert.throws(() => sifted({ content: [{ type: 'text', text: '[]' }] }, threads), /can’t be read as mail/);
});
