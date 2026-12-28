import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { makeAuth, readPolicy, keyFromPem, newKeyPem } from '../../src/people/core.js';
import { setup } from '../../src/server.js';
import { ERB, GRAPH, INVENTO } from '../helpers.js';

// Fran owns everything. Sign-in is NOT open to strangers here: invitations are how other people get in.
const ENV = {
  OWNER_EMAILS: 'fran@example.com',
  SIGNIN_EMAILS: 'fran@example.com',
  APP_HETU_EMAILS: 'fran@example.com',
  APP_HETU_RESOURCES: GRAPH,
  APP_INVENTO_EMAILS: 'fran@example.com',
  APP_INVENTO_RESOURCES: INVENTO,
  APP_INVENTO_SHARE: 'owner',
  APP_ERB_EMAILS: 'fran@example.com',
  APP_ERB_HOSTS: 'erb.home.test',
  APP_ERB_RESOURCES: ERB,
  APP_ERB_SHARE: 'tree',
  APP_ERB_SHARE_DEPTH: '2',
  INVITE_BURST: '3',
  NEW_PLACES_PER_HOUR: '2',
};

/** One sign-in service, driven directly (no HTTP), with a fake request per person and address. */
function world(env = ENV, { clock } = {}) {
  const db = new DatabaseSync(':memory:');
  const alerts = [];
  let t = Date.now();
  const now = clock || (() => t);
  const auth = makeAuth({
    db,
    secret: 's'.repeat(64),
    key: keyFromPem(newKeyPem()),
    baseUrl: 'https://auth.home.test',
    google: {},
    policy: readPolicy(env),
    devEmail: '',
    now,
    alert: (a) => alerts.push(a),
  });
  const jar = new Map(); // email -> cookie
  const req = (email, ip = '203.0.113.1') => ({
    headers: { cookie: jar.get(email) || '', 'x-forwarded-for': ip },
    socket: {},
  });
  /** Signs email in, as Google would after a good sign-in, from ip. */
  const signIn = (email, ip) => {
    // A session straight from the core, as googleBack makes one; only for people the core lets sign in.
    const c = auth._testSession(email, ip);
    if (c) jar.set(email, c.split(';')[0]);
  };
  return {
    auth,
    db,
    alerts,
    req,
    signIn,
    jar,
    tick: (ms) => {
      t += ms;
    },
  };
}

test('Fran invites; the invited person can sign in and use that app only', () => {
  const w = world();
  w.signIn('fran@example.com');
  assert.equal(
    w.auth.inviteFrom(w.req('fran@example.com'), { app: 'erb', email: 'Ana@Example.com', can_invite: '1' }).status,
    200,
  );
  w.signIn('ana@example.com');
  assert.equal(w.auth.verify(w.req('ana@example.com'), 'erb').status, 200);
  assert.equal(w.auth.verify(w.req('ana@example.com'), 'invento').status, 403);
  assert.equal(w.auth.verify(w.req('ana@example.com'), 'hetu').status, 403);
  // Someone nobody invited can't even sign in.
  w.signIn('eve@example.com');
  assert.equal(w.auth.verify(w.req('eve@example.com'), 'erb').status, 401);
});

test('a tree: invitees may invite down to the depth Fran set, and no further', () => {
  const w = world();
  w.signIn('fran@example.com');
  w.auth.inviteFrom(w.req('fran@example.com'), { app: 'erb', email: 'ana@example.com', can_invite: '1' });
  w.signIn('ana@example.com');
  assert.equal(
    w.auth.inviteFrom(w.req('ana@example.com'), { app: 'erb', email: 'ben@example.com', can_invite: '1' }).status,
    200,
  );
  w.signIn('ben@example.com');
  assert.equal(w.auth.verify(w.req('ben@example.com'), 'erb').status, 200);
  const r = w.auth.inviteFrom(w.req('ben@example.com'), { app: 'erb', email: 'cal@example.com' });
  assert.equal(r.status, 400, 'depth 2 is the last level');
  const tree = w.auth.sharing.tree();
  assert.deepEqual(
    tree.map((m) => [m.email, m.invited_by, m.depth, m.can_invite]),
    [
      ['ana@example.com', 'fran@example.com', 1, 1],
      ['ben@example.com', 'ana@example.com', 2, 0],
    ],
  );
});

