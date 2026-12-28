// The graph with the shared home.test sign-in (auth/): tokens from it open /mcp on both addresses, nothing else does,
// and the graph's own sign-in keeps working during the move (LEGACY_OAUTH) or can be switched off.
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import http from 'node:http';
import { createApp } from '../src/server.js';
import { makeOAuth } from '../src/oauth.js';
import { makeAuthVerifier } from '../src/authjwt.js';
import { tempStore } from './helpers.js';
import { bootAuth, connect, GRAPH, HETU, INVENTO } from '../auth/test/helpers.js';

const TOKEN = 'x'.repeat(40);
const ping = { jsonrpc: '2.0', id: 1, method: 'ping' };

/** fetch() won't send a Host header of our choosing, so a plain http request stands in for nginx. Returns a Response. */
function hfetch(url, { method = 'GET', headers = {}, body } = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request(url, { method, headers }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        const h = new Headers();
        for (const [k, v] of Object.entries(res.headers)) for (const x of [].concat(v)) h.append(k, x);
        resolve(
          new Response(res.statusCode === 202 ? null : Buffer.concat(chunks), { status: res.statusCode, headers: h }),
        );
      });
    });
    req.on('error', reject);
    req.end(body);
  });
}

async function bootGraph(t, { legacy = false, allowed = ['fran@example.com'] } = {}) {
  const a = await bootAuth(t);
  const { store, cleanup } = tempStore();
  const shared = makeAuthVerifier({
    issuer: a.base,
    jwksUrl: a.base + '/.well-known/jwks.json',
    hosts: ['graph.home.test', 'hetu.home.test'],
    allowed,
  });
  const oauth = legacy
    ? makeOAuth({
        db: store.db,
        secret: 's'.repeat(64),
        baseUrl: 'https://graph.home.test',
        google: { clientId: '' },
        allowed,
        devEmail: 'fran@example.com',
      })
    : null;
  const app = createApp(store, { token: TOKEN, oauth, shared });
  await new Promise((r) => app.listen(0, '127.0.0.1', r));
  t.after(() => {
    app.close();
    cleanup();
  });
  const g = `http://127.0.0.1:${app.address().port}`;
  // As nginx would send it: the public host in Host, and X-Forwarded-For set.
  const mcp = (host, tok) =>
    hfetch(g + '/mcp', {
      method: 'POST',
      headers: {
        host,
        'content-type': 'application/json',
        'x-forwarded-for': '203.0.113.9',
        ...(tok ? { authorization: `Bearer ${tok}` } : {}),
      },
      body: JSON.stringify(ping),
    });
  const get = (host, p) => hfetch(g + p, { headers: { host } });
  const few = (tok, body = ping) =>
    hfetch(g + '/mcp/answers', {
      method: 'POST',
      headers: {
        host: 'graph.home.test',
        'content-type': 'application/json',
        'x-forwarded-for': '203.0.113.9',
        ...(tok ? { authorization: `Bearer ${tok}` } : {}),
      },
      body: JSON.stringify(body),
    });
  return { a, mcp, few, get, store, g };
}

test('each address points Claude at the shared sign-in, with its own resource', async (t) => {
  const { a, mcp, get } = await bootGraph(t);
  for (const host of ['graph.home.test', 'hetu.home.test']) {
    const r = await mcp(host);
    assert.equal(r.status, 401);
    assert.equal(
      r.headers.get('www-authenticate'),
      `Bearer resource_metadata="https://${host}/.well-known/oauth-protected-resource/mcp"`,
    );
    const meta = await (await get(host, '/.well-known/oauth-protected-resource/mcp')).json();
    assert.equal(meta.resource, `https://${host}/mcp`);
    assert.deepEqual(meta.authorization_servers, [a.base]);
  }
  assert.equal(
    (await get('elsewhere.example', '/.well-known/oauth-protected-resource/mcp').then((r) => r.json())).resource,
    GRAPH,
    'an unknown host gets the first address',
  );
  assert.equal(
    (await get('graph.home.test', '/.well-known/oauth-authorization-server')).status,
    401,
    'the graph no longer serves its own sign-in when legacy is off',
  );
});

test('a token from the shared sign-in opens /mcp on both addresses', async (t) => {
  const { a, mcp } = await bootGraph(t);
  const { tok } = await connect(a.call, HETU);
  assert.equal((await mcp('hetu.home.test', tok.access_token)).status, 200);
  assert.equal((await mcp('graph.home.test', tok.access_token)).status, 200, 'same app, the other address');
});

