import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import http from 'node:http';
import { createApp } from '../src/server.js';
import { makeOAuth } from '../src/oauth.js';
import { makeRelay } from '../src/relay.js';
import { tempStore } from './helpers.js';

const TOKEN = 'x'.repeat(40);
const CB = 'https://claude.ai/api/mcp/auth_callback';

async function boot(t, { allowed = ['fran@example.com'], dev = 'fran@example.com', relay } = {}) {
  const { store, cleanup } = tempStore();
  let base;
  const server = createApp(store, { token: TOKEN, relay, oauth: null });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
  server.close();
  // Again, now that the address is known (BASE_URL goes into the metadata and redirects).
  const oauth = makeOAuth({
    db: store.db,
    secret: 's'.repeat(64),
    baseUrl: base,
    google: { clientId: '' },
    allowed,
    devEmail: dev,
  });
  const app = createApp(store, { token: TOKEN, oauth, relay });
  await new Promise((r) => app.listen(Number(new URL(base).port), '127.0.0.1', r));
  t.after(() => {
    app.close();
    cleanup();
  });
  let cookie = '';
  const call = async (p, { method = 'GET', body, form, headers = {} } = {}) => {
    const h = { ...headers, ...(cookie ? { cookie } : {}) };
    let payload;
    if (form) {
      payload = new URLSearchParams(form).toString();
      h['content-type'] = 'application/x-www-form-urlencoded';
    } else if (body) {
      payload = JSON.stringify(body);
      h['content-type'] = 'application/json';
    }
    const r = await fetch(base + p, { method, headers: h, body: payload, redirect: 'manual' });
    const set = r.headers.getSetCookie?.() || [];
    for (const c of set) {
      const [kv] = c.split(';');
      if (kv.startsWith('gg=') && kv.length > 3) cookie = kv;
    }
    return r;
  };
  return { base, call, store, setCookie: (c) => (cookie = c) };
}

const pkce = () => {
  const verifier = crypto.randomBytes(32).toString('base64url');
  return { verifier, challenge: crypto.createHash('sha256').update(verifier).digest('base64url') };
};

async function connect(call) {
  const reg = await (
    await call('/oauth/register', { method: 'POST', body: { redirect_uris: [CB], client_name: 'Claude' } })
  ).json();
  const { verifier, challenge } = pkce();
  const q = new URLSearchParams({
    client_id: reg.client_id,
    redirect_uri: CB,
    response_type: 'code',
    code_challenge: challenge,
    code_challenge_method: 'S256',
    state: 'st',
  });
  let r = await call('/oauth/authorize?' + q);
  // Not signed in: off to sign in (dev sign-in here, Google in production), then back.
  for (let i = 0; i < 3 && r.status === 302; i++) r = await call(r.headers.get('location'));
  const pageHtml = await r.text();
  assert.match(pageHtml, /Connect Claude to Hetu\?/);
  assert.match(pageHtml, /fran@example\.com/);
  const ok = pageHtml.match(/name="ok" value="([^"]+)"/)[1];
  r = await call('/oauth/authorize', { method: 'POST', form: { ...Object.fromEntries(q), ok, allow: '1' } });
  const back = new URL(r.headers.get('location'));
  assert.equal(back.origin + back.pathname, CB);
  assert.equal(back.searchParams.get('state'), 'st');
  const tok = await (
    await call('/oauth/token', {
      method: 'POST',
      form: {
        grant_type: 'authorization_code',
        code: back.searchParams.get('code'),
        client_id: reg.client_id,
        redirect_uri: CB,
        code_verifier: verifier,
      },
    })
  ).json();
  return { reg, tok, verifier, back };
}

test('discovery points Claude at the sign-in, and /mcp asks for it', async (t) => {
  const { call, base } = await boot(t);
  const r = await call('/mcp', { method: 'POST', body: {} });
  assert.equal(r.status, 401);
  assert.match(
    r.headers.get('www-authenticate'),
    /resource_metadata=".*\/\.well-known\/oauth-protected-resource\/mcp"/,
  );
  const meta = await (await call('/.well-known/oauth-authorization-server')).json();
  assert.equal(meta.token_endpoint, base + '/oauth/token');
  assert.deepEqual(meta.code_challenge_methods_supported, ['S256']);
  assert.equal((await (await call('/.well-known/oauth-protected-resource/mcp')).json()).resource, base + '/mcp');
});

test('only Claude can register: other return addresses are refused', async (t) => {
  const { call } = await boot(t);
  assert.equal(
    (await call('/oauth/register', { method: 'POST', body: { redirect_uris: ['https://evil.example/cb'] } })).status,
    400,
  );
  assert.equal(
    (await call('/oauth/register', { method: 'POST', body: { redirect_uris: ['http://localhost:3333/callback'] } }))
      .status,
    201,
    'Claude Code on this computer',
  );
});