test('"owner" sharing: only Fran invites, and invitees cannot pass it on', () => {
  const w = world();
  w.signIn('fran@example.com');
  assert.equal(
    w.auth.inviteFrom(w.req('fran@example.com'), { app: 'invento', email: 'ana@example.com', can_invite: '1' }).status,
    200,
  );
  w.signIn('ana@example.com');
  assert.equal(w.auth.verify(w.req('ana@example.com'), 'invento').status, 200);
  assert.equal(w.auth.inviteFrom(w.req('ana@example.com'), { app: 'invento', email: 'ben@example.com' }).status, 400);
});

test('Hetu can never be shared, even by Fran; and the service refuses to start if told to', () => {
  const w = world();
  w.signIn('fran@example.com');
  assert.equal(w.auth.inviteFrom(w.req('fran@example.com'), { app: 'hetu', email: 'ana@example.com' }).status, 400);
  assert.match(setup({ ...ENV, APP_HETU_SHARE: 'tree' }).problem, /APP_HETU_SHARE/);
  assert.match(setup({ ...ENV, OWNER_EMAILS: '' }).problem, /OWNER_EMAILS/);
});

test('cutting someone off ends their access and everyone they brought in, sessions and Claude connections too', () => {
  const w = world();
  w.signIn('fran@example.com');
  w.auth.inviteFrom(w.req('fran@example.com'), { app: 'erb', email: 'ana@example.com', can_invite: '1' });
  w.auth.inviteFrom(w.req('fran@example.com'), { app: 'erb', email: 'dee@example.com' });
  w.signIn('ana@example.com');
  w.auth.inviteFrom(w.req('ana@example.com'), { app: 'erb', email: 'ben@example.com' });
  w.signIn('ben@example.com');
  w.signIn('dee@example.com');
  const benToken = w.auth._testGrant('ben@example.com', 'erb', ERB);
  assert.equal(w.auth.cutOffFrom(w.req('fran@example.com'), { email: 'ana@example.com', app: 'erb' }).status, 200);
  assert.equal(w.auth.verify(w.req('ana@example.com'), 'erb').status, 401, 'Ana is blocked: their session is gone');
  assert.equal(
    w.auth.verify(w.req('ben@example.com'), 'erb').status,
    401,
    'Ben came in through Ana: with no invitation left, he can’t sign in',
  );
  assert.equal(w.auth.sharing.blocked('ben@example.com'), false, 'but he isn’t blocked: Fran can invite him again');
  assert.equal(w.auth.verify(w.req('dee@example.com'), 'erb').status, 200, 'Dee came in through Fran: untouched');
  assert.throws(
    () =>
      w.auth.tokenGrant({ grant_type: 'refresh_token', refresh_token: benToken.refresh, client_id: benToken.client }),
    /no longer|Sign in again/,
  );
  // Fran can let Ana sign in again; their invitation stays ended.
  w.auth.unblockFrom(w.req('fran@example.com'), { email: 'ana@example.com' });
  assert.equal(w.auth.sharing.blocked('ana@example.com'), false);
  assert.equal(w.auth.sharing.member('ana@example.com', { name: 'erb', share: 'tree' }), null);
});