test('a connection that only answers opens nothing else, and can’t turn into one that does', async (t) => {
  const { a, mcp, few, get } = await bootGraph(t),
    ANSWERS = `${GRAPH}/answers`,
    no = await few();
  assert.equal(no.status, 401);
  assert.equal(
    no.headers.get('www-authenticate'),
    'Bearer resource_metadata="https://graph.home.test/.well-known/oauth-protected-resource/mcp/answers"',
  );
  assert.equal(
    (await (await get('graph.home.test', '/.well-known/oauth-protected-resource/mcp/answers')).json()).resource,
    ANSWERS,
  );
  assert.equal(a.auth.answersAt(), ANSWERS);
  const { tok, reg } = await connect(a.call, ANSWERS);
  assert.equal((await few(tok.access_token)).status, 200);
  for (const host of ['graph.home.test', 'hetu.home.test'])
    assert.equal((await mcp(host, tok.access_token)).status, 401, host);
  const refresh = (resource) =>
    a.call('/oauth/token', {
      method: 'POST',
      form: {
        grant_type: 'refresh_token',
        refresh_token: tok.refresh_token,
        client_id: reg.client_id,
        ...(resource ? { resource } : {}),
      },
    });
  for (const r of [GRAPH, HETU, INVENTO]) assert.equal((await refresh(r)).status, 400, r);
  const again = await (await refresh()).json();
  assert.equal((await mcp('graph.home.test', again.access_token)).status, 401);
  assert.equal((await few(again.access_token)).status, 200);
  const rpc = async (method, params) =>
    (await few(again.access_token, { jsonrpc: '2.0', id: 1, method, params })).json();
  for (const name of [
    'search',
    'board_add_card',
    'artifact_update',
    'wish_done',
    'card_use',
    'pieces_get',
    'invento_get_item',
    'sync_now',
    'toString',
  ])
    assert.equal((await rpc('tools/call', { name, arguments: {} })).error?.code, -32602, name);
  assert.deepEqual((await rpc('resources/list')).result.resources, []);
  assert.match((await rpc('initialize')).result.instructions, /can't change anything/);
});

test('tokens for another app, forged, expired, or for someone not on ALLOWED_EMAILS are refused', async (t) => {
  const { a, mcp } = await bootGraph(t);
  const inv = await connect(a.call, INVENTO);
  assert.equal(
    (await mcp('graph.home.test', inv.tok.access_token)).status,
    401,
    'an Invento token cannot open the graph',
  );
  const { tok } = await connect(a.call, GRAPH);
  const [h, b] = tok.access_token.split('.');
  const body = JSON.parse(Buffer.from(b, 'base64url'));
  const reb = (c) => Buffer.from(JSON.stringify(c)).toString('base64url');
  assert.equal(
    (
      await mcp(
        'graph.home.test',
        `${h}.${reb({ ...body, email: 'eve@example.com' })}.${tok.access_token.split('.')[2]}`,
      )
    ).status,
    401,
    'changed claims break the signature',
  );
  const other = crypto.generateKeyPairSync('ed25519').privateKey;
  const forged = `${h}.${b}`;
  const sig = crypto.sign(null, Buffer.from(forged), other).toString('base64url');
  assert.equal((await mcp('graph.home.test', `${forged}.${sig}`)).status, 401, 'signed with another key');
  const verifier = makeAuthVerifier({
    issuer: a.base,
    jwksUrl: a.base + '/.well-known/jwks.json',
    hosts: ['graph.home.test'],
    allowed: ['someone@example.com'],
  });
  assert.equal(await verifier.verify(tok.access_token), null, 'not on ALLOWED_EMAILS');
  const later = makeAuthVerifier({
    issuer: a.base,
    jwksUrl: a.base + '/.well-known/jwks.json',
    hosts: ['graph.home.test'],
    allowed: ['fran@example.com'],
    now: () => Date.now() + 2 * 60 * 60 * 1000,
  });
  assert.equal(await later.verify(tok.access_token), null, 'expired after the hour');
  const wrongIssuer = makeAuthVerifier({
    issuer: 'https://auth.example',
    jwksUrl: a.base + '/.well-known/jwks.json',
    hosts: ['graph.home.test'],
    allowed: ['fran@example.com'],
  });
  assert.equal(await wrongIssuer.verify(tok.access_token), null, 'another issuer');
});

test("during the move, a connector made with the graph's own sign-in keeps working", async (t) => {
  const { a, mcp, g } = await bootGraph(t, { legacy: true });
  // The graph's own flow, as a connector made before the move went through it.
  let cookie = '';
  const call = async (p, { method = 'GET', form, body } = {}) => {
    const headers = { host: 'graph.home.test', ...(cookie ? { cookie } : {}) };
    let payload;
    if (form) {
      payload = new URLSearchParams(form).toString();
      headers['content-type'] = 'application/x-www-form-urlencoded';
    }
    if (body) {
      payload = JSON.stringify(body);
      headers['content-type'] = 'application/json';
    }
    const r = await hfetch(g + p, { method, headers, body: payload });
    for (const c of r.headers.getSetCookie?.() || []) {
      const [kv] = c.split(';');
      if (kv.startsWith('gg=') && kv.length > 3) cookie = kv;
    }
    return r;
  };
  const CB = 'https://claude.ai/api/mcp/auth_callback';
  const reg = await (await call('/oauth/register', { method: 'POST', body: { redirect_uris: [CB] } })).json();
  const verifier = crypto.randomBytes(32).toString('base64url');
  const challenge = crypto.createHash('sha256').update(verifier).digest('base64url');
  const q = new URLSearchParams({
    client_id: reg.client_id,
    redirect_uri: CB,
    response_type: 'code',
    code_challenge: challenge,
    code_challenge_method: 'S256',
  });
  let r = await call('/oauth/authorize?' + q);
  for (let i = 0; i < 3 && r.status === 302; i++) {
    const l = new URL(r.headers.get('location'), 'http://x');
    r = await call(l.pathname + l.search);
  }
  const ok = (await r.text()).match(/name="ok" value="([^"]+)"/)[1];
  r = await call('/oauth/authorize', { method: 'POST', form: { ...Object.fromEntries(q), ok, allow: '1' } });
  const code = new URL(r.headers.get('location')).searchParams.get('code');
  const old = await (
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
  ).json();
  assert.equal((await mcp('graph.home.test', old.access_token)).status, 200, 'the old connector still works');
  const fresh = await (
    await call('/oauth/token', {
      method: 'POST',
      form: { grant_type: 'refresh_token', refresh_token: old.refresh_token, client_id: reg.client_id },
    })
  ).json();
  assert.ok(fresh.access_token, 'and still refreshes');
  const { tok } = await connect(a.call, GRAPH);
  assert.equal((await mcp('graph.home.test', tok.access_token)).status, 200, 'new tokens work alongside');
});
