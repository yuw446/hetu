// Checking access tokens from the shared home.test sign-in (auth.home.test, the auth/ folder of this repo).
//
// When AUTH_ISSUER is set, the graph's /mcp tells Claude to sign in there instead of here, and accepts the tokens it
// gives out: short JWTs signed with the sign-in's Ed25519 key, naming this graph's MCP address as their audience.
// The public key comes from AUTH_JWKS_URL (the sign-in on this server, http://127.0.0.1:8794/.well-known/jwks.json).
// Because the issuer is no longer the graph's own address, the graph can answer on graph.home.test and hetu.home.test
// at once: each address gets its own resource metadata, and a token for either works on both.
import crypto from 'node:crypto';
import { patient } from './patient.js';

const SKEW = 30; // seconds
const REFETCH_MS = 60 * 1000; // at most this often for a key it hasn't seen
const KEYS_MAX_AGE = 10 * 60 * 1000; // and every so often anyway, so a removed key stops working

const unb64 = (s) => Buffer.from(String(s), 'base64url');

/** The token may be good, but its key can't be asked for just now. Not a reason to sign in again. */
export class Unsure extends Error {}

export function makeAuthVerifier({ issuer, jwksUrl, hosts, allowed, fetchImpl = fetch, now = Date.now }) {
  const ISSUER = String(issuer || '').replace(/\/$/, '');
  const AT = /^http:\/\/localhost:\d+$/.test(ISSUER) ? 'http://' : 'https://'; // one on somebody's own computer (selfhost/home.sh)
  const HOSTS = [...hosts].map((h) => String(h).trim().toLowerCase()).filter(Boolean);
  const RESOURCES = new Set(HOSTS.map((h) => `${AT}${h}/mcp`));
  const ANSWERS = new Set([...RESOURCES].map((r) => `${r}/answers`)); // the part that only reads and answers (answers.js)
  const ALLOWED = new Set([...allowed].map((e) => String(e).trim().toLowerCase()).filter(Boolean));
  let keys = new Map(); // kid -> KeyObject
  let fetchedAt = 0,
    asking = null; // one request for the keys, however many calls wait for it
  const reach = patient(fetchImpl);

  async function loadKeys(ask) {
    const r = await ask(jwksUrl, { timeout: 5000 });
    if (!r.ok) throw new Error(`the sign-in's keys answered ${r.status}`);
    const next = new Map();
    for (const k of (await r.json())?.keys || []) {
      if (k?.kty !== 'OKP' || k.crv !== 'Ed25519' || !k.kid) continue;
      try {
        next.set(k.kid, crypto.createPublicKey({ key: { kty: k.kty, crv: k.crv, x: k.x }, format: 'jwk' }));
      } catch {}
    }
    keys = next;
    fetchedAt = now();
  }
  async function keyFor(kid) {
    const known = keys.has(kid);
    if ((!known && now() - fetchedAt > REFETCH_MS) || now() - fetchedAt > KEYS_MAX_AGE)
      try {
        await (asking ||= loadKeys(reach).finally(() => {
          asking = null;
        }));
      } catch (e) {
        console.error(String(e.message || e));
        if (!known) throw new Unsure('The sign-in’s keys can’t be read just now.');
      }
    return keys.get(kid) || null;
  }

  /** Whose token from the sign-in this is, and by which connection: { email, conn, few }, or null. few: it's good for the part that only answers, and nothing else.
   *  Throws only Unsure, when the sign-in can't be asked for its key. */
  async function read(token) {
    const parts = String(token || '').split('.');
    if (parts.length !== 3) return null;
    let head, claims;
    try {
      head = JSON.parse(unb64(parts[0]));
      claims = JSON.parse(unb64(parts[1]));
    } catch {
      return null;
    }
    if (head?.alg !== 'EdDSA' || head.typ !== 'at+jwt' || typeof head.kid !== 'string') return null;
    const key = await keyFor(head.kid);
    if (!key) return null;
    let ok = false;
    try {
      ok = crypto.verify(null, Buffer.from(`${parts[0]}.${parts[1]}`), key, unb64(parts[2]));
    } catch {}
    if (!ok) return null;
    const t = Math.floor(now() / 1000);
    const aud = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
    const whole = aud.some((a) => RESOURCES.has(String(a))),
      few = !whole && aud.some((a) => ANSWERS.has(String(a)));
    if (claims.iss !== ISSUER || !(whole || few) || !(Number(claims.exp) > t - SKEW) || Number(claims.iat) > t + SKEW)
      return null;
    const email = String(claims.email || claims.sub || '').toLowerCase();
    // A token from before connections had a name of their own lasts an hour at most.
    return ALLOWED.has(email)
      ? { email, conn: /^c-[0-9a-f]{16}$/.test(claims.conn) ? claims.conn : 'old', ...(few ? { few } : {}) }
      : null; // taken off ALLOWED_EMAILS: out at the next restart
  }

  /** The email a token stands for, or null. */
  const verify = async (token) => {
    const who = await read(token);
    return who && !who.few ? who.email : null;
  };

  /** This address's own MCP URL: the host Claude asked on, if it is one of ours, else the first. */
  const resourceFor = (host) => {
    const h = String(host || '').toLowerCase();
    return `${AT}${HOSTS.includes(h) ? h : HOSTS[0]}/mcp`;
  };
  const resourceMeta = (host, few = false) => ({
    resource: resourceFor(host) + (few ? '/answers' : ''),
    authorization_servers: [ISSUER],
    bearer_methods_supported: ['header'],
    scopes_supported: ['mcp'],
    resource_name: few ? 'Hetu (河图), answers only' : 'Hetu (河图)',
  });
  const challengeHeader = (host, hadToken, few = false) =>
    `Bearer resource_metadata="${resourceFor(host).replace(/\/mcp$/, '')}/.well-known/oauth-protected-resource/mcp${few ? '/answers' : ''}"${hadToken ? ', error="invalid_token"' : ''}`;

  return { read, verify, resourceMeta, challengeHeader, hosts: HOSTS };
}
