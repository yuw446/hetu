// Signing in, so the graph can be added to Claude as a connector (claude.ai custom connectors use OAuth).
//
// The same pattern as Invento's: Claude registers itself (/oauth/register), sends Fran here to sign in with Google
// (only ALLOWED_EMAILS get in) and to press Allow, then holds a token that acts as them. Only Claude can connect:
// the return address has to be claude.ai's or claude.com's, or a program on this computer (Claude Code).
import crypto from 'node:crypto';

const ACCESS_TTL = 60 * 60 * 1000;
const REFRESH_TTL = 180 * 24 * 60 * 60 * 1000;
const LOGIN_TTL = 30 * 24 * 60 * 60 * 1000;
const CODE_TTL = 5 * 60 * 1000;
const CONSENT_TTL = 10 * 60 * 1000;
const GRACE = 60 * 1000;
const CLAUDE_CALLBACKS = new Set([
  'https://claude.ai/api/mcp/auth_callback',
  'https://claude.com/api/mcp/auth_callback',
]);
const LOOPBACK = new Set(['localhost', '127.0.0.1', '[::1]']);

const b64 = (s) => Buffer.from(s).toString('base64url');
const unb64 = (s) => Buffer.from(String(s), 'base64url').toString();
const sha = (s) => crypto.createHash('sha256').update(String(s)).digest('base64url');
const esc = (s) =>
  String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

export class OAuthError extends Error {
  constructor(status, body) {
    super(body.error_description || body.error);
    this.status = status;
    this.body = body;
  }
}