test('connecting: sign in, Allow, a code for a token, then the MCP works; refresh tokens turn over', async (t) => {
  const { call } = await boot(t);
  const { reg, tok, back } = await connect(call);
  assert.ok(tok.access_token && tok.refresh_token);
  const r = await call('/mcp', {
    method: 'POST',
    body: { jsonrpc: '2.0', id: 1, method: 'tools/list' },
    headers: { authorization: `Bearer ${tok.access_token}` },
  });
  assert.equal(r.status, 200);
  assert.ok((await r.json()).result.tools.some((x) => x.name === 'search'));
  // A code works once.
  assert.equal(
    (
      await call('/oauth/token', {
        method: 'POST',
        form: {
          grant_type: 'authorization_code',
          code: back.searchParams.get('code'),
          client_id: reg.client_id,
          redirect_uri: CB,
          code_verifier: 'x',
        },
      })
    ).status,
    400,
  );
  const fresh = await (
    await call('/oauth/token', {
      method: 'POST',
      form: { grant_type: 'refresh_token', refresh_token: tok.refresh_token, client_id: reg.client_id },
    })
  ).json();
  assert.ok(fresh.access_token && fresh.refresh_token !== tok.refresh_token);
  const other = await (await call('/oauth/register', { method: 'POST', body: { redirect_uris: [CB] } })).json();
  assert.equal(
    (
      await call('/oauth/token', {
        method: 'POST',
        form: { grant_type: 'refresh_token', refresh_token: fresh.refresh_token, client_id: other.client_id },
      })
    ).status,
    400,
    'another client cannot use it',
  );
});

test('a wrong PKCE verifier, a forged token, or the read API with a Claude token are refused', async (t) => {
  const { call } = await boot(t);
  const reg = await (await call('/oauth/register', { method: 'POST', body: { redirect_uris: [CB] } })).json();
  const { challenge } = pkce();
  const q = new URLSearchParams({
    client_id: reg.client_id,
    redirect_uri: CB,
    response_type: 'code',
    code_challenge: challenge,
    code_challenge_method: 'S256',
  });
  let r = await call('/oauth/authorize?' + q);
  r = await call(r.headers.get('location'));
  r = await call(r.headers.get('location'));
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
          code_verifier: 'wrong-verifier',
        },
      })
    ).status,
    400,
  );
  assert.equal(
    (
      await call('/mcp', {
        method: 'POST',
        body: {},
        headers: { authorization: 'Bearer ZmF5ZUBleGFtcGxlLmNvbQ.99999999999999.forged' },
      })
    ).status,
    401,
  );
  const { tok } = await connect(call);
  assert.equal(
    (await call('/api/stats', { headers: { authorization: `Bearer ${tok.access_token}` } })).status,
    401,
    'the read API takes only the graph token',
  );
  assert.equal(
    (
      await call('/mcp', {
        method: 'POST',
        body: { jsonrpc: '2.0', id: 1, method: 'ping' },
        headers: { authorization: `Bearer ${TOKEN}` },
      })
    ).status,
    200,
    'the graph token works on /mcp too',
  );
});

test('Cancel sends Claude an access_denied, and a stale Allow page is refused', async (t) => {
  const { call } = await boot(t);
  const reg = await (await call('/oauth/register', { method: 'POST', body: { redirect_uris: [CB] } })).json();
  const { challenge } = pkce();
  const q = new URLSearchParams({
    client_id: reg.client_id,
    redirect_uri: CB,
    response_type: 'code',
    code_challenge: challenge,
    code_challenge_method: 'S256',
  });
  let r = await call('/oauth/authorize?' + q);
  r = await call(r.headers.get('location'));
  r = await call(r.headers.get('location'));
  const ok = (await r.text()).match(/name="ok" value="([^"]+)"/)[1];
  r = await call('/oauth/authorize', { method: 'POST', form: { ...Object.fromEntries(q), ok, allow: '0' } });
  assert.equal(new URL(r.headers.get('location')).searchParams.get('error'), 'access_denied');
  r = await call('/oauth/authorize', { method: 'POST', form: { ...Object.fromEntries(q), ok: '1.bad', allow: '1' } });
  assert.equal(r.status, 400);
});

test('relayed tools come through the graph MCP for a signed-in Claude', async (t) => {
  const up = http.createServer((req, res) => {
    let b = '';
    req.on('data', (d) => (b += d));
    req.on('end', () => {
      const m = JSON.parse(b);
      const result =
        m.method === 'tools/list'
          ? { tools: [{ name: 'list_boxes', description: 'Boxes', inputSchema: { type: 'object' } }] }
          : { content: [{ type: 'text', text: 'B-001' }] };
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ jsonrpc: '2.0', id: m.id, result }));
    });
  });
  await new Promise((r) => up.listen(0, '127.0.0.1', r));
  t.after(() => up.close());
  const relay = makeRelay([
    { prefix: 'invento', label: 'Invento', url: `http://127.0.0.1:${up.address().port}/mcp`, token: 't' },
  ]);
  const { call } = await boot(t, { relay });
  const { tok } = await connect(call);
  const auth = { authorization: `Bearer ${tok.access_token}` };
  const list = await (
    await call('/mcp', { method: 'POST', body: { jsonrpc: '2.0', id: 1, method: 'tools/list' }, headers: auth })
  ).json();
  assert.ok(
    list.result.tools.some((x) => x.name === 'invento_list_boxes') &&
      list.result.tools.some((x) => x.name === 'find_path'),
  );
  const r = await (
    await call('/mcp', {
      method: 'POST',
      body: { jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'invento_list_boxes', arguments: {} } },
      headers: auth,
    })
  ).json();
  assert.equal(r.result.content[0].text, 'B-001');
  const init = await (
    await call('/mcp', {
      method: 'POST',
      body: { jsonrpc: '2.0', id: 3, method: 'initialize', params: {} },
      headers: auth,
    })
  ).json();
  assert.equal(init.result.capabilities.tools.listChanged, false);
});

