import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { makeAuth, readPolicy, keyFromPem, newKeyPem } from '../../src/people/core.js';
import { CB, GRAPH, HETU, INVENTO, ERB, POLICY_ENV, OPEN_ENV, bootAuth, pkce, claims, connect } from '../helpers.js';
import { setup } from '../../src/server.js';

test('metadata names the endpoints and the key; keys are public Ed25519', async (t) => {
  const { call, base } = await bootAuth(t);
  const meta = await (await call('/.well-known/oauth-authorization-server')).json();
  assert.equal(meta.issuer, base);
  assert.equal(meta.registration_endpoint, base + '/oauth/register');
  assert.equal(meta.jwks_uri, base + '/.well-known/jwks.json');
  assert.deepEqual(meta.code_challenge_methods_supported, ['S256']);
  const { keys } = await (await call('/.well-known/jwks.json')).json();
  assert.equal(keys.length, 1);
  assert.equal(keys[0].crv, 'Ed25519');
  assert.equal(keys[0].d, undefined, 'never the private part');
});

test('Claude connects for one app and gets a signed token naming that app', async (t) => {
  const { call, base, key } = await bootAuth(t);
  const { tok, page } = await connect(call, GRAPH);
  assert.match(page, /graph\.home\.test/);
  const c = claims(tok.access_token);
  assert.equal(c.iss, base);
  assert.equal(c.aud, GRAPH);
  assert.equal(c.email, 'fran@example.com');
  const [h, b, s] = tok.access_token.split('.');
  assert.ok(
    crypto.verify(null, Buffer.from(`${h}.${b}`), crypto.createPublicKey(key.priv), Buffer.from(s, 'base64url')),
  );
  assert.ok(tok.refresh_token);
});

test('a token request must say which app; an unknown address is refused', async (t) => {
  const { call } = await bootAuth(t);
  const reg = await (await call('/oauth/register', { method: 'POST', body: { redirect_uris: [CB] } })).json();
  const { challenge } = pkce();
  for (const resource of ['', 'https://evil.example/mcp']) {
    const q = new URLSearchParams({
      client_id: reg.client_id,
      redirect_uri: CB,
      response_type: 'code',
      code_challenge: challenge,
      code_challenge_method: 'S256',
      resource,
    });
    let r = await call('/oauth/authorize?' + q);
    for (let i = 0; i < 3 && r.status === 302 && !r.headers.get('location').startsWith(CB); i++)
      r = await call(
        new URL(r.headers.get('location'), 'http://x').pathname + new URL(r.headers.get('location'), 'http://x').search,
      );
    assert.equal(new URL(r.headers.get('location')).searchParams.get('error'), 'invalid_target');
  }
});

test('only Claude can register', async (t) => {
  const { call } = await bootAuth(t);
  assert.equal(
    (await call('/oauth/register', { method: 'POST', body: { redirect_uris: ['https://evil.example/cb'] } })).status,
    400,
  );
  assert.equal(
    (await call('/oauth/register', { method: 'POST', body: { redirect_uris: ['http://localhost:3333/callback'] } }))
      .status,
    201,
  );
});

test('someone allowed to sign in but not to use Hetu cannot connect Claude to it', async (t) => {
  const { call } = await bootAuth(t, { dev: 'friend@example.com' });
  const reg = await (await call('/oauth/register', { method: 'POST', body: { redirect_uris: [CB] } })).json();
  const { challenge } = pkce();
  const q = new URLSearchParams({
    client_id: reg.client_id,
    redirect_uri: CB,
    response_type: 'code',
    code_challenge: challenge,
    code_challenge_method: 'S256',
    resource: GRAPH,
  });
  let r = await call('/oauth/authorize?' + q);
  for (let i = 0; i < 3 && r.status === 302; i++)
    r = await call(
      new URL(r.headers.get('location'), 'http://x').pathname + new URL(r.headers.get('location'), 'http://x').search,
    );
  assert.equal(r.status, 403);
  // Invento lets anyone who may sign in.
  const inv = await connect(call, INVENTO);
  assert.equal(claims(inv.tok.access_token).aud, INVENTO);
});