test('only Fran, or the inviter above someone, may cut them off; Fran themselves never', () => {
  const w = world();
  w.signIn('fran@example.com');
  w.auth.inviteFrom(w.req('fran@example.com'), { app: 'erb', email: 'ana@example.com', can_invite: '1' });
  w.auth.inviteFrom(w.req('fran@example.com'), { app: 'erb', email: 'dee@example.com', can_invite: '1' });
  w.signIn('ana@example.com');
  w.signIn('dee@example.com');
  w.auth.inviteFrom(w.req('ana@example.com'), { app: 'erb', email: 'ben@example.com' });
  assert.equal(
    w.auth.cutOffFrom(w.req('dee@example.com'), { email: 'ben@example.com', app: 'erb' }).status,
    403,
    'not Dee’s branch',
  );
  assert.equal(
    w.auth.cutOffFrom(w.req('dee@example.com'), { email: 'ana@example.com', app: 'erb' }).status,
    403,
    'not upward or sideways',
  );
  assert.equal(w.auth.cutOffFrom(w.req('ana@example.com'), { email: 'fran@example.com', app: 'erb' }).status, 403);
  assert.equal(w.auth.cutOffFrom(w.req('fran@example.com'), { email: 'fran@example.com' }).status, 403);
  assert.equal(
    w.auth.cutOffFrom(w.req('ana@example.com'), { email: 'ben@example.com', app: 'erb' }).status,
    200,
    'Ana may cut off their own invitee',
  );
});

test('an inviter’s cut-off ends only that app’s branch; it never locks the person out of what Fran gave them', () => {
  const w = world();
  w.signIn('fran@example.com');
  w.auth.inviteFrom(w.req('fran@example.com'), { app: 'erb', email: 'ana@example.com', can_invite: '1' });
  w.auth.inviteFrom(w.req('fran@example.com'), { app: 'invento', email: 'ben@example.com' });
  w.signIn('ana@example.com');
  w.auth.inviteFrom(w.req('ana@example.com'), { app: 'erb', email: 'ben@example.com' });
  w.signIn('ben@example.com');
  assert.equal(w.auth.cutOffFrom(w.req('ana@example.com'), { email: 'ben@example.com', app: 'erb' }).status, 200);
  assert.equal(w.auth.sharing.blocked('ben@example.com'), false);
  assert.equal(w.auth.verify(w.req('ben@example.com'), 'erb').status, 403);
  assert.equal(w.auth.verify(w.req('ben@example.com'), 'invento').status, 200, 'Fran’s invitation stands');
  // Fran's own cut-off still blocks sign-in.
  assert.equal(w.auth.cutOffFrom(w.req('fran@example.com'), { email: 'ben@example.com', app: 'invento' }).status, 200);
  assert.equal(w.auth.sharing.blocked('ben@example.com'), true);
});

test('automatic: a burst of invitations cuts off the inviter’s branch and tells Fran', () => {
  const w = world();
  w.signIn('fran@example.com');
  w.auth.inviteFrom(w.req('fran@example.com'), { app: 'erb', email: 'ana@example.com', can_invite: '1' });
  w.signIn('ana@example.com');
  let last;
  for (const n of ['b1', 'b2', 'b3', 'b4'])
    last = w.auth.inviteFrom(w.req('ana@example.com'), { app: 'erb', email: `${n}@example.com` });
  assert.equal(last.status, 403);
  assert.equal(w.auth.sharing.blocked('ana@example.com'), true);
  assert.equal(
    w.auth.sharing.member('b1@example.com', { name: 'erb', share: 'tree' }),
    null,
    'their invitees lose erb',
  );
  assert.equal(w.alerts.length, 1);
  assert.equal(w.alerts[0].kind, 'auto-cutoff');
  assert.equal(w.alerts[0].email, 'ana@example.com');
  // Fran's own invitations never trip it.
  for (const n of ['f1', 'f2', 'f3', 'f4', 'f5'])
    assert.equal(w.auth.inviteFrom(w.req('fran@example.com'), { app: 'erb', email: `${n}@example.com` }).status, 200);
});

test('automatic: sign-ins from too many places in an hour cut the person off', () => {
  const w = world();
  w.signIn('fran@example.com');
  w.auth.inviteFrom(w.req('fran@example.com'), { app: 'erb', email: 'ana@example.com' });
  w.signIn('ana@example.com', '198.51.100.1');
  w.signIn('ana@example.com', '198.51.100.2');
  assert.equal(w.auth.sharing.blocked('ana@example.com'), false, 'two places is within the limit');
  w.signIn('ana@example.com', '198.51.100.3');
  assert.equal(w.auth.sharing.blocked('ana@example.com'), true);
  assert.equal(w.auth.verify(w.req('ana@example.com'), 'erb').status, 401);
  assert.equal(w.alerts.at(-1).kind, 'auto-cutoff');
});