test('taken off ALLOWED_EMAILS, a token stops working', async (t) => {
  const { call, store } = await boot(t);
  const { tok } = await connect(call);
  const before = makeOAuth({
    db: store.db,
    secret: 's'.repeat(64),
    baseUrl: 'http://x',
    google: {},
    allowed: ['fran@example.com'],
  });
  const after = makeOAuth({
    db: store.db,
    secret: 's'.repeat(64),
    baseUrl: 'http://x',
    google: {},
    allowed: ['someone@example.com'],
  });
  assert.equal(before.accessEmail(tok.access_token), 'fran@example.com');
  assert.equal(after.accessEmail(tok.access_token), null);
  assert.throws(
    () => after.tokenGrant({ grant_type: 'refresh_token', refresh_token: tok.refresh_token, client_id: 'x.y' }),
    /client/,
  );
});

test('from outside (through nginx) only a sign-in opens /mcp, not the graph token', async (t) => {
  const { call } = await boot(t);
  const body = { jsonrpc: '2.0', id: 1, method: 'ping' };
  assert.equal(
    (
      await call('/mcp', {
        method: 'POST',
        body,
        headers: { authorization: `Bearer ${TOKEN}`, 'x-forwarded-for': '203.0.113.9' },
      })
    ).status,
    401,
  );
  const { tok } = await connect(call);
  assert.equal(
    (
      await call('/mcp', {
        method: 'POST',
        body,
        headers: { authorization: `Bearer ${tok.access_token}`, 'x-forwarded-for': '203.0.113.9' },
      })
    ).status,
    200,
  );
});

test('a replaced refresh token works once more (a lost answer), then never', async (t) => {
  const { call } = await boot(t);
  const { reg, tok } = await connect(call);
  const refresh = (rt) =>
    call('/oauth/token', {
      method: 'POST',
      form: { grant_type: 'refresh_token', refresh_token: rt, client_id: reg.client_id },
    });
  assert.equal((await refresh(tok.refresh_token)).status, 200);
  assert.equal((await refresh(tok.refresh_token)).status, 200, 'once more within a minute');
  assert.equal((await refresh(tok.refresh_token)).status, 400, 'not a third time');
});

test('an odd cookie from another app on the domain does not break sign-in', async (t) => {
  const { call, setCookie } = await boot(t);
  setCookie('other=%E0%A4%A');
  const reg = await (await call('/oauth/register', { method: 'POST', body: { redirect_uris: [CB] } })).json();
  const r = await call(
    '/oauth/authorize?' +
      new URLSearchParams({
        client_id: reg.client_id,
        redirect_uri: CB,
        response_type: 'code',
        code_challenge: 'a'.repeat(43),
        code_challenge_method: 'S256',
      }),
  );
  assert.equal(r.status, 302);
});

test('the Allow page does not block the redirect back to Claude', async (t) => {
  const { call } = await boot(t);
  const reg = await (await call('/oauth/register', { method: 'POST', body: { redirect_uris: [CB] } })).json();
  let r = await call(
    '/oauth/authorize?' +
      new URLSearchParams({
        client_id: reg.client_id,
        redirect_uri: CB,
        response_type: 'code',
        code_challenge: 'a'.repeat(43),
        code_challenge_method: 'S256',
      }),
  );
  for (let i = 0; i < 3 && r.status === 302; i++) r = await call(r.headers.get('location'));
  assert.equal(r.status, 200);
  assert.doesNotMatch(r.headers.get('content-security-policy'), /form-action/);
  assert.match(r.headers.get('content-security-policy'), /frame-ancestors 'none'/);
});

test('Claude sees the name Hetu: on the Allow page and in the metadata', async (t) => {
  const { call } = await boot(t);
  assert.equal((await (await call('/.well-known/oauth-protected-resource/mcp')).json()).resource_name, 'Hetu (河图)');
  const reg = await (await call('/oauth/register', { method: 'POST', body: { redirect_uris: [CB] } })).json();
  let r = await call(
    '/oauth/authorize?' +
      new URLSearchParams({
        client_id: reg.client_id,
        redirect_uri: CB,
        response_type: 'code',
        code_challenge: 'a'.repeat(43),
        code_challenge_method: 'S256',
      }),
  );
  for (let i = 0; i < 3 && r.status === 302; i++) r = await call(r.headers.get('location'));
  const page = await r.text();
  assert.match(page, /Connect Claude to Hetu\?/);
  assert.match(page, /<title>Connect Claude · Hetu<\/title>/);
});