test("refresh tokens turn over, may move between one app's addresses, never to another app", async (t) => {
  const { call } = await bootAuth(t);
  const { reg, tok } = await connect(call, GRAPH);
  const refresh = (rt, extra = {}) =>
    call('/oauth/token', {
      method: 'POST',
      form: { grant_type: 'refresh_token', refresh_token: rt, client_id: reg.client_id, ...extra },
    });
  const moved = await (await refresh(tok.refresh_token, { resource: HETU })).json();
  assert.equal(claims(moved.access_token).aud, HETU);
  assert.equal((await refresh(moved.refresh_token, { resource: INVENTO })).status, 400);
  const again = await (await refresh(moved.refresh_token)).json();
  assert.equal(claims(again.access_token).aud, HETU, 'stays on the last address asked for');
  assert.equal((await refresh(tok.refresh_token)).status, 400, 'a twice-replaced token is dead');
  const other = await (await call('/oauth/register', { method: 'POST', body: { redirect_uris: [CB] } })).json();
  assert.equal(
    (
      await call('/oauth/token', {
        method: 'POST',
        form: { grant_type: 'refresh_token', refresh_token: again.refresh_token, client_id: other.client_id },
      })
    ).status,
    400,
  );
});

test('a wrong PKCE verifier or a code used twice is refused', async (t) => {
  const { call } = await bootAuth(t);
  const reg = await (await call('/oauth/register', { method: 'POST', body: { redirect_uris: [CB] } })).json();
  const { challenge, verifier } = pkce();
  const q = new URLSearchParams({
    client_id: reg.client_id,
    redirect_uri: CB,
    response_type: 'code',
    code_challenge: challenge,
    code_challenge_method: 'S256',
    resource: GRAPH,
  });
  let r = await call('/oauth/authorize?' + q);
  for (let i = 0; i < 3 && r.status === 302; i++)
    r = await call(
      new URL(r.headers.get('location'), 'http://x').pathname + new URL(r.headers.get('location'), 'http://x').search,
    );
  const ok = (await r.text()).match(/name="ok" value="([^"]+)"/)[1];
  r = await call('/oauth/authorize', { method: 'POST', form: { ...Object.fromEntries(q), ok, allow: '1' } });
  const code = new URL(r.headers.get('location')).searchParams.get('code');
  assert.equal(
    (
      await call('/oauth/token', {
        method: 'POST',
        form: {
          grant_type: 'authorization_code',
          code,
          client_id: reg.client_id,
          redirect_uri: CB,
          code_verifier: 'wrong',
        },
      })
    ).status,
    400,
  );
  assert.equal(
    (
      await call('/oauth/token', {
        method: 'POST',
        form: {
          grant_type: 'authorization_code',
          code,
          client_id: reg.client_id,
          redirect_uri: CB,
          code_verifier: verifier,
        },
      })
    ).status,
    400,
    'the code went with the first try',
  );
});

test('nginx check: 401 signed out, 200 with the email signed in, 403 for an app not listed or not allowed', async (t) => {
  const { call } = await bootAuth(t);
  assert.equal((await call('/verify?app=hetu')).status, 401);
  const r = await call('/login?rd=' + encodeURIComponent('https://invento.home.test/#/item/3'));
  assert.equal(r.headers.get('location'), 'https://invento.home.test/#/item/3');
  const ok = await call('/verify?app=hetu');
  assert.equal(ok.status, 200);
  assert.equal(ok.headers.get('x-auth-email'), 'fran@example.com');
  assert.equal((await call('/verify?app=nobody')).status, 403);
  assert.equal((await call('/verify')).status, 403);
});

test('sign-in only sends you back to home.test apps', async (t) => {
  const { call } = await bootAuth(t);
  for (const rd of [
    'https://evil.example/',
    '//evil.example/',
    'https://invento.home.test.evil.example/',
    'javascript:alert(1)',
    'https://user:pw@invento.home.test/',
    '/\t/evil.example',
    '/\n/evil.example',
    '\t//evil.example',
    '/\\evil.example',
  ]) {
    assert.equal((await call('/login?rd=' + encodeURIComponent(rd))).headers.get('location'), '/', rd);
  }
  for (const rd of ['//evil.example', '/.//evil.example', '/x/..//evil.example']) {
    const loc = (await call('/login?rd=' + encodeURIComponent(rd))).headers.get('location');
    assert.ok(loc === '/' || new URL(loc, 'https://x.invalid').host !== 'evil.example', `${rd} -> ${loc}`);
  }
});

