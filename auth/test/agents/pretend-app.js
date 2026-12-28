// A pretend app on the internet for the tests of connected apps: its MCP server, and the place where people sign in to it. Nothing here is a real account.
import http from 'node:http';
import crypto from 'node:crypto';

export const ISSUER = 'https://sign.example.net',
  APP = 'https://app.example.net/mcp';
const sha = (s) => crypto.createHash('sha256').update(s).digest('base64url');
export const READS = { readOnlyHint: true };
export const TOOLS = [
  {
    name: 'look_up',
    description: 'Finds pages.',
    annotations: READS,
    inputSchema: {
      type: 'object',
      properties: { query: { type: 'string', description: 'What to find' } },
      required: ['query'],
    },
  },
  {
    name: 'today',
    description: 'What is on today.',
    annotations: READS,
    inputSchema: {
      type: 'object',
      properties: { done: { type: 'boolean' }, part: { type: 'string', enum: ['morning', 'evening'] } },
    },
  },
  { name: 'page', annotations: READS, inputSchema: { type: 'object', properties: { n: { type: 'number' } } } },
  {
    name: 'write',
    description: 'Writes a page.',
    annotations: { readOnlyHint: false },
    inputSchema: { type: 'object', properties: {} },
  },
  { name: 'silent', description: 'Says nothing of what it does.', inputSchema: { type: 'object', properties: {} } },
];

/** at: { url, issuer }. modern: it speaks the newest MCP, or the one before with sessions. Everything it does can be changed while it runs: a.tools, a.answer, a.meta, a.about, a.on. */
export async function pretendApp(t, { url = APP, issuer = ISSUER, modern = true } = {}) {
  const a = {
    url,
    issuer,
    modern,
    tools: structuredClone(TOOLS),
    calls: [], // what was used: { name, arguments }
    requests: [], // every request: { host, path, method, headers, body }
    codes: new Map(),
    access: new Set(),
    refresh: new Set(),
    revoked: [],
    renewed: 0,
    lasts: 3600,
    scope: undefined, // what it says a sign-in allows
    key: '',
    keyIn: 'authorization',
    open: false, // it wants no sign-in
    answer: () => ({ content: [{ type: 'text', text: 'Rice, 2 kg' }] }),
    meta: {},
    about: {},
    on: null, // (req, res, body) → true when it answered
  };
  const session = 's-1';
  const send = (res, status, body, headers = {}) => {
    res.writeHead(status, { 'content-type': 'application/json', ...headers });
    res.end(typeof body === 'string' ? body : JSON.stringify(body));
  };
  const give = () => {
    const access = `at-${crypto.randomBytes(8).toString('hex')}`,
      refresh = `rt-${crypto.randomBytes(8).toString('hex')}`;
    a.access.add(access);
    a.refresh.add(refresh);
    return { access_token: access, refresh_token: refresh, token_type: 'Bearer', expires_in: a.lasts, scope: a.scope };
  };
  const server = http.createServer(async (req, res) => {
    let body = '';
    for await (const c of req) body += c;
    const host = req.headers.host,
      u = new URL(req.url, `https://${host}`);
    a.requests.push({ host, path: u.pathname, method: req.method, headers: req.headers, body });
    if (a.on && (await a.on(req, res, body, u))) return;
    const app = new URL(a.url),
      sign = new URL(a.issuer);
    if (host === app.host && u.pathname === `/.well-known/oauth-protected-resource${app.pathname}`)
      return send(res, 200, {
        resource: a.url,
        authorization_servers: [a.issuer],
        scopes_supported: ['pages:read', 'pages:write'],
        ...a.about,
      });
    if (host === sign.host) {
      if (u.pathname === '/.well-known/oauth-authorization-server')
        return send(res, 200, {
          issuer: a.issuer,
          authorization_endpoint: `${a.issuer}/authorize`,
          token_endpoint: `${a.issuer}/token`,
          registration_endpoint: `${a.issuer}/register`,
          revocation_endpoint: `${a.issuer}/revoke`,
          code_challenge_methods_supported: ['S256'],
          ...a.meta,
        });
      if (u.pathname === '/register') return send(res, 201, { client_id: 'client-1', ...JSON.parse(body) });
      const f = Object.fromEntries(new URLSearchParams(body));
      if (u.pathname === '/token' && f.grant_type === 'authorization_code') {
        const c = a.codes.get(f.code);
        a.codes.delete(f.code);
        return c &&
          c.code_challenge === sha(f.code_verifier) &&
          c.redirect_uri === f.redirect_uri &&
          c.resource === f.resource
          ? send(res, 200, give())
          : send(res, 400, { error: 'invalid_grant' });
      }
      if (u.pathname === '/token' && f.grant_type === 'refresh_token') {
        if (!a.refresh.delete(f.refresh_token)) return send(res, 400, { error: 'invalid_grant' }); // each works once
        a.renewed++;
        return send(res, 200, give());
      }
      if (u.pathname === '/revoke') {
        a.revoked.push(f.token);
        return send(res, 200, {});
      }
    }
    if (host === app.host && u.pathname === app.pathname && req.method === 'POST') {
      const has = a.key
        ? req.headers[a.keyIn]?.replace(/^Bearer /, '') === a.key
        : a.access.has(req.headers.authorization?.slice(7));
      if (!a.open && !has)
        return send(
          res,
          401,
          {},
          {
            'www-authenticate': `Bearer resource_metadata="${app.origin}/.well-known/oauth-protected-resource${app.pathname}"`,
          },
        );
      const m = JSON.parse(body),
        said = (result) => send(res, 200, { jsonrpc: '2.0', id: m.id, result });
      if (a.modern ? !m.params?._meta : m.method !== 'initialize' && req.headers['mcp-session-id'] !== session)
        return send(res, 400, { jsonrpc: '2.0', id: m.id, error: { code: -32600, message: 'Not that way' } });
      if (m.method === 'initialize')
        return send(
          res,
          200,
          { jsonrpc: '2.0', id: m.id, result: { protocolVersion: '2025-11-25', capabilities: {} } },
          { 'mcp-session-id': session },
        );
      if (m.method.startsWith('notifications/')) return res.writeHead(202).end();
      if (m.method === 'tools/list') return said({ tools: a.tools });
      if (m.method === 'tools/call') {
        a.calls.push({ name: m.params.name, arguments: m.params.arguments });
        const out = await a.answer(m, req, res);
        if (!out) return;
        if (a.modern) return said({ resultType: 'complete', ...out });
        res.writeHead(200, { 'content-type': 'text/event-stream' });
        return void res.write(
          `event: message\r\ndata: ${JSON.stringify({ jsonrpc: '2.0', id: m.id, result: out })}\r\n\r\n`,
        ); // and it stays open
      }
    }
    send(res, 404, {});
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  t.after(() => {
    server.closeAllConnections();
    server.close();
  });
  const { port } = server.address();
  /** For makeApps: every connection goes to this server, whatever the name. */
  a.dial = (far) => ({
    request: http.request,
    options: { ...far, host: '127.0.0.1', port, lookup: undefined, headers: { ...far.headers, host: far.host } },
  });
  /** What a person does on the page Hetu sent them to: the address they come back at. */
  a.agree = (go, more = {}) => {
    const u = new URL(go),
      q = Object.fromEntries(u.searchParams),
      code = crypto.randomBytes(8).toString('hex');
    a.asked = q;
    a.codes.set(code, q);
    const back = new URL(q.redirect_uri);
    back.search = new URLSearchParams({ code, state: q.state, iss: a.issuer, ...more }).toString();
    return back;
  };
  return a;
}