test('automatic: Fran signing in from many places only tells them; they are never locked out', () => {
  const w = world();
  for (const ip of ['198.51.100.1', '198.51.100.2', '198.51.100.3']) w.signIn('fran@example.com', ip);
  assert.equal(w.auth.sharing.blocked('fran@example.com'), false);
  assert.equal(w.auth.verify(w.req('fran@example.com'), 'hetu').status, 200);
  assert.equal(w.alerts.at(-1).kind, 'alert');
});

test('automatic: a Claude refresh token replaced over a minute ago, used again, cuts that person off', () => {
  const w = world();
  w.signIn('fran@example.com');
  w.auth.inviteFrom(w.req('fran@example.com'), { app: 'erb', email: 'ana@example.com' });
  w.signIn('ana@example.com');
  const g = w.auth._testGrant('ana@example.com', 'erb', ERB);
  const next = w.auth.tokenGrant({ grant_type: 'refresh_token', refresh_token: g.refresh, client_id: g.client });
  assert.ok(next.refresh_token);
  w.tick(2 * 60 * 1000);
  assert.throws(
    () => w.auth.tokenGrant({ grant_type: 'refresh_token', refresh_token: g.refresh, client_id: g.client }),
    /Sign in again/,
  );
  assert.equal(w.auth.sharing.blocked('ana@example.com'), true);
  assert.throws(
    () => w.auth.tokenGrant({ grant_type: 'refresh_token', refresh_token: next.refresh_token, client_id: g.client }),
    /Sign in again/,
    'the current token is dropped too',
  );
});

test('the home page shows Fran the tree and the cut-off list, and others only their branch', () => {
  const w = world();
  w.signIn('fran@example.com');
  w.auth.inviteFrom(w.req('fran@example.com'), { app: 'erb', email: 'ana@example.com', can_invite: '1' });
  w.auth.inviteFrom(w.req('fran@example.com'), { app: 'erb', email: 'dee@example.com' });
  w.signIn('ana@example.com');
  w.auth.inviteFrom(w.req('ana@example.com'), { app: 'erb', email: 'ben@example.com' });
  const fran = w.auth.home(w.req('fran@example.com'));
  for (const e of ['ana@', 'ben@', 'dee@']) assert.match(fran, new RegExp(e));
  assert.match(fran, /Invite to erb/);
  assert.match(fran, /Invite to Invento/);
  assert.doesNotMatch(fran, /Invite to (hetu|Hetu)/);
  const ana = w.auth.home(w.req('ana@example.com'));
  assert.match(ana, /ben@example\.com/);
  assert.doesNotMatch(ana, /dee@example\.com/);
  assert.doesNotMatch(ana, /Invite to Invento/);
});

test('an invitation needs a real address, and nobody re-invites someone already in', () => {
  const w = world();
  w.signIn('fran@example.com');
  assert.equal(w.auth.inviteFrom(w.req('fran@example.com'), { app: 'erb', email: 'not an email' }).status, 400);
  assert.equal(w.auth.inviteFrom(w.req('fran@example.com'), { app: 'erb', email: 'ana@example.com' }).status, 200);
  assert.equal(w.auth.inviteFrom(w.req('fran@example.com'), { app: 'erb', email: 'ana@example.com' }).status, 400);
  assert.equal(w.auth.inviteFrom(w.req('nobody@example.com'), { app: 'erb', email: 'x@example.com' }).status, 401);
});