test('signing out here ends this session; everywhere also ends Claude connections', async (t) => {
  const { call } = await bootAuth(t);
  const { reg, tok } = await connect(call, GRAPH);
  assert.equal((await call('/verify?app=hetu')).status, 200);
  await call('/logout', { method: 'POST', form: { everywhere: '1' } });
  assert.equal((await call('/verify?app=hetu')).status, 401);
  assert.equal(
    (
      await call('/oauth/token', {
        method: 'POST',
        form: { grant_type: 'refresh_token', refresh_token: tok.refresh_token, client_id: reg.client_id },
      })
    ).status,
    400,
  );
});

test('Google sign-in: a verified, allowed account gets a session; others are turned away', async (t) => {
  const idToken = (c) => `x.${Buffer.from(JSON.stringify(c)).toString('base64url')}.y`;
  let email = 'fran@example.com';
  const fetchImpl = async () =>
    Response.json({
      id_token: idToken({
        iss: 'https://accounts.google.com',
        aud: 'gid',
        exp: Math.floor(Date.now() / 1000) + 60,
        email,
        email_verified: true,
      }),
    });
  const { call } = await bootAuth(t, {
    dev: '',
    google: {
      clientId: 'gid',
      secret: 'gs',
      authUrl: 'https://accounts.google.test/auth',
      tokenUrl: 'https://oauth.google.test/token',
    },
    fetchImpl,
  });
  const start = async () => {
    const r = await call('/login?rd=/');
    return new URL(r.headers.get('location')).searchParams.get('state');
  };
  let state = await start();
  let r = await call(`/auth/google/callback?state=${state}&code=c`);
  assert.equal(r.status, 302);
  assert.equal((await call('/verify?app=hetu')).status, 200);
  await call('/logout', { method: 'POST', form: {} });
  email = 'stranger@example.com';
  state = await start();
  r = await call(`/auth/google/callback?state=${state}&code=c`);
  assert.equal(r.status, 400);
  assert.equal((await call('/verify?app=hetu')).status, 401);
  r = await call('/auth/google/callback?state=forged&code=c');
  assert.equal(r.status, 400);
});

test('the session cookie is HttpOnly, Lax, and set for the configured domain', async () => {
  const db = new DatabaseSync(':memory:');
  const auth = makeAuth({
    db,
    secret: 's'.repeat(64),
    key: keyFromPem(newKeyPem()),
    baseUrl: 'https://auth.home.test',
    google: {},
    policy: readPolicy(POLICY_ENV),
    cookieDomain: '.home.test',
    devEmail: 'fran@example.com',
  });
  const [c] = auth.login('/').cookies;
  assert.match(c, /^fran_session=/);
  assert.match(c, /HttpOnly/);
  assert.match(c, /SameSite=Lax/);
  assert.match(c, /Domain=\.home\.test/);
  assert.match(c, /Secure/);
});

test('an app whose EMAILS line is left empty lets nobody in, rather than everybody', async () => {
  const p = readPolicy({
    SIGNIN_EMAILS: 'fran@example.com',
    APP_HETU_EMAILS: '',
    APP_HETU_RESOURCES: 'https://graph.home.test/mcp',
    APP_INVENTO_HOSTS: 'invento.home.test',
  });
  assert.equal(p.apps.get('hetu').emails.size, 0);
  assert.equal(p.apps.get('invento').emails.size, 0, 'no EMAILS line: nobody either');
  assert.equal(readPolicy({}).signin.size, 0);
});

/** Follows sign-in redirects inside the service; returns the last answer. */
async function authorizeAs(call, resource) {
  const reg = await (await call('/oauth/register', { method: 'POST', body: { redirect_uris: [CB] } })).json();
  const { challenge } = pkce();
  const q = new URLSearchParams({
    client_id: reg.client_id,
    redirect_uri: CB,
    response_type: 'code',
    code_challenge: challenge,
    code_challenge_method: 'S256',
    resource,
  });
  let r = await call('/oauth/authorize?' + q);
  for (let i = 0; i < 3 && r.status === 302 && !r.headers.get('location').startsWith(CB); i++) {
    const l = new URL(r.headers.get('location'), 'http://x');
    r = await call(l.pathname + l.search);
  }
  return r;
}

