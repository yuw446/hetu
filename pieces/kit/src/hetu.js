// Hetu sign-in for home.test apps: one copy of what Invento, the garden, erb and the graph each carried their own
// version of. Hetu (hetu.home.test; the auth/ folder) signs people in once, for every app.
//
// An app learns who someone is in one of three ways:
//  - In the browser, behind nginx: nginx asks Hetu's /verify before passing a page on and sets X-Auth-Email from the
//    answer, plus X-Hetu-Proxy with a secret only that app's nginx site knows (nginx/hetu-site.conf.template).
//    The app reads it with trustedEmail().
//  - In the browser, from the app's own server: it passes the browser's Cookie header to Hetu's /verify
//    (makeSessionChecker), for an app that stays public and only signs people in for some parts (erb).
//  - From Claude: the app's /mcp gets a short EdDSA JWT that Hetu signed for that one MCP address
//    (makeTokenVerifier), and tells Claude where to sign in (resourceMetadata, challengeHeader).
//
// Nothing here keeps state on disk, and nothing needs a package outside Node itself.
import crypto from 'node:crypto';

const SKEW = 30; // seconds of clock difference allowed
const REFETCH_MS = 60 * 1000; // at most this often for a key it hasn't seen
const KEYS_MAX_AGE = 10 * 60 * 1000; // and every so often anyway, so a removed key stops working
const EMAIL = /^[^\s@,;<>"]+@[^\s@,;<>"]+$/;

const unb64 = (s) => Buffer.from(String(s), 'base64url');
const trimSlash = (s) => String(s || '').trim().replace(/\/+$/, '');
const header = (headers, name) => {
  const v = headers?.[name];
  return Array.isArray(v) ? v.join(', ') : v == null ? '' : String(v);
};

/** Two secrets compared without giving away how much of them matched. Empty never matches. */
export function sameSecret(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || !a || !b) return false;
  const h = (v) => crypto.createHash('sha256').update(v).digest();
  return crypto.timingSafeEqual(h(a), h(b));
}

/** One email address, lower-cased, or '' when it isn't exactly one plain address. */
export function cleanEmail(v) {
  const e = String(v ?? '').trim().toLowerCase();
  return EMAIL.test(e) ? e : '';
}

/** A path on this site to come back to, never another site: "/x?y" stays, "//evil", "https://…" and "\\…" become "/". */
export function safeNext(next) {
  const n = String(next ?? '');
  return n.startsWith('/') && !n.startsWith('//') && !n.startsWith('/\\') && !/[\r\n]/.test(n) ? n : '/';
}

// ---------------------------------------------------------------------------------------------------------------
// Claude's tokens

/**
 * Checks access tokens Hetu gives Claude for this app's /mcp.
 * issuer: Hetu's address (https://hetu.home.test). jwksUrl: Hetu's public keys, on this server
 * (http://127.0.0.1:8794/.well-known/jwks.json). resources: this app's MCP address(es), like https://invento.home.test/mcp.
 * allowed: optional emails that may use it here on top of Hetu's own say ('*' or nothing: whoever Hetu signed for).
 */
export function makeTokenVerifier({ issuer, jwksUrl, resources, allowed, fetchImpl = fetch, now = Date.now, log = console }) {
  const ISSUER = trimSlash(issuer);
  const RESOURCES = new Set([resources].flat().map(trimSlash).filter(Boolean));
  if (!ISSUER || !jwksUrl || !RESOURCES.size) throw new Error('makeTokenVerifier needs issuer, jwksUrl and resources');
  const ALLOW = allowed == null ? null : new Set([...[allowed].flat()].map((e) => String(e).trim().toLowerCase()).filter(Boolean));
  const mayUse = (email) => !!email && (!ALLOW || ALLOW.has('*') || ALLOW.has(email));
  let keys = new Map(); // kid -> KeyObject
  let fetchedAt = -Infinity;

  async function loadKeys() {
    fetchedAt = now();
    const r = await fetchImpl(jwksUrl, { signal: AbortSignal.timeout(5000) });
    if (!r.ok) throw new Error(`Hetu's keys answered ${r.status}`);
    const next = new Map();
    for (const k of (await r.json())?.keys || []) {
      if (k?.kty !== 'OKP' || k.crv !== 'Ed25519' || !k.kid || k.d) continue;
      try { next.set(k.kid, crypto.createPublicKey({ key: { kty: k.kty, crv: k.crv, x: k.x }, format: 'jwk' })); } catch {}
    }
    keys = next;
  }
  async function keyFor(kid) {
    if ((!keys.has(kid) && now() - fetchedAt > REFETCH_MS) || now() - fetchedAt > KEYS_MAX_AGE) {
      await loadKeys().catch((e) => log?.warn?.(`hetu sign-in: ${String(e?.message || e)}`));
    }
    return keys.get(kid) || null;
  }

  /** The email a token from Hetu stands for, lower-cased, or null. Never throws. */
  async function verify(token) {
    const parts = String(token || '').split('.');
    if (parts.length !== 3) return null;
    let head, claims;
    try { head = JSON.parse(unb64(parts[0])); claims = JSON.parse(unb64(parts[1])); } catch { return null; }
    const typ = String(head?.typ || '').toLowerCase();
    if (head?.alg !== 'EdDSA' || (typ !== 'at+jwt' && typ !== 'application/at+jwt') || typeof head.kid !== 'string') return null;
    if (!claims || typeof claims !== 'object') return null;
    const key = await keyFor(head.kid);
    if (!key) return null;
    let ok = false;
    try { ok = crypto.verify(null, Buffer.from(`${parts[0]}.${parts[1]}`), key, unb64(parts[2])); } catch {}
    if (!ok) return null;
    const t = Math.floor(now() / 1000);
    const aud = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
    if (claims.iss !== ISSUER || !aud.some((a) => RESOURCES.has(trimSlash(a)))) return null;
    if (!(Number(claims.exp) > t - SKEW) || !(Number(claims.iat) <= t + SKEW)) return null;
    if (claims.nbf != null && !(Number(claims.nbf) <= t + SKEW)) return null;
    const email = cleanEmail(claims.email);
    return mayUse(email) ? email : null;
  }

  return { verify, issuer: ISSUER, resources: [...RESOURCES] };
}