export function makeOAuth({ db, secret, baseUrl, google, allowed, devEmail = '' }) {
  const BASE = String(baseUrl || '').replace(/\/$/, '');
  const ALLOWED = new Set([...allowed].map((e) => String(e).trim().toLowerCase()).filter(Boolean));
  const sign = (v) => crypto.createHmac('sha256', secret).update(v).digest('base64url');
  const sameSig = (a, b) => {
    const x = Buffer.from(String(a)),
      y = Buffer.from(String(b));
    return x.length === y.length && crypto.timingSafeEqual(x, y);
  };
  const mayEnter = (email) => ALLOWED.has(String(email).toLowerCase()) || (!!devEmail && email === devEmail);

  db.exec(`CREATE TABLE IF NOT EXISTS oauth_grants (
    id INTEGER PRIMARY KEY, email TEXT NOT NULL, client TEXT NOT NULL, refresh_hash TEXT NOT NULL UNIQUE,
    prev_hash TEXT, prev_until INTEGER, expires_at INTEGER NOT NULL, created_at TEXT NOT NULL DEFAULT (datetime('now')))`);

  // ---------- signed values: login cookie, access token, client id ----------
  const token = (kind, email, ttl) => {
    const body = `${b64(email)}.${Date.now() + ttl}`;
    return `${body}.${sign(`${kind}:${body}`)}`;
  };
  function readSigned(kind, t) {
    const [e, exp, sig, extra] = String(t || '').split('.');
    if (
      !e ||
      !exp ||
      !sig ||
      extra !== undefined ||
      !sameSig(sig, sign(`${kind}:${e}.${exp}`)) ||
      Number(exp) < Date.now()
    )
      return null;
    const email = unb64(e);
    return mayEnter(email) ? email : null; // taken off ALLOWED_EMAILS: out at the next restart
  }
  /** The email an access token stands for, or null. */
  const accessEmail = (t) => readSigned('access', t);

  function cookies(req) {
    const out = {};
    for (const part of (req.headers.cookie || '').split(';')) {
      const i = part.indexOf('=');
      if (i <= 0) continue;
      try {
        out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
      } catch {} // another app's odd cookie on .home.test
    }
    return out;
  }
  const secure = BASE.startsWith('https://') ? '; Secure' : '';
  const cookie = (name, value, maxAgeMs) =>
    `${name}=${encodeURIComponent(value)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${Math.floor(maxAgeMs / 1000)}${secure}`;
  const signedIn = (req) => readSigned('login', cookies(req).gg);

  // ---------- clients (dynamic registration; nothing stored, the id carries its own return addresses) ----------
  function okRedirect(uri) {
    let u;
    try {
      u = new URL(uri);
    } catch {
      return false;
    }
    if (u.hash || u.username || u.password) return false;
    return CLAUDE_CALLBACKS.has(uri) || (u.protocol === 'http:' && LOOPBACK.has(u.hostname));
  }
  function readClient(id) {
    const [body, sig] = String(id || '').split('.');
    if (!body || !sig || !sameSig(sig, sign('client:' + body))) return null;
    try {
      const c = JSON.parse(unb64(body));
      return Array.isArray(c.r) ? { redirects: c.r, name: String(c.n || '') } : null;
    } catch {
      return null;
    }
  }
  function redirectMatches(client, uri) {
    if (client.redirects.includes(uri)) return true;
    let u;
    try {
      u = new URL(uri);
    } catch {
      return false;
    }
    if (u.protocol !== 'http:' || !LOOPBACK.has(u.hostname)) return false; // Claude Code picks a new port each time
    return client.redirects.some((r) => {
      try {
        const v = new URL(r);
        return v.protocol === 'http:' && v.hostname === u.hostname && v.pathname === u.pathname;
      } catch {
        return false;
      }
    });
  }
  function register(body) {
    const uris = Array.isArray(body?.redirect_uris) ? body.redirect_uris.map(String) : [];
    if (!uris.length || uris.length > 10 || uris.some((u) => u.length > 500 || !okRedirect(u))) {
      throw new OAuthError(400, {
        error: 'invalid_redirect_uri',
        error_description: "Only Claude can connect here: claude.ai's address, or http on this computer",
      });
    }
    const name = String(body.client_name || '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 60);
    const b = b64(JSON.stringify({ r: uris, n: name }));
    return {
      client_id: `${b}.${sign('client:' + b)}`,
      client_id_issued_at: Math.floor(Date.now() / 1000),
      client_name: name || undefined,
      redirect_uris: uris,
      token_endpoint_auth_method: 'none',
      grant_types: ['authorization_code', 'refresh_token'],
      response_types: ['code'],
    };
  }

  const resourceMeta = () => ({
    resource: BASE + '/mcp',
    authorization_servers: [BASE],
    bearer_methods_supported: ['header'],
    scopes_supported: ['graph'],
    resource_name: 'Hetu (河图)',
  });
  const serverMeta = () => ({
    issuer: BASE,
    authorization_endpoint: BASE + '/oauth/authorize',
    token_endpoint: BASE + '/oauth/token',
    registration_endpoint: BASE + '/oauth/register',
    response_types_supported: ['code'],
    response_modes_supported: ['query'],
    grant_types_supported: ['authorization_code', 'refresh_token'],
    code_challenge_methods_supported: ['S256'],
    token_endpoint_auth_methods_supported: ['none'],
    scopes_supported: ['graph'],
    authorization_response_iss_parameter_supported: true,
  });

  // ---------- Google sign-in ----------
  function googleStart(next) {
    if (!google.clientId) {
      if (devEmail) return { redirect: '/auth/dev?next=' + encodeURIComponent(next), cookies: [] };
      throw new OAuthError(503, {
        error: 'server_error',
        error_description: 'Google sign-in is not set up (GOOGLE_CLIENT_ID).',
      });
    }
    const state = crypto.randomBytes(16).toString('hex');
    const u = new URL(google.authUrl);
    u.search = new URLSearchParams({
      client_id: google.clientId,
      redirect_uri: `${BASE}/auth/google/callback`,
      response_type: 'code',
      scope: 'openid email',
      state,
      prompt: 'select_account',
    }).toString();
    return {
      redirect: u.toString(),
      cookies: [cookie('gg_state', `${state}.${sign('state:' + state)}.${b64(next)}`, 10 * 60 * 1000)],
    };
  }
  const safeNext = (n) => (typeof n === 'string' && n.startsWith('/oauth/authorize?') ? n : '/');
  async function googleBack(req, url, fetchImpl = fetch) {
    const clear = cookie('gg_state', '', 0);
    const [state, sig, nextB64] = String(cookies(req).gg_state || '').split('.');
    const next = safeNext(nextB64 ? unb64(nextB64) : '/');
    const fail = (why) => ({
      page: page('Can’t sign in', `<h1>Can’t sign in</h1><p>${esc(why)}</p>`),
      status: 400,
      cookies: [clear],
    });
    if (url.searchParams.get('error')) return fail('Sign-in was cancelled.');
    if (
      !state ||
      !sameSig(sig, sign('state:' + state)) ||
      state !== url.searchParams.get('state') ||
      !url.searchParams.get('code')
    )
      return fail('That sign-in expired. Start connecting again.');
    const r = await fetchImpl(google.tokenUrl, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      signal: AbortSignal.timeout(15000),
      body: new URLSearchParams({
        code: url.searchParams.get('code'),
        client_id: google.clientId,
        client_secret: google.secret,
        redirect_uri: `${BASE}/auth/google/callback`,
        grant_type: 'authorization_code',
      }),
    }).catch(() => null);
    const tok = r ? await r.json().catch(() => ({})) : {};
    if (!r?.ok || !tok.id_token) return fail('Google did not confirm the sign-in.');
    // The ID token comes straight from Google's token endpoint over https (OpenID Connect Core 3.1.3.7).
    let claims = {};
    try {
      claims = JSON.parse(unb64(String(tok.id_token).split('.')[1]));
    } catch {}
    const email = String(claims.email || '').toLowerCase();
    if (
      !['https://accounts.google.com', 'accounts.google.com'].includes(claims.iss) ||
      claims.aud !== google.clientId ||
      Number(claims.exp) * 1000 < Date.now() ||
      claims.email_verified !== true ||
      !email
    )
      return fail('Google did not confirm the sign-in.');
    if (!mayEnter(email)) return fail('This Google account isn’t allowed here.');
    return { redirect: next, cookies: [clear, cookie('gg', token('login', email, LOGIN_TTL), LOGIN_TTL)] };
  }

  // ---------- authorize (the Allow page) ----------
  const page = (
    title,
    inner,
  ) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${esc(title)} · Hetu</title>
<style>body{font:16px/1.5 system-ui,sans-serif;margin:0;display:grid;place-items:center;min-height:100vh;background:#fbfaf7;color:#1d1b22}
@media(prefers-color-scheme:dark){body{background:#16151c;color:#ecebf1}}main{max-width:26rem;padding:2rem}button{font:inherit;width:100%;padding:.8rem;margin-top:.6rem;border-radius:.7rem;border:1px solid #8a83a8;background:transparent;color:inherit}button.primary{background:#8a83a8;color:#fff;border:0}</style></head><body><main>${inner}</main></body></html>`;

  function readAuthorize(q) {
    const client = readClient(q.client_id);
    if (!client) return { problem: "This app isn't registered here. Remove the connector and add it again." };
    const redirect = String(q.redirect_uri || (client.redirects.length === 1 ? client.redirects[0] : ''));
    if (!redirectMatches(client, redirect))
      return { problem: "This sign-in asks to go back somewhere the app didn't register." };
    return {
      redirect,
      named: !!q.redirect_uri,
      clientId: String(q.client_id),
      state: q.state == null ? undefined : String(q.state),
      challenge: String(q.code_challenge || ''),
      method: String(q.code_challenge_method || ''),
      responseType: String(q.response_type || ''),
    };
  }
  const back = (a, params) => {
    const u = new URL(a.redirect);
    for (const [k, v] of Object.entries({ ...params, state: a.state, iss: BASE }))
      if (v !== undefined) u.searchParams.set(k, v);
    return u.toString();
  };
  const consentKey = (email, a, t) =>
    `${t}.${sign(`consent:${t}:${email}:${sha(a.clientId)}:${a.named ? a.redirect : ''}:${a.challenge}:${a.state ?? ''}`)}`;
  const consentOk = (email, a, key) => {
    const t = Number(String(key || '').split('.')[0]);
    return t > Date.now() - CONSENT_TTL && sameSig(String(key), consentKey(email, a, t));
  };

  const codes = new Map();
  /** Answer GET or POST /oauth/authorize: { page, status } | { redirect, cookies? }. */
  function authorize(req, q, method) {
    const a = readAuthorize(q);
    if (a.problem)
      return { page: page('Can’t connect', `<h1>Can’t connect</h1><p>${esc(a.problem)}</p>`), status: 400 };
    const email = signedIn(req);
    if (!email) {
      const { allow, ok, ...rest } = q;
      return googleStart('/oauth/authorize?' + new URLSearchParams(rest).toString());
    }
    if (a.responseType !== 'code') return { redirect: back(a, { error: 'unsupported_response_type' }) };
    if (!/^[A-Za-z0-9_-]{43,128}$/.test(a.challenge) || a.method !== 'S256')
      return { redirect: back(a, { error: 'invalid_request', error_description: 'PKCE with S256 is required' }) };
    if (method === 'GET') {
      const to = new URL(a.redirect);
      const local = LOOPBACK.has(to.hostname);
      const hidden = Object.entries({
        client_id: a.clientId,
        redirect_uri: a.named ? a.redirect : undefined,
        state: a.state,
        code_challenge: a.challenge,
        code_challenge_method: a.method,
        response_type: a.responseType,
        ok: consentKey(email, a, Date.now()),
      })
        .filter(([, v]) => v !== undefined)
        .map(([k, v]) => `<input type="hidden" name="${k}" value="${esc(v)}">`)
        .join('');
      return {
        page: page(
          'Connect Claude',
          `<h1>Connect ${local ? 'Claude Code' : 'Claude'} to Hetu?</h1>
<p>Signed in as <b>${esc(email)}</b>. It will be able to search Hetu (河图), the graph that links your apps, and use Invento's and the garden's own tools as you, including changing and deleting things there.</p>
<p>After this you go back to <b>${esc(local ? 'a program on this computer' : to.hostname)}</b>. Only allow it if you just added this connector yourself.</p>
<form method="post" action="/oauth/authorize">${hidden}<button class="primary" name="allow" value="1">Allow</button><button name="allow" value="0">Cancel</button></form>`,
        ),
        status: 200,
      };
    }
    if (!consentOk(email, a, q.ok))
      return {
        page: page('Can’t connect', '<h1>Can’t connect</h1><p>That took too long. Start connecting again.</p>'),
        status: 400,
      };
    if (q.allow !== '1') return { redirect: back(a, { error: 'access_denied' }) };
    for (const [k, c] of codes) if (c.x < Date.now()) codes.delete(k);
    const code = crypto.randomBytes(32).toString('base64url');
    codes.set(code, {
      e: email,
      c: sha(a.clientId),
      r: a.redirect,
      named: a.named,
      ch: a.challenge,
      x: Date.now() + CODE_TTL,
    });
    return { redirect: back(a, { code }) };
  }

  // ---------- tokens ----------
  const q = {
    clean: db.prepare('DELETE FROM oauth_grants WHERE expires_at < ?'),
    rotate: db.prepare(
      'UPDATE oauth_grants SET prev_hash = refresh_hash, prev_until = ?, refresh_hash = ?, expires_at = ? WHERE id = ?',
    ),
    // The token replaced a moment ago may be used once more (the answer to the last refresh can get lost), then never.
    rotateFromPrev: db.prepare(
      'UPDATE oauth_grants SET prev_hash = NULL, prev_until = NULL, refresh_hash = ?, expires_at = ? WHERE id = ?',
    ),
    add: db.prepare('INSERT INTO oauth_grants (email, client, refresh_hash, expires_at) VALUES (?, ?, ?, ?)'),
    find: db.prepare(
      'SELECT * FROM oauth_grants WHERE (refresh_hash = ? OR (prev_hash = ? AND prev_until > ?)) AND expires_at > ?',
    ),
    drop: db.prepare('DELETE FROM oauth_grants WHERE id = ?'),
  };
  function issue(email, clientId, grantId, fromPrev = false) {
    const refresh = crypto.randomBytes(32).toString('base64url');
    const exp = Date.now() + REFRESH_TTL;
    q.clean.run(Date.now());
    if (grantId && fromPrev) q.rotateFromPrev.run(sha(refresh), exp, grantId);
    else if (grantId) q.rotate.run(Date.now() + GRACE, sha(refresh), exp, grantId);
    else q.add.run(email, sha(clientId), sha(refresh), exp);
    return {
      access_token: token('access', email, ACCESS_TTL),
      token_type: 'Bearer',
      expires_in: ACCESS_TTL / 1000,
      refresh_token: refresh,
      scope: 'graph',
    };
  }
  const bad = (status, error, error_description) => new OAuthError(status, { error, error_description });
  function tokenGrant(f) {
    const client = readClient(f.client_id);
    if (!client) throw bad(401, 'invalid_client', 'Unknown client; register again');
    if (f.grant_type === 'authorization_code') {
      const key = String(f.code || ''),
        c = codes.get(key);
      codes.delete(key);
      if (!c || c.x < Date.now()) throw bad(400, 'invalid_grant', 'The code is wrong, used or too old');
      if (c.c !== sha(f.client_id) || ((c.named || f.redirect_uri !== undefined) && c.r !== String(f.redirect_uri)))
        throw bad(400, 'invalid_grant', 'The code was given to another app');
      if (!f.code_verifier || sha(f.code_verifier) !== c.ch)
        throw bad(400, 'invalid_grant', 'The PKCE verifier does not match');
      if (!mayEnter(c.e)) throw bad(400, 'invalid_grant', 'That account can no longer sign in');
      return issue(c.e, String(f.client_id));
    }
    if (f.grant_type === 'refresh_token') {
      const h = sha(f.refresh_token || '');
      const g = q.find.get(h, h, Date.now(), Date.now());
      if (!g || g.client !== sha(f.client_id)) throw bad(400, 'invalid_grant', 'Sign in again');
      if (!mayEnter(g.email)) {
        q.drop.run(g.id);
        throw bad(400, 'invalid_grant', 'That account can no longer sign in');
      }
      return issue(g.email, String(f.client_id), g.id, g.refresh_hash !== h);
    }
    throw bad(400, 'unsupported_grant_type', 'Use authorization_code or refresh_token');
  }

  const devLogin = (next) =>
    devEmail
      ? { redirect: safeNext(next), cookies: [cookie('gg', token('login', devEmail, LOGIN_TTL), LOGIN_TTL)] }
      : null;
  const challengeHeader = (hadToken) =>
    `Bearer resource_metadata="${BASE}/.well-known/oauth-protected-resource/mcp"${hadToken ? ', error="invalid_token"' : ''}`;

  return {
    register,
    resourceMeta,
    serverMeta,
    authorize,
    tokenGrant,
    googleStart,
    googleBack,
    devLogin,
    accessEmail,
    challengeHeader,
  };
}