test('sign-in open to anyone (erb): a stranger gets erb, and never Hetu, Invento or the garden', async (t) => {
  const { call } = await bootAuth(t, { env: OPEN_ENV, dev: 'stranger@example.com' });
  await call('/login?rd=/');
  assert.equal((await call('/verify?app=erb')).status, 200);
  assert.equal((await call('/verify?app=erb')).headers.get('x-auth-email'), 'stranger@example.com');
  for (const app of ['hetu', 'invento', 'garden']) assert.equal((await call(`/verify?app=${app}`)).status, 403, app);
  const erb = await connect(call, ERB);
  assert.equal(claims(erb.tok.access_token).aud, ERB);
  for (const resource of [GRAPH, HETU, INVENTO])
    assert.equal((await authorizeAs(call, resource)).status, 403, resource);
  // An erb refresh token can't be turned into a Hetu or Invento token either.
  for (const resource of [GRAPH, INVENTO]) {
    assert.equal(
      (
        await call('/oauth/token', {
          method: 'POST',
          form: {
            grant_type: 'refresh_token',
            refresh_token: erb.tok.refresh_token,
            client_id: erb.reg.client_id,
            resource,
          },
        })
      ).status,
      400,
      resource,
    );
  }
});

test('with sign-in open, Fran still gets everything they are listed for', async (t) => {
  const { call } = await bootAuth(t, { env: OPEN_ENV, dev: 'fran@example.com' });
  await call('/login?rd=/');
  for (const app of ['hetu', 'invento', 'erb']) assert.equal((await call(`/verify?app=${app}`)).status, 200, app);
  assert.equal((await call('/verify?app=garden')).status, 403, 'the garden has no EMAILS line yet: nobody');
});

test('the service refuses to start with Hetu open to everyone', async () => {
  const out = setup({
    DATA_DIR: '/nonexistent-not-created',
    SIGNIN_EMAILS: '*',
    APP_HETU_EMAILS: '*',
    APP_HETU_RESOURCES: GRAPH,
  });
  assert.match(out.problem, /APP_HETU_EMAILS/);
});

test('disconnect Claude from one app: its refresh stops, other apps keep working', async (t) => {
  const { call } = await bootAuth(t, { env: OPEN_ENV, dev: 'fran@example.com' });
  const erb = await connect(call, ERB);
  const hetu = await connect(call, GRAPH);
  const home = await (await call('/account')).text();
  assert.match(home, /Disconnect Claude from erb/);
  assert.match(home, /Disconnect Claude from hetu/);
  const r = await call('/disconnect', { method: 'POST', form: { app: 'erb' } });
  assert.equal(r.status, 200);
  const refresh = (c) =>
    call('/oauth/token', {
      method: 'POST',
      form: { grant_type: 'refresh_token', refresh_token: c.tok.refresh_token, client_id: c.reg.client_id },
    });
  assert.equal((await refresh(erb)).status, 400, 'erb is cut off');
  assert.equal((await refresh(hetu)).status, 200, 'Hetu is not');
  assert.doesNotMatch(await (await call('/account')).text(), /from erb/);
});

test('disconnect needs a sign-in and only touches the signed-in person', async (t) => {
  const a = await bootAuth(t, { env: OPEN_ENV, dev: 'stranger@example.com' });
  const theirs = await connect(a.call, ERB);
  a.jar.clear();
  assert.equal((await a.call('/disconnect', { method: 'POST', form: { app: 'erb' } })).status, 401);
  assert.equal(
    (
      await a.call('/oauth/token', {
        method: 'POST',
        form: { grant_type: 'refresh_token', refresh_token: theirs.tok.refresh_token, client_id: theirs.reg.client_id },
      })
    ).status,
    200,
  );
});