/** What this app's /.well-known/oauth-protected-resource(/mcp) answers: sign in at Hetu for this MCP address. */
export function resourceMetadata({ resource, issuer, name }) {
  return { resource: trimSlash(resource), authorization_servers: [trimSlash(issuer)], bearer_methods_supported: ['header'],
    scopes_supported: ['mcp'], ...(name ? { resource_name: String(name) } : {}) };
}

/** The WWW-Authenticate header for a 401 on /mcp, pointing Claude at the metadata above. */
export function challengeHeader({ resource, hadToken = false }) {
  const site = trimSlash(resource).replace(/\/mcp$/, '');
  return `Bearer resource_metadata="${site}/.well-known/oauth-protected-resource/mcp"${hadToken ? ', error="invalid_token"' : ''}`;
}

// ---------------------------------------------------------------------------------------------------------------
// The browser, behind nginx's check

/**
 * Who Hetu says this is, from the headers nginx set (nginx/hetu-site.conf.template). Trusted only when the request
 * came through nginx (X-Forwarded-For is there) and carries the app's proxy secret in X-Hetu-Proxy, which only that
 * app's nginx site sends. '' otherwise. headers: Node's req.headers (lower-case names).
 */
export function trustedEmail(headers, { secret }) {
  if (String(secret || '').length < 32 || !header(headers, 'x-forwarded-for')) return '';
  if (!sameSecret(header(headers, 'x-hetu-proxy'), String(secret))) return '';
  return cleanEmail(header(headers, 'x-auth-email'));
}

/**
 * nginx let this through as signed in, but the app can't take Hetu's answer: the secret differs between the app's
 * .env and its nginx site, or the email is missing or odd. Sending them back to Hetu would loop forever, so the app
 * should say so instead. Returns why, or ''.
 */
export function misrouted(headers, { secret }) {
  if (!header(headers, 'x-forwarded-for')) return '';
  const proxy = header(headers, 'x-hetu-proxy'), email = header(headers, 'x-auth-email');
  if (!proxy && !email) return '';
  if (trustedEmail(headers, { secret })) return '';
  return !sameSecret(proxy, String(secret || '')) ? "X-Hetu-Proxy doesn't match the app's HETU_PROXY_SECRET" : 'X-Auth-Email is missing or not one address';
}

/** Hetu's sign-in, coming back to `next` on this app. hetuUrl: https://hetu.home.test. site: this app's address. */
export function loginUrl({ hetuUrl, site, next = '/' }) {
  return `${trimSlash(hetuUrl)}/login?rd=${encodeURIComponent(trimSlash(site) + safeNext(next))}`;
}

/** Signing out, and disconnecting Claude, happen on Hetu's own page: it signs you out of every app at once. */
export const accountUrl = ({ hetuUrl }) => `${trimSlash(hetuUrl)}/`;

// ---------------------------------------------------------------------------------------------------------------
// The browser, from the app's own server

/**
 * For an app whose pages stay public (erb): ask Hetu who the browser's cookie belongs to.
 * verifyUrl: http://127.0.0.1:8794/verify?app=<name>. Resolves to the email, or '' when signed out, not let into this
 * app, or Hetu can't answer. Never throws.
 */
export function makeSessionChecker({ verifyUrl, fetchImpl = fetch, timeoutMs = 5000 }) {
  return async function signedIn(cookieHeader) {
    if (!verifyUrl || !cookieHeader) return '';
    try {
      const r = await fetchImpl(verifyUrl, { headers: { cookie: String(cookieHeader) }, redirect: 'manual', signal: AbortSignal.timeout(timeoutMs) });
      return r.status === 200 ? cleanEmail(r.headers.get('x-auth-email')) : '';
    } catch { return ''; }
  };
}