test('Hetu’s landing page lists the apps a person has been given, and only those', () => {
  const env = { ...ENV, APP_HETU_HOSTS: 'hetu.home.test', APP_INVENTO_HOSTS: 'invento.home.test' };
  const db = new DatabaseSync(':memory:');
  const auth = makeAuth({
    db,
    secret: 's'.repeat(64),
    key: keyFromPem(newKeyPem()),
    baseUrl: 'https://hetu.home.test',
    google: {},
    policy: readPolicy(env),
  });
  const cookie = (e) => ({ headers: { cookie: auth._testSession(e, '203.0.113.1').split(';')[0] }, socket: {} });
  const fran = cookie('fran@example.com');
  auth.inviteFrom(fran, { app: 'erb', email: 'ana@example.com' });
  const anaPage = auth.home(cookie('ana@example.com'));
  assert.match(anaPage, /<title>Your apps and people · Hetu<\/title>/);
  assert.match(
    anaPage,
    /erb <span class="host">erb\.home\.test<\/span><\/span><a class="btn small" href="https:\/\/erb\.home\.test\/">Open/,
  );
  assert.doesNotMatch(anaPage, /invento\.home\.test/);
  const franPage = auth.home(fran);
  assert.match(
    franPage,
    /Invento <span class="host">invento\.home\.test<\/span><\/span><a class="btn small" href="https:\/\/invento\.home\.test\/">Open/,
  );
  assert.doesNotMatch(franPage, /href="https:\/\/hetu\.home\.test\/"/, 'Hetu itself is this page, not a link');
  assert.match(auth.home({ headers: {}, socket: {} }), /Sign in with Google/);
});

test('Invento’s existing hosts and friends come over as invitations, in a tree', () => {
  const env = { ...ENV, APP_INVENTO_SHARE: 'tree', APP_INVENTO_SHARE_DEPTH: '2' };
  const w = world(env);
  const out = w.auth.admin.import({
    app: 'invento',
    hosts: ['partner@example.com'],
    people: [
      { email: 'Pal@Example.com', invited_by: 'partner@example.com' }, // a friend the partner invited
      { email: 'old@example.com', invited_by: 'fran@example.com' }, // one Fran invited
      { email: 'late@example.com', invited_by: 'pal@example.com' }, // too deep
      { email: 'lost@example.com', invited_by: 'gone@example.com' }, // inviter not here
      { email: 'fran@example.com', invited_by: 'partner@example.com' },
    ],
  });
  assert.equal(out.status, 200);
  assert.deepEqual(
    out.added.map((a) => [a.email, a.invited_by, a.depth]),
    [
      ['partner@example.com', 'fran@example.com', 1],
      ['pal@example.com', 'partner@example.com', 2],
      ['old@example.com', 'fran@example.com', 1],
    ],
  );
  assert.deepEqual(out.skipped.map((s) => s.email).sort(), [
    'fran@example.com',
    'late@example.com',
    'lost@example.com',
  ]);
  // The partner may invite; their friend may sign in and use Invento, and nothing else.
  w.signIn('partner@example.com');
  assert.equal(
    w.auth.inviteFrom(w.req('partner@example.com'), { app: 'invento', email: 'new@example.com' }).status,
    200,
  );
  w.signIn('pal@example.com');
  assert.equal(w.auth.verify(w.req('pal@example.com'), 'invento').status, 200);
  assert.equal(w.auth.verify(w.req('pal@example.com'), 'erb').status, 403);
  // Importing again adds nobody twice.
  assert.equal(w.auth.admin.import({ app: 'invento', hosts: ['partner@example.com'], people: [] }).added.length, 0);
  // Cutting off the partner takes the friends they brought in with them.
  w.signIn('fran@example.com');
  assert.equal(
    w.auth.cutOffFrom(w.req('fran@example.com'), { email: 'partner@example.com', app: 'invento' }).status,
    200,
  );
  assert.equal(w.auth.verify(w.req('pal@example.com'), 'invento').status, 401);
});

test('an app that isn’t shared imports nobody', () => {
  const w = world({ ...ENV, APP_INVENTO_SHARE: 'off' });
  const out = w.auth.admin.import({ app: 'invento', hosts: ['partner@example.com'] });
  assert.equal(out.added.length, 0);
});