test("an app's server can ask who is signed in by passing the browser's cookie to /verify", async (t) => {
  const { call, base, jar } = await bootAuth(t, { env: OPEN_ENV, dev: 'stranger@example.com' });
  await call('/login?rd=/');
  const cookie = [...jar].map(([k, v]) => `${k}=${v}`).join('; ');
  const r = await fetch(`${base}/verify?app=erb`, { headers: { cookie } });
  assert.equal(r.status, 200);
  assert.equal(r.headers.get('x-auth-email'), 'stranger@example.com');
});

test('invitations and cut-offs work through the pages', async (t) => {
  const env = {
    ...POLICY_ENV,
    OWNER_EMAILS: 'fran@example.com',
    APP_ERB_EMAILS: 'fran@example.com',
    APP_ERB_HOSTS: 'erb.home.test',
    APP_ERB_RESOURCES: ERB,
    APP_ERB_SHARE: 'tree',
  };
  const { call, confirmed } = await bootAuth(t, { env });
  await call('/login?rd=/');
  let r = await confirmed('/invite', { app: 'erb', email: 'ana@example.com', can_invite: '1' });
  assert.equal(r.status, 200);
  assert.match(await r.text(), /ana@example\.com can now sign in to erb/);
  assert.match(await (await call('/account')).text(), /ana@example\.com <span class="badge">may invite<\/span>/);
  r = await call('/cutoff', { method: 'POST', form: { email: 'ana@example.com', app: 'erb' } });
  assert.equal(r.status, 200);
  assert.match(await (await call('/account')).text(), /Let back in/);
  assert.equal((await confirmed('/unblock', { email: 'ana@example.com' })).status, 200);
});

test("the admin API (Hetu's tools) needs the token, and never answers through nginx", async (t) => {
  const ADMIN = 'a'.repeat(40);
  const env = {
    ...POLICY_ENV,
    OWNER_EMAILS: 'fran@example.com',
    APP_ERB_EMAILS: 'fran@example.com',
    APP_ERB_RESOURCES: ERB,
    APP_ERB_SHARE: 'tree',
  };
  const { base } = await bootAuth(t, { env, adminToken: ADMIN });
  const post = (p, body, headers = {}) =>
    fetch(base + p, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${ADMIN}`, ...headers },
      body: JSON.stringify(body),
    });
  assert.equal((await fetch(base + '/admin/people')).status, 401);
  assert.equal((await fetch(base + '/admin/people', { headers: { authorization: 'Bearer wrong' } })).status, 401);
  assert.equal(
    (await post('/admin/invite', { app: 'erb', email: 'ana@example.com' }, { 'x-forwarded-for': '203.0.113.9' }))
      .status,
    401,
  );
  const r = await post('/admin/invite', { app: 'erb', email: 'ana@example.com', can_invite: '1' });
  assert.equal(r.status, 200);
  assert.match((await r.json()).message, /waits for Fran/);
  const people = await (
    await fetch(base + '/admin/people?app=erb', { headers: { authorization: `Bearer ${ADMIN}` } })
  ).json();
  assert.deepEqual(people.people, [], 'nobody is in before their yes');
  assert.deepEqual(
    people.waiting.map((p) => [p.email, p.app, p.may_invite]),
    [['ana@example.com', 'erb', true]],
  );
  assert.equal(
    (await post('/admin/invite', { app: 'hetu', email: 'ben@example.com' })).status,
    400,
    'Hetu is never shared',
  );
});

test('without an admin token the admin API is off', async (t) => {
  const { base } = await bootAuth(t);
  assert.equal((await fetch(base + '/admin/people', { headers: { authorization: 'Bearer ' } })).status, 401);
});

test('forms that act on the signed-in person refuse a post from another home.test page', async (t) => {
  const env = {
    ...POLICY_ENV,
    OWNER_EMAILS: 'fran@example.com',
    APP_ERB_EMAILS: 'fran@example.com',
    APP_ERB_HOSTS: 'erb.home.test',
    APP_ERB_RESOURCES: ERB,
    APP_ERB_SHARE: 'tree',
  };
  const { call, base } = await bootAuth(t, { env });
  await call('/login?rd=/');
  const form = { app: 'erb', email: 'eve@example.com' };
  for (const headers of [
    { origin: 'https://invento.home.test' },
    { origin: 'null' },
    { 'sec-fetch-site': 'same-site' },
  ]) {
    assert.equal((await call('/invite', { method: 'POST', form, headers })).status, 403, JSON.stringify(headers));
    assert.equal((await call('/logout', { method: 'POST', form: { everywhere: '1' }, headers })).status, 403);
  }
  assert.match(await (await call('/account')).text(), /Signed in as/, 'still signed in');
  assert.doesNotMatch(await (await call('/account')).text(), /eve@example\.com/, 'nobody was invited');
  assert.match(
    await (await call('/invite', { method: 'POST', form, headers: { origin: base } })).text(),
    /You’re inviting eve@example\.com to erb/,
  );
  assert.equal(
    (await call('/invite', { method: 'POST', form, headers: { origin: base } })).status,
    403,
    'from Hetu itself it asks for a check',
  );
});

test('with the cookie shared on .home.test, an older host-only session still works and signing out ends both', async () => {
  const db = new DatabaseSync(':memory:');
  const mk = (cookieDomain) =>
    makeAuth({
      db,
      secret: 's'.repeat(64),
      key: keyFromPem(newKeyPem()),
      baseUrl: 'https://hetu.home.test',
      google: {},
      policy: readPolicy(POLICY_ENV),
      cookieDomain,
      devEmail: 'fran@example.com',
    });
  const before = mk('');
  const old = before.login('/').cookies[0].split(';')[0]; // a session from before the switch, host-only
  const after = mk('.home.test');
  const fresh = after.login('/').cookies;
  assert.match(fresh[0], /Domain=\.home\.test/);
  assert.match(fresh[1], /^fran_session=; .*Max-Age=0/, 'and the old host-only cookie is cleared');
  assert.doesNotMatch(fresh[1], /Domain=/);
  const req = (c) => ({ headers: { cookie: c }, socket: {} });
  assert.equal(after.sessionEmail(req(old)), 'fran@example.com');
  const both = `${old}; ${fresh[0].split(';')[0]}`;
  assert.equal(after.sessionEmail(req(both)), 'fran@example.com');
  const out = after.signOut(req(both));
  assert.equal(out.cookies.length, 2);
  assert.equal(after.sessionEmail(req(old)), null);
  assert.equal(after.sessionEmail(req(fresh[0].split(';')[0])), null);
});

test('a session cookie alone can’t connect Claude: that takes a sign-in from the last 10 minutes', async (t) => {
  const { base, call, jar, db } = await bootAuth(t);
  await call('/login');
  const old = [...jar];
  db.prepare('UPDATE sessions SET expires_at = expires_at - ?').run(11 * 60 * 1000);
  const reg = await (await call('/oauth/register', { method: 'POST', body: { redirect_uris: [CB] } })).json();
  const q = new URLSearchParams({
    client_id: reg.client_id,
    redirect_uri: CB,
    response_type: 'code',
    code_challenge: pkce().challenge,
    code_challenge_method: 'S256',
    resource: GRAPH,
  });
  assert.equal((await call('/verify?app=hetu')).status, 200, 'the session itself still works');
  let r = await call('/oauth/authorize?' + q);
  assert.equal(r.status, 302, 'sent to sign in again');
  r = await call('/oauth/authorize?' + q);
  assert.equal(r.status, 200, 'and back to the Allow page');
  // Someone else's copy of the old cookie gains nothing from that.
  r = await fetch(`${base}/oauth/authorize?${q}`, {
    redirect: 'manual',
    headers: { cookie: old.map(([k, v]) => `${k}=${v}`).join('; ') },
  });
  assert.equal(r.status, 302);
});

test('an address with two slashes in front is not read as another one', async (t) => {
  const { base } = await bootAuth(t, { adminToken: 'a'.repeat(40) });
  const { default: http } = await import('node:http');
  const status = (path) =>
    new Promise((ok, no) => {
      const u = new URL(base);
      http
        .get({ host: u.hostname, port: u.port, path, headers: { authorization: `Bearer ${'a'.repeat(40)}` } }, (r) => {
          r.resume();
          ok(r.statusCode);
        })
        .on('error', no);
    });
  assert.equal(await status('/admin/people'), 200);
  for (const p of ['//x/admin/people', '/\\x/admin/people', '//x/verify?app=hetu', '//x/healthz', '//'])
    assert.equal(await status(p), 404, p);
});
