// Hetu's sign-in (hetu.home.test, Fran's connection service): one Google sign-in for every home.test app, and the page
// where people land, see the apps they've been given and open them. A small service of its own behind Hetu's address.
//
// Three jobs, one small service:
//   1. Sign in with Google once. A random session id goes in a cookie for the whole home.test domain; the session
//      itself lives here, so ending it here ends it everywhere.
//   2. Answer nginx's "is this request signed in?" check (GET /verify?app=…) in front of each app. nginx passes the
//      email on to the app in a header.
//   3. Be the one OAuth server for every app's Claude connector. Each app's /mcp points Claude here; Claude registers
//      itself (only claude.ai's and claude.com's return addresses, or Claude Code on this computer), Fran signs in and
//      presses Allow, and Claude gets a short access token signed with this service's key and naming the one app it
//      is for. Apps check it with the public key from /.well-known/jwks.json.
//
// Moved out of the intranet graph's src/oauth.js (same rules: PKCE S256, rotating refresh tokens with one grace use).
import crypto from 'node:crypto';
import fs from 'node:fs';
import { makeSharing } from './sharing.js';
import { NO_TRAIL } from '../system/trail.js';
import { makeMail } from './mail.js';
import { makePass } from './pass.js';
import { makeCheck } from './check.js';
import { makeAsked } from './asked.js';
import { WRONG } from './codes.js';
import { makeByCode } from './by-code.js';
import { makeRooms } from './rooms.js';
import { clientIp } from './client-ip.js';
import { checkFor, isSpace, makeProfiles } from './profiles.js';
import { makeKeep, pageOfKept } from './keep.js';
import { OPEN_WORK, WHOSE, WORK_SAYS, makeCallerOf, signsInAt, withSpaces } from './own-door.js';
import { ICON_LINKS } from '../system/icon.js';

/** The desk's tick box, for the one on the page of who may use what. */
export const TICK_CSS = /\/\* A tick box,[\s\S]*?\*\/([\s\S]*?)\/\* Where you're typing/
  .exec(fs.readFileSync(new URL('../../desk/guide/card.css', import.meta.url), 'utf8'))[1]
  .replace(/\/\*[\s\S]*?\*\//g, '')
  .trim();

const ACCESS_TTL = 60 * 60 * 1000;
const REFRESH_TTL = 180 * 24 * 60 * 60 * 1000;
const SESSION_TTL = 30 * 24 * 60 * 60 * 1000;
const CODE_TTL = 5 * 60 * 1000;
const CONSENT_TTL = 10 * 60 * 1000;
const STATE_TTL = 10 * 60 * 1000;
const GRACE = 60 * 1000;
/** After Hetu's MCP address: the part of it that only reads boards and answers messages (../../src/answers.js). */
export const ANSWERS = '/answers';
const onlyAnswers = (resource) => String(resource || '').endsWith(`/mcp${ANSWERS}`);
const CLAUDE_CALLBACKS = new Set([
  'https://claude.ai/api/mcp/auth_callback',
  'https://claude.com/api/mcp/auth_callback',
]);
const LOOPBACK = new Set(['localhost', '127.0.0.1', '[::1]']);
/** What the right to connect an AI to one's own boards (own.js) is kept as. No APP_ setting can make this name, so it's never an app's. */
export const OWN = 'own-boards',
  MOST_OWN = 5; // MOST_OWN: such connections one person can have
export const SESSION_COOKIE = 'fran_session';
const STATE_COOKIE = 'fran_auth_state';

const b64 = (s) => Buffer.from(s).toString('base64url');
const unb64 = (s) => Buffer.from(String(s), 'base64url').toString();
const sha = (s) => crypto.createHash('sha256').update(String(s)).digest('base64url');
export const esc = (s) =>
  String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

export class OAuthError extends Error {
  constructor(status, body) {
    super(body.error_description || body.error);
    this.status = status;
    this.body = body;
  }
}

/**
 * Who may use what, from the environment:
 *   SIGNIN_EMAILS=a@x.com,b@y.com   who may sign in at all ("*" = any verified Google account)
 *   APP_<NAME>_EMAILS=…             who may use that app ("*" = anyone who may sign in). Left out or empty: nobody.
 * Opening sign-in to everyone (SIGNIN_EMAILS=*) therefore opens only the apps that say APP_<NAME>_EMAILS=*.
 *   APP_<NAME>_HOSTS=invento.home.test      the app's web addresses (where sign-in may send you back to)
 *   APP_<NAME>_STAGING_HOSTS=garden-staging.home.test   its staging copy's addresses. Only owners see them, on the desk,
 *                                     with developer mode on. Who may use the staging copy is the same list as the app's.
 *   APP_<NAME>_RESOURCES=https://graph.home.test/mcp,https://hetu.home.test/mcp   its MCP addresses, if it has a connector
 *   APP_<NAME>_SHARE=off|owner|tree  whether Fran (OWNER_EMAILS) can invite people to the app, and whether they can
 *                                     invite others in turn (tree). Default off; Hetu is always off.
 *   APP_<NAME>_SHARE_DEPTH=2          how many levels below Fran invitations may go (tree only)
 *   OWN_BOARDS=1                     whoever may sign in, and doesn't have Hetu itself, can connect an AI to their own boards (own.js).
 *                                     Off unless it's 1. Off again: those connections stop at once.
 *   APP_<NAME>_MCP                   with OWN_BOARDS: that app's MCP on this server (http://127.0.0.1:<port>/mcp) or at an https address. Those
 *                                     connections can then use the app too, as their own person (own-apps.js). It needs its RESOURCES. Never Hetu's.
 *   OWNER_EMAILS, INVITE_BURST, INVITES_PER_DAY, NEW_PLACES_PER_HOUR: see sharing.js. INVITES_BY_CODE: how many people may be here by code (codes.js)
 * An app nobody listed gets nothing: /verify and the connector both refuse it.
 */
export function readPolicy(env) {
  const list = (v) =>
    String(v || '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
  const who = (v, dflt) => {
    const l = list(v).map((e) => e.toLowerCase());
    if (!l.length) return dflt;
    return l.includes('*') ? '*' : new Set(l);
  };
  const apps = new Map();
  for (const [k, v] of Object.entries(env)) {
    const m = /^APP_([A-Z0-9_]+?)_(EMAILS|STAGING_HOSTS|HOSTS|RESOURCES|MCP|SHARE|SHARE_DEPTH)$/.exec(k);
    if (!m) continue;
    const name = m[1].toLowerCase();
    if (!apps.has(name))
      apps.set(name, {
        name,
        emails: new Set(),
        hosts: [],
        stagingHosts: [],
        resources: [],
        mcp: '',
        share: 'off',
        shareDepth: 2,
      });
    const a = apps.get(name);
    if (m[2] === 'EMAILS') a.emails = who(v, new Set()); // left empty: nobody, not everybody
    if (m[2] === 'HOSTS') a.hosts = list(v).map((h) => h.toLowerCase());
    if (m[2] === 'STAGING_HOSTS') a.stagingHosts = list(v).map((h) => h.toLowerCase());
    if (m[2] === 'RESOURCES') a.resources = list(v).map((r) => r.replace(/\/$/, ''));
    if (m[2] === 'MCP') a.mcp = name === 'hetu' ? '' : mcpAt(v);
    if (m[2] === 'SHARE')
      a.share = ['owner', 'tree'].includes(String(v).trim().toLowerCase()) ? String(v).trim().toLowerCase() : 'off';
    if (m[2] === 'SHARE_DEPTH') a.shareDepth = Math.max(1, Math.min(5, Number.parseInt(v, 10) || 2));
  }
  const num = (v, d) => {
    const n = Number.parseInt(v, 10);
    return Number.isFinite(n) && n > 0 ? n : d;
  };
  return {
    signin: who(env.SIGNIN_EMAILS, new Set()),
    ownBoards: String(env.OWN_BOARDS ?? '').trim() === '1',
    workProfile: String(env.WORK_PROFILE ?? '').trim() === '1',
    apps,
    owners: new Set(list(env.OWNER_EMAILS).map((e) => e.toLowerCase())),
    limits: {
      inviteBurst: num(env.INVITE_BURST, 5),
      invitesPerDay: num(env.INVITES_PER_DAY, 20),
      newPlacesPerHour: num(env.NEW_PLACES_PER_HOUR, 4),
      byCode: num(env.INVITES_BY_CODE, 50),
    },
  };
}

/** Where an app's MCP is, or '' when that isn't an address a person's token may go to: this server itself, or https. */
function mcpAt(v) {
  let u;
  try {
    u = new URL(String(v || '').trim());
  } catch {
    return '';
  }
  const ok =
    !u.username &&
    !u.password &&
    !u.hash &&
    (u.protocol === 'https:' || (u.protocol === 'http:' && LOOPBACK.has(u.hostname)));
  return ok ? u.href : '';
}

/** A signing key: an Ed25519 private key in PEM. The key id is drawn from the public key, so it changes with it. */
export function keyFromPem(pem) {
  const priv = crypto.createPrivateKey(pem);
  const pub = crypto.createPublicKey(priv);
  const jwk = pub.export({ format: 'jwk' });
  const kid = sha(jwk.x).slice(0, 16);
  return { priv, kid, jwk: { ...jwk, kid, alg: 'EdDSA', use: 'sig' } };
}
export const newKeyPem = () =>
  crypto.generateKeyPairSync('ed25519').privateKey.export({ format: 'pem', type: 'pkcs8' });

export function makeAuth({
  db,
  secret,
  key,
  baseUrl,
  google,
  policy,
  cookieDomain = '',
  sessionCookieName = SESSION_COOKIE,
  devEmail = '',
  now = Date.now,
  alert = () => {},
  trail = NO_TRAIL,
  onBlocked = () => {}, // and onOut: a program's pass ended
  onOut = () => {},
  onAsked = () => {},
  aiName = () => 'An AI',
  aiPaused = () => false,
  mail: mailWith = null,
}) {
  const BASE = String(baseUrl || '').replace(/\/$/, '');
  const BASE_HOST = (() => {
    try {
      return new URL(BASE).host.toLowerCase();
    } catch {
      return '';
    }
  })();
  const BASE_ORIGIN = (() => {
    try {
      return new URL(BASE).origin.toLowerCase();
    } catch {
      return '';
    }
  })();
  const sign = (v) => crypto.createHmac('sha256', secret).update(v).digest('base64url');
  const sameSig = (a, b) => {
    const x = Buffer.from(String(a)),
      y = Buffer.from(String(b));
    return x.length === y.length && crypto.timingSafeEqual(x, y);
  };
  const inSet = (set, email) => set === '*' || set.has(String(email).toLowerCase());
  const sharing = makeSharing({
    db,
    policy,
    now,
    alert: (a) => {
      alert(a);
      withMail('alert', (m) => m.alert(a));
    },
  });
  const maySignIn = (email) =>
    !sharing.blocked(email) &&
    (inSet(policy.signin, email) ||
      sharing.isOwner(email) ||
      sharing.invitedAnywhere(email) ||
      (!!devEmail && email === devEmail));
  const appNamed = (name) => policy.apps.get(String(name || '').toLowerCase()) || null;
  const listedFor = (app, email) => !!app && inSet(app.emails, email);
  const mayUse = (app, email) => !!app && maySignIn(email) && (listedFor(app, email) || !!sharing.member(email, app));
  /** Not an app, but connected to like one: a person's own boards, or an owner's Work, at an address of this service (own.js). The owner's AI has Hetu itself. */
  const own = policy.ownBoards || policy.workProfile ? { name: OWN, resources: [`${BASE}/boards/mcp`] } : null;
  const mayOwn = (email) =>
    policy.ownBoards && !!email && maySignIn(email) && !sharing.isOwner(email) && !mayUse(appNamed('hetu'), email);
  /** The apps whose tools such a connection can have, for this person now. Which of them it does have is what they allowed when they made it. */
  const ownApps = (email) =>
    mayOwn(email) ? [...policy.apps.values()].filter((a) => a.mcp && a.resources.length && mayUse(a, email)) : [];
  /** What an AI is connected to, by the name its connection is kept under, and whether this person may connect one to it. */
  const linkNamed = (name) => (name === OWN ? own : appNamed(name));
  const mayWork = (space) => !!own && isSpace(space) && profiles.makes(space);
  const mayLink = (to, email, space = '') =>
    space
      ? to === own && mayWork(space) && profiles.together(email).includes(space)
      : own && to === own
        ? mayOwn(email)
        : mayUse(to, email);
  const appForResource = (r) => {
    const u = String(r || '').replace(/\/$/, '');
    if (own?.resources.includes(u)) return own;
    for (const a of policy.apps.values())
      if (
        a.resources.includes(u) ||
        (a.name === 'hetu' && onlyAnswers(u) && a.resources.includes(u.slice(0, -ANSWERS.length)))
      )
        return a;
    return null;
  };
  /** Where a Claude that Hetu calls connects (caller.js). The graph is on a host of its own, and this service's host sends that path here. */
  const answersAt = () => {
    const all = appNamed('hetu')?.resources || [],
      r =
        all.find((x) => {
          try {
            return new URL(x).host !== BASE_HOST;
          } catch {
            return false;
          }
        }) || all[0];
    return r ? r + ANSWERS : '';
  };
  const returnHosts = new Set(
    [BASE_HOST, ...[...policy.apps.values()].flatMap((a) => [...a.hosts, ...a.stagingHosts])].filter(Boolean),
  );

  db.exec(`CREATE TABLE IF NOT EXISTS sessions (
      id_hash TEXT PRIMARY KEY, email TEXT NOT NULL, expires_at INTEGER NOT NULL, created_at TEXT NOT NULL DEFAULT (datetime('now')));
    CREATE INDEX IF NOT EXISTS sessions_email ON sessions(email);
    CREATE TABLE IF NOT EXISTS oauth_grants (
      id INTEGER PRIMARY KEY, email TEXT NOT NULL, client TEXT NOT NULL, app TEXT NOT NULL, resource TEXT NOT NULL,
      refresh_hash TEXT NOT NULL UNIQUE, prev_hash TEXT, prev_until INTEGER, expires_at INTEGER NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')));`);
  // Names one connection in the trail (trail.js). The client's id only names the program: two connections of one program share it.
  if (!db.prepare("SELECT 1 FROM pragma_table_info('oauth_grants') WHERE name = 'conn'").get())
    db.exec("ALTER TABLE oauth_grants ADD COLUMN conn TEXT NOT NULL DEFAULT ''");
  db.exec("UPDATE oauth_grants SET conn = 'c-' || lower(hex(randomblob(8))) WHERE conn = ''");
  // What its program calls itself. A connection from before this was kept gets it the next time it refreshes, within the hour.
  if (!db.prepare("SELECT 1 FROM pragma_table_info('oauth_grants') WHERE name = 'program'").get())
    db.exec("ALTER TABLE oauth_grants ADD COLUMN program TEXT NOT NULL DEFAULT ''");
  // The apps a person allowed on a connection to their own boards, as their names between commas. The page they pressed Allow on named them.
  if (!db.prepare("SELECT 1 FROM pragma_table_info('oauth_grants') WHERE name = 'apps'").get())
    db.exec("ALTER TABLE oauth_grants ADD COLUMN apps TEXT NOT NULL DEFAULT ''");
  withSpaces(db);
  const q = {
    addSession: db.prepare('INSERT INTO sessions (id_hash, email, expires_at) VALUES (?, ?, ?)'),
    getSession: db.prepare('SELECT email, expires_at FROM sessions WHERE id_hash = ? AND expires_at > ?'),
    dropSession: db.prepare('DELETE FROM sessions WHERE id_hash = ?'),
    dropEmailSessions: db.prepare('DELETE FROM sessions WHERE email = ?'),
    cleanSessions: db.prepare('DELETE FROM sessions WHERE expires_at < ?'),
    clean: db.prepare('DELETE FROM oauth_grants WHERE expires_at < ?'),
    rotate: db.prepare(
      'UPDATE oauth_grants SET prev_hash = refresh_hash, prev_until = ?, refresh_hash = ?, expires_at = ?, resource = ? WHERE id = ?',
    ),
    rotateFromPrev: db.prepare(
      'UPDATE oauth_grants SET prev_hash = NULL, prev_until = NULL, refresh_hash = ?, expires_at = ?, resource = ? WHERE id = ?',
    ),
    add: db.prepare(
      'INSERT INTO oauth_grants (email, client, app, resource, refresh_hash, expires_at, conn, program, apps, space) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    ),
    setProgram: db.prepare("UPDATE oauth_grants SET program = ? WHERE id = ? AND program = ''"),
    program: db.prepare(`SELECT program FROM oauth_grants WHERE ${WHOSE} = ? AND conn = ?`),
    programNow: db.prepare(`SELECT program FROM oauth_grants WHERE ${WHOSE} = ? AND conn = ? AND expires_at > ?`),
    connections: db.prepare(
      `SELECT id, conn, program AS name, apps, space, created_at FROM oauth_grants WHERE ${WHOSE} = ? AND app = ? AND expires_at > ? ORDER BY id`,
    ),
    setApps: db.prepare('UPDATE oauth_grants SET apps = ? WHERE id = ?'),
    find: db.prepare(
      'SELECT * FROM oauth_grants WHERE (refresh_hash = ? OR (prev_hash = ? AND prev_until > ?)) AND expires_at > ?',
    ),
    drop: db.prepare('DELETE FROM oauth_grants WHERE id = ?'),
    dropEmailGrants: db.prepare('DELETE FROM oauth_grants WHERE email = ?'),
    tooMany: db.prepare(
      `SELECT id, conn FROM oauth_grants WHERE ${WHOSE} = ? AND app = ? ORDER BY id DESC LIMIT -1 OFFSET ?`,
    ),
    dropEmailAppGrants: db.prepare('DELETE FROM oauth_grants WHERE email = ? AND app = ?'),
    findPrev: db.prepare('SELECT * FROM oauth_grants WHERE prev_hash = ?'),
    emailApps: db.prepare(
      'SELECT app, COUNT(*) AS n FROM oauth_grants WHERE email = ? AND expires_at > ? GROUP BY app ORDER BY app',
    ),
  };

  // ---------- cookies ----------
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
  const cookie = (name, value, maxAgeMs, domain = '') =>
    `${name}=${encodeURIComponent(value)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${Math.floor(maxAgeMs / 1000)}${domain ? `; Domain=${domain}` : ''}${secure}`;
  const sessionCookie = (value, ms) => cookie(sessionCookieName, value, ms, cookieDomain);
  // Turning COOKIE_DOMAIN on leaves sessions from before in a cookie for this address only, with the same name, so a
  // browser can send two. Both are read, and signing in or out clears the old one too.
  const sessionCookies = (value, ms) =>
    cookieDomain ? [sessionCookie(value, ms), cookie(sessionCookieName, '', 0)] : [sessionCookie(value, ms)];
  /** Every session id this request carries (a browser sends both the shared and an older host-only cookie). */
  const sessionIds = (req) => {
    const out = [];
    for (const part of (req.headers.cookie || '').split(';')) {
      const i = part.indexOf('=');
      if (i <= 0 || part.slice(0, i).trim() !== sessionCookieName) continue;
      try {
        const v = decodeURIComponent(part.slice(i + 1).trim());
        if (v && v.length <= 100) out.push(v);
      } catch {}
    }
    return out;
  };

  // ---------- sessions ----------
  /** The session this request carries, also in a browser that's kept in Work: { email, id }, or null. Only for what Work needs (keep.js). */
  function anySession(req) {
    for (const id of sessionIds(req).map(sha)) {
      const row = q.getSession.get(id, now());
      if (row) return maySignIn(row.email) ? { email: row.email, id } : null; // taken off SIGNIN_EMAILS: out at the next restart
    }
    return null;
  }
  const keep = makeKeep({ db, ids: (req) => sessionIds(req).map(sha), secure: !!secure, now });
  /** The session whose person may see what's theirs, or null, and that person's email. */
  const sessionOf = (req) => ((s) => (s && !keep.holds(s) ? s : null))(anySession(req));
  const sessionEmail = (req) => sessionOf(req)?.email ?? null;
  const check = makeCheck({
    db,
    base: BASE || 'http://localhost',
    session: anySession,
    trail,
    now,
    changed: (email, how, name) => {
      sharing.log(
        `passkey${how === 'cleared' ? 's' : ''} ${how}`,
        email,
        null,
        how === 'cleared' ? `${name}, on the server` : name,
      );
      if (sharing.isOwner(email)) {
        const a = {
          kind: `passkey-${how}`,
          email,
          app: null,
          reason: how === 'cleared' ? 'every passkey was removed, on the server' : `a passkey was ${how} (${name})`,
          people: [],
        };
        alert(a);
        withMail('alert', (m) => m.alert(a));
      }
    },
  });
  const profiles = makeProfiles({
    db,
    on: policy.workProfile,
    may: (email) => sharing.isOwner(email),
    session: anySession,
    keep,
    now,
  });
  // Programs that show the desk outside a browser (rooms.js). Their pass is no session, so nothing here knows it.
  const rooms = makeRooms({
    db,
    base: BASE,
    trail,
    now,
    may: (email) => sharing.isOwner(email) && maySignIn(email),
    over: onOut,
    told: (email, { system, ip }) => {
      const a = {
        kind: 'app-added',
        email,
        app: null,
        reason: `Hetu Room was let in${system ? ` on ${system}` : ''}, from ${ip}`,
        people: [],
      };
      sharing.log('app let in', email, null, `Hetu Room, from ${ip}`);
      alert(a);
      withMail('alert', (m) => m.alert(a));
    },
  });
  /** step, of: when this sign-in was started for a check (check.js), req being the request of the browser that did. */
  function startSession(email, ip, { step, of, req } = {}) {
    q.cleanSessions.run(now());
    const id = crypto.randomBytes(32).toString('base64url');
    q.addSession.run(sha(id), email, now() + SESSION_TTL);
    trail.tell({ do: 'signed-in', who: email, place: { ip } }, 'door');
    applyCutOff(sharing.sessionStarted(email, ip));
    const s = { email, id: sha(id) };
    keep.began(req, s);
    return [...sessionCookies(id, SESSION_TTL), ...(step ? check.byGoogle(profiles.carried(req, s), step, of) : [])];
  }
  const named = (apps) =>
    String(apps || '')
      .split(',')
      .filter(Boolean);
  /** End what a cut-off took away: the blocked person's every session and Claude connection; the others' connections to the apps they lost. */
  function applyCutOff(people) {
    for (const p of people) {
      // Done to them, so whom: it doesn't count for their share of the log, which they could have filled.
      trail.tell({ do: 'cut-off', whom: p.email, apps: p.apps, everywhere: !!sharing.blocked(p.email) }, 'grant');
      if (sharing.blocked(p.email)) {
        q.dropEmailSessions.run(p.email);
        q.dropEmailGrants.run(p.email);
        rooms.endAll(p.email, 'cut-off');
        onBlocked(p.email);
        continue;
      }
      for (const a of p.apps) if (!listedFor(appNamed(a), p.email)) q.dropEmailAppGrants.run(p.email, a);
      if (!maySignIn(p.email)) q.dropEmailAppGrants.run(p.email, OWN);
      // An app they lost is off their own connections for good: let back in, they allow it again.
      else
        for (const c of q.connections.all(p.email, OWN, now())) {
          const left = named(c.apps).filter((a) => !p.apps.includes(a) || listedFor(appNamed(a), p.email));
          if (left.join() !== c.apps) q.setApps.run(left.join(), c.id);
        }
    }
    for (const p of people) asked.forget(p.email, sharing.blocked(p.email) ? null : p.apps);
    for (const p of people) byCode.codes.forget(p.email);
    for (const p of people) withMail('cut-off', (m) => m.cancelFor(p.email, sharing.blocked(p.email) ? null : p.apps));
  }
  /** Sign out: this session, or with everywhere, every session and every Claude connection of that person. */
  function signOut(req, everywhere = false) {
    const email = anySession(req)?.email ?? null;
    for (const id of sessionIds(req)) {
      q.dropSession.run(sha(id));
      check.end(sha(id));
    }
    if (everywhere && email) {
      q.dropEmailSessions.run(email);
      q.dropEmailGrants.run(email);
      rooms.endAll(email);
    }
    if (email) trail.tell({ do: 'signed-out', who: email, everywhere }, 'door');
    return { email, cookies: sessionCookies('', 0) };
  }

  /** Disconnect Claude from one app for the signed-in person: their refresh tokens for it stop; access tokens run out within the hour. */
  function disconnect(req, appName) {
    const email = sessionEmail(req);
    if (!email) return { status: 401 };
    const app = linkNamed(appName);
    if (!app) return { status: 404, email };
    const removed = Number(q.dropEmailAppGrants.run(email, app.name).changes);
    trail.tell({ do: 'disconnected', who: email, app: app.name, connections: removed }, 'grant');
    return { status: 200, email, app: app.name, removed };
  }

  /** nginx's auth_request: 200 with the email for a signed-in person who may use the app, 401 to send them to sign in, 403 if they may not. */
  function verify(req, appName) {
    const app = appNamed(appName);
    if (!app) return { status: 403 };
    const email = sessionEmail(req);
    if (!email) return { status: anySession(req) ? 403 : 401 }; // kept in Work: signing in again wouldn't help
    return mayUse(app, email) ? { status: 200, email } : { status: 403, email };
  }

  // ---------- where sign-in may send you back to ----------
  /** A path on this service, or an https address on one of the apps' listed hosts. Anything else goes home. */
  function safeReturn(rd) {
    // Parsed like a browser would (it drops tabs and newlines, so '/\t/evil' can't turn into '//evil'), and always
    // answered as a full https address, so a path like '//evil' can never come back as a protocol-relative one.
    let u;
    try {
      u = new URL(String(rd || '/'), BASE + '/');
    } catch {
      return '/';
    }
    if (u.username || u.password) return '/';
    if (u.protocol !== 'https:' && !(u.protocol === 'http:' && !secure)) return '/';
    return returnHosts.has(u.host.toLowerCase()) ? u.toString() : '/';
  }

  // ---------- Google sign-in ----------
  /** step, of: what a check is needed for, if that's why they sign in (check.js). code: the id of the invite code they came with (codes.js).
   *  It's signed into the cookie of this one sign-in. */
  function login(rd, req, step = '', of = '', code = '') {
    const next = safeReturn(rd),
      why = code ? `code ${code}` : check.known(step, of) ? `${step} ${of}` : '';
    if (!google.clientId) {
      if (devEmail)
        return { redirect: next, cookies: startSession(devEmail, clientIp(req), forCheck(why, req)), email: devEmail };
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
    const exp = now() + STATE_TTL;
    return {
      redirect: u.toString(),
      cookies: [
        cookie(
          STATE_COOKIE,
          `${state}.${exp}.${b64(next)}.${b64(why)}.${sign(`state:${state}:${exp}:${b64(next)}:${b64(why)}`)}`,
          STATE_TTL,
        ),
      ],
    };
  }
  const forCheck = (why, req, [step, of = ''] = why.split(' ')) => (step === 'code' ? { req } : { step, of, req });
  async function googleBack(req, url, fetchImpl = fetch) {
    const clear = cookie(STATE_COOKIE, '', 0);
    const [state, exp, nextB64, whyB64, sig] = String(cookies(req)[STATE_COOKIE] || '').split('.');
    const next = nextB64 ? unb64(nextB64) : '/';
    const refuse = (why, said, account) => {
      trail.refused(why, { ip: clientIp(req), account });
      return fail(said);
    };
    const fail = (why) => ({
      page: page('Can’t sign in', `<h1>Can’t sign in</h1><p>${esc(why)}</p>`),
      status: 400,
      cookies: [clear],
    });
    if (url.searchParams.get('error')) return fail('Sign-in was cancelled.');
    if (
      !state ||
      !sameSig(sig, sign(`state:${state}:${exp}:${nextB64}:${whyB64}`)) ||
      Number(exp) < now() ||
      state !== url.searchParams.get('state') ||
      !url.searchParams.get('code')
    )
      return fail('That sign-in expired. Start again.');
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
    if (!r?.ok || !tok.id_token) return refuse('google', 'Google did not confirm the sign-in.');
    // The ID token comes straight from Google's token endpoint over https (OpenID Connect Core 3.1.3.7).
    let claims = {};
    try {
      claims = JSON.parse(unb64(String(tok.id_token).split('.')[1]));
    } catch {}
    const email = String(claims.email || '').toLowerCase();
    if (
      !['https://accounts.google.com', 'accounts.google.com'].includes(claims.iss) ||
      claims.aud !== google.clientId ||
      Number(claims.exp) * 1000 < now() ||
      claims.email_verified !== true ||
      !email
    )
      return refuse('google', 'Google did not confirm the sign-in.');
    const [why, code] = unb64(whyB64).split(' '),
      came = why === 'code' ? byCode.arrive(code, email) : {};
    if (came.page) return { ...came, cookies: [clear] };
    if (!maySignIn(email))
      return refuse('account', why === 'code' ? WRONG : 'This Google account isn’t allowed here.', email);
    return {
      redirect: safeReturn(came.next || next),
      cookies: [clear, ...startSession(email, clientIp(req), forCheck(unb64(whyB64), req))],
      email,
    };
  }

  // ---------- access tokens (JWT, EdDSA) ----------
  const jwt = (claims) => {
    const head = b64(JSON.stringify({ alg: 'EdDSA', typ: 'at+jwt', kid: key.kid }));
    const body = b64(JSON.stringify(claims));
    return `${head}.${body}.${crypto.sign(null, Buffer.from(`${head}.${body}`), key.priv).toString('base64url')}`;
  };
  const jwks = () => ({ keys: [key.jwk] });
  const callerOf = makeCallerOf({
    iss: BASE,
    key,
    at: own?.resources[0] || '',
    may: (email, space) => mayLink(own, email, space),
    its: (whose, conn) => q.connections.all(whose, OWN, now()).find((c) => c.conn === conn),
    appsOf: (email) => ownApps(email).map((a) => ({ name: a.name, label: appLabel(a.name) })),
    now,
  });
  const pass = makePass({ jwt, iss: BASE, now });
  /** For one request to one app by a person's own connection (own-apps.js): { url, token }. The token names that person and that app, and ends
   *  within a minute. Null unless, right now, they may use the app, the connection is there, and they allowed the app on it. */
  function passFor({ email, conn }, name) {
    const app = ownApps(email).find((a) => a.name === name),
      its = app && q.connections.all(email, OWN, now()).find((c) => c.conn === conn);
    if (!its || !named(its.apps).includes(name)) return null;
    return { url: app.mcp, token: pass(email, app.resources[0], OWN, { conn }) };
  }
  /** For one request to one app by the person themselves, who is signed in here and pressed something that needs it (cards/from-invento.js): { url, token }, or null
   *  when they may not use the app now. It's the same for the owner as for anyone. Only the server uses it, and never for an AI. */
  function passAs(email, name) {
    const app = appNamed(name);
    if (!email || !app?.resources.length || !mayUse(app, email)) return null;
    return {
      url: app.mcp || app.resources[0],
      token: pass(String(email).toLowerCase(), app.resources[0], 'hetu-desk'),
    };
  }
  const { ownMeta, ownChallenge } = signsInAt(BASE, own?.resources[0]);

  // ---------- Claude as an OAuth client (dynamic registration; nothing stored, the id carries its own return addresses) ----------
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
      client_id_issued_at: Math.floor(now() / 1000),
      client_name: name || undefined,
      redirect_uris: uris,
      token_endpoint_auth_method: 'none',
      grant_types: ['authorization_code', 'refresh_token'],
      response_types: ['code'],
    };
  }

  const serverMeta = () => ({
    issuer: BASE,
    authorization_endpoint: BASE + '/oauth/authorize',
    token_endpoint: BASE + '/oauth/token',
    registration_endpoint: BASE + '/oauth/register',
    jwks_uri: BASE + '/.well-known/jwks.json',
    response_types_supported: ['code'],
    response_modes_supported: ['query'],
    grant_types_supported: ['authorization_code', 'refresh_token'],
    code_challenge_methods_supported: ['S256'],
    token_endpoint_auth_methods_supported: ['none'],
    scopes_supported: ['mcp'],
    authorization_response_iss_parameter_supported: true,
  });

  // ---------- authorize (the Allow page) ----------
  // Every page here shares one look: the desk's tokens (desk/desk.css), light and dark. Small pages (sign in, Allow,
  // messages) sit centred; the account page is wide and starts at the top.
  const PAGE_CSS = `:root{--bg:light-dark(#fbfaf8,#12110e);--fg:light-dark(#16150f,#ecebe4);--dim:light-dark(#6b6a62,#8e8c82);--rule:light-dark(#e2e0d8,#2c2a24);--surface:light-dark(#fff,#1b1a16);--accent:light-dark(#d8590f,#ff8a3d);--danger:light-dark(#c23a2b,#ff7a66);--radius:.5rem;--target:2.25rem;--tick:1.5rem;--fade:200ms;--well:var(--bg);
--shadow:0 1px 2px light-dark(rgb(0 0 0/.06),rgb(0 0 0/.4)),0 8px 24px light-dark(rgb(0 0 0/.08),rgb(0 0 0/.35));color-scheme:light dark}
:root[data-scheme=light]{color-scheme:light}:root[data-scheme=dark]{color-scheme:dark}
*{box-sizing:border-box}body{margin:0;min-height:100vh;display:grid;place-items:center;background:var(--bg);color:var(--fg);font:1rem/1.5 ui-sans-serif,system-ui,-apple-system,"Helvetica Neue",sans-serif;-webkit-font-smoothing:antialiased}
main{width:min(26rem,100%);padding:2rem 1.25rem}body.wide{place-items:start center}body.wide main{width:min(42rem,100%);padding:1.25rem 1rem 3rem}
h1{font-size:1.5rem;line-height:1.25;margin:0 0 .75rem;letter-spacing:-.01em}h1 small,.mark small{font-weight:400;color:var(--dim);margin-left:.35em}
h2{font-size:.8rem;font-weight:600;letter-spacing:.06em;text-transform:uppercase;color:var(--dim);margin:0 0 .5rem}
p{margin:.5rem 0}small{color:var(--dim)}a{color:inherit;text-underline-offset:.2em}:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
button,input{font:inherit;color:inherit}button{cursor:pointer}
button,.btn{display:inline-flex;align-items:center;justify-content:center;gap:.4rem;min-height:var(--target);padding:0 .9rem;border-radius:var(--radius);border:1px solid var(--rule);background:var(--surface);text-decoration:none;white-space:nowrap}
button:hover,.btn:hover{border-color:color-mix(in oklab,var(--fg) 30%,transparent)}
button.primary{background:var(--fg);color:var(--bg);border-color:var(--fg)}button.danger{color:var(--danger)}button.small,.btn.small{min-height:1.9rem;padding:0 .65rem;font-size:.85rem}
main>form button{width:100%;margin-top:.6rem}
.top{display:flex;align-items:center;justify-content:space-between;gap:1rem;margin-bottom:1.5rem}.mark{font-weight:600;font-size:1.1rem}
.who{color:var(--dim);font-size:.9rem;margin:0 0 1.25rem;overflow-wrap:anywhere}.who b{color:var(--fg);font-weight:500}
.card{background:var(--surface);border:1px solid var(--rule);border-radius:calc(var(--radius) + .25rem);box-shadow:var(--shadow);padding:1rem;margin-bottom:1rem}
.rows{list-style:none;margin:0;padding:0}.row{display:flex;align-items:center;gap:.6rem;padding:.55rem 0;border-top:1px solid var(--rule);flex-wrap:wrap}.rows .row:first-child{border-top:0;padding-top:0}
.row .grow{flex:1;min-width:0;overflow-wrap:anywhere}.row form{margin:0}.dot{width:.625rem;height:.625rem;border-radius:50%;background:var(--a,var(--accent));flex:none}
.host,.meta{color:var(--dim);font-size:.85rem}.badge{font-size:.75rem;padding:.05rem .45rem;border-radius:999px;border:1px solid var(--rule);color:var(--dim)}
.empty{color:var(--dim);margin:0}.invite{display:flex;gap:.5rem;flex-wrap:wrap;align-items:center;margin-top:.75rem;padding-top:.75rem;border-top:1px solid var(--rule)}
.invite input[type=email]{flex:1 1 14rem;min-height:var(--target);padding:0 .7rem;border-radius:var(--radius);border:1px solid var(--rule);background:var(--bg)}
.notice{display:grid;gap:.9rem}.notice label{display:grid;gap:.3rem;font-size:.9rem;color:var(--dim)}.notice :is(input,select,textarea){font:inherit;color:var(--fg);width:100%;min-height:var(--target);padding:.4rem .7rem;border-radius:var(--radius);border:1px solid var(--rule);background:var(--bg)}
.notice textarea{min-height:11rem;resize:vertical}.letter{white-space:pre-wrap;overflow-wrap:anywhere;margin:0;font:inherit}.warn{color:var(--danger)}.acts{display:flex;gap:.5rem;flex-wrap:wrap;margin-top:1rem}.card>.acts form{margin:0}
.invite select{min-height:var(--target);padding:0 .5rem;border-radius:var(--radius);border:1px solid var(--rule);background:var(--bg);color:var(--fg);font:inherit}
.invite label{display:inline-flex;gap:.35rem;align-items:center;font-size:.9rem;color:var(--dim)}
.log{font-size:.85rem}.log time{font-variant-numeric:tabular-nums;color:var(--dim);margin-right:.5rem}
.end{display:flex;gap:.5rem;flex-wrap:wrap;margin-top:1.5rem}.end form{margin:0}`;
  const page = (
    title,
    inner,
    { wide = false } = {},
  ) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${esc(title)} · Hetu</title>${ICON_LINKS}
<style>${PAGE_CSS}${TICK_CSS}</style></head><body${wide ? ' class="wide"' : ''}><main>${inner}</main></body></html>`;

  /**
   * It's asked before what they pressed goes on (check.js). What they sent waits on the server, under id, and the page only says what it
   * is, in the server's words. c: { says (paragraphs), step }. script: the address of desk/custom/check-page.js.
   */
  function confirmPage(email, id, c, script) {
    const says = c.says.map((x) => `<p>${esc(x)}</p>`).join('');
    if (c.passed)
      return page(
        'Go on?',
        `<h1>Go on?</h1>${says}<form method="post" action="/confirm/${id}"><button class="primary">Go on</button></form><p><a href="/account">Cancel</a></p>`,
      );
    if (check.way(email) === 'google')
      return page(
        'Confirm it’s you',
        `<h1>Confirm it’s you</h1>${says}<p>Sign in with Google again to go on.</p>
<form method="get" action="/login"><input type="hidden" name="check" value="${c.step}"><input type="hidden" name="of" value="${id}"><input type="hidden" name="rd" value="/confirm/${id}"><button class="primary">Sign in with Google</button></form><p><a href="/account">Cancel</a></p>`,
      );
    return page(
      'Confirm it’s you',
      `<h1>Confirm it’s you</h1>${says}<p class="warn" id="problem" role="alert" hidden></p><noscript><p class="warn">This needs JavaScript.</p></noscript>
<form id="go" method="post" action="/confirm/${id}" data-step="${c.step}" data-of="${id}"><button class="primary">Use your passkey</button></form><p><a href="/account">Cancel</a></p><script type="module" src="${esc(script)}"></script>`,
    );
  }

  const keptPage = pageOfKept({ any: anySession, session: sessionOf, inside: profiles.inside, page });

  /**
   * GET and POST /app/allow: a program on the person's own computer asks for a pass to their desk (rooms.js).
   * { page, status } | { redirect, cookies? } | { confirm }. passed: the check for this very request, made on the confirm page.
   */
  function appAllow(req, f, method, { passed = '' } = {}) {
    const over = (why, status = 400) => ({
        page: page('Hetu Room', `<h1>Can’t sign in there</h1><p>${why}</p>`),
        status,
      }),
      s = sessionOf(req);
    if (method === 'POST') {
      const to = rooms.answer(s, f.id, f.allow === '1');
      return to ? { redirect: to } : over('That took too long. Press Sign in in Hetu Room again.');
    }
    const ask = rooms.read(f);
    if (!ask) return over('This link isn’t whole. Press Sign in in Hetu Room again.');
    const of = rooms.nameOf(ask),
      here = `/app/allow?${new URLSearchParams(ask)}`;
    if (!s) return keptPage(req) || login(here, req, 'app', of);
    if (!rooms.may(s.email)) return over(`Hetu Room is only for Hetu’s owner for now, and ${esc(s.email)} isn’t.`, 403);
    const checked = passed || check.holds(req, 'app', of);
    if (!checked)
      return check.way(s.email) === 'google'
        ? login(here, req, 'app', of)
        : {
            confirm: {
              step: 'app',
              fields: ask,
              says: [
                'A program on this computer that calls itself Hetu Room asks to open your desk.',
                'Only go on if you just pressed Sign in there.',
              ],
            },
          };
    return {
      status: 200,
      page: page(
        'Let Hetu Room in?',
        `<h1>Let Hetu Room open your desk?</h1><p>Signed in as <b>${esc(s.email)}</b>. A program on this computer that calls itself Hetu Room will be able to see and change all your boards, and to run their cards.</p>
<p>It can’t let anyone in, add keys or change sensitive cards. It’s signed in for 30 days at most, and you can remove it in Settings, under Computers.</p><p>Only allow it if you just pressed Sign in there.</p>
<form method="post" action="/app/allow"><input type="hidden" name="id" value="${rooms.offer(s, ask, checked)}"><button class="primary" name="allow" value="1">Allow</button><button name="allow" value="0">Cancel</button></form>`,
      ),
    };
  }

  function readAuthorize(qs) {
    const client = readClient(qs.client_id);
    if (!client) return { problem: "This app isn't registered here. Remove the connector and add it again." };
    const redirect = String(qs.redirect_uri || (client.redirects.length === 1 ? client.redirects[0] : ''));
    if (!redirectMatches(client, redirect))
      return { problem: "This sign-in asks to go back somewhere the app didn't register." };
    const resource = String(qs.resource || '').replace(/\/$/, '');
    const app = appForResource(resource);
    return {
      redirect,
      named: !!qs.redirect_uri,
      clientId: String(qs.client_id),
      state: qs.state == null ? undefined : String(qs.state),
      challenge: String(qs.code_challenge || ''),
      method: String(qs.code_challenge_method || ''),
      responseType: String(qs.response_type || ''),
      resource,
      app,
    };
  }
  const back = (a, params) => {
    const u = new URL(a.redirect);
    for (const [k, v] of Object.entries({ ...params, state: a.state, iss: BASE }))
      if (v !== undefined) u.searchParams.set(k, v);
    return u.toString();
  };
  /** The apps that the Allow page names beside someone's own boards. It's part of what they press Allow on. */
  const reachOf = (email, a) =>
    a.app === own
      ? ownApps(email)
          .map((x) => x.name)
          .join()
      : '';
  const asYou = (email, a) => {
    const l = reachOf(email, a)
      .split(',')
      .filter(Boolean)
      .map((n) => appLabel(n));
    return l.length ? new Intl.ListFormat('en-GB').format(l) : '';
  };
  const consentKey = (email, a, t, checked) =>
    `${t}.${checked}.${sign(`consent:${t}:${checked}:${email}:${sha(a.clientId)}:${a.named ? a.redirect : ''}:${a.challenge}:${a.state ?? ''}:${a.resource}:${reachOf(email, a)}:${a.space}`)}`;
  const consentOk = (email, a, k) => {
    const [t, checked] = String(k || '').split('.');
    return Number(t) > now() - CONSENT_TTL && sameSig(String(k), consentKey(email, a, t, checked)) ? { checked } : null;
  };

  /** Names one request to connect, so that a check for it counts for no other. */
  const thisOne = (a) =>
    checkFor(a.space, sha(JSON.stringify([a.clientId, a.redirect, a.challenge, a.state ?? '', a.resource])));

  const codes = new Map();
  /** Answer GET or POST /oauth/authorize: { page, status } | { redirect, cookies? }. */
  /** passed: the check for this very request, made on the confirm page, as the trail names it. */
  function authorize(req, qs, method, { passed = '' } = {}) {
    const a = readAuthorize(qs);
    if (a.problem)
      return { page: page('Can’t connect', `<h1>Can’t connect</h1><p>${esc(a.problem)}</p>`), status: 400 };
    a.space = (own && a.app === own && profiles.inside(req)?.space) || ''; // the profile that's open here is the one it's for
    const email = a.space ? anySession(req).email : sessionEmail(req);
    if (!email && anySession(req)) return keptPage(req);
    if (!email) {
      const { allow, ok, ...rest } = qs;
      return login('/oauth/authorize?' + new URLSearchParams(rest).toString(), req, 'connect', thisOne(a));
    }
    if (a.responseType !== 'code') return { redirect: back(a, { error: 'unsupported_response_type' }) };
    if (!/^[A-Za-z0-9_-]{43,128}$/.test(a.challenge) || a.method !== 'S256')
      return { redirect: back(a, { error: 'invalid_request', error_description: 'PKCE with S256 is required' }) };
    // Every token names the one app it is for (RFC 8707), so an Invento token can't open the graph.
    if (!a.app)
      return {
        redirect: back(a, {
          error: 'invalid_target',
          error_description: 'Name a home.test MCP address as the resource',
        }),
      };
    const few = onlyAnswers(a.resource);
    if (!mayLink(a.app, email, a.space))
      return {
        page: page(
          'Can’t connect',
          `<h1>Can’t connect</h1><p>${a.app === own && profiles.may(email) ? OPEN_WORK : `${esc(email)} can’t ${a.app === own ? 'connect an AI at this address. It’s for people who don’t have Hetu’s own' : `use ${esc(new URL(a.resource).host)}`}.`}</p>`,
        ),
        status: 403,
      };
    if (method === 'GET') {
      // A connection lasts for months, so a cookie isn't enough to make one. The Allow form only comes from here.
      const to = new URL(a.redirect),
        local = LOOPBACK.has(to.hostname);
      const checked = passed || check.holds(req, 'connect', thisOne(a));
      if (!checked) {
        if (check.way(email) === 'google')
          return login('/oauth/authorize?' + new URLSearchParams(qs).toString(), req, 'connect', thisOne(a));
        const { name } = readClient(a.clientId);
        return {
          status: 403,
          confirm: {
            step: 'connect',
            fields: qs,
            says: [
              `${name ? `An AI that calls itself “${name}”` : 'An AI'} asks to ${a.space ? WORK_SAYS.asks : a.app === own ? `see and change your own boards on Hetu${asYou(email, a) ? `, and use ${asYou(email, a)} as you` : ''}` : few ? 'read the boards on your desk and answer the messages you leave there' : `use ${new URL(a.resource).host} as you`}.`,
              `After this you go back to ${local ? 'a program on this computer' : to.hostname}.`,
            ],
          },
        };
      }
      const hidden = Object.entries({
        client_id: a.clientId,
        redirect_uri: a.named ? a.redirect : undefined,
        state: a.state,
        code_challenge: a.challenge,
        code_challenge_method: a.method,
        response_type: a.responseType,
        resource: a.resource,
        ok: consentKey(email, a, now(), checked),
      })
        .filter(([, v]) => v !== undefined)
        .map(([k, v]) => `<input type="hidden" name="${k}" value="${esc(v)}">`)
        .join('');
      const calls = readClient(a.clientId).name,
        mine = a.app === own,
        apps = mine && asYou(email, a);
      return {
        page: page(
          a.space
            ? WORK_SAYS.title
            : apps
              ? 'Connect to your Hetu'
              : mine
                ? 'Connect to your boards'
                : 'Connect to home.test',
          `<h1>Connect ${a.space ? WORK_SAYS.head : apps ? 'an AI to your Hetu' : mine ? 'an AI to your boards' : `${local ? 'Claude Code' : 'Claude'} to ${esc(new URL(a.resource).host)}`}?</h1>
<p>Signed in as <b>${esc(email)}</b>. ${
            a.space
              ? WORK_SAYS.does(esc(calls || ''))
              : mine
                ? `An AI${calls ? ` that calls itself “${esc(calls)}”` : ''} will be able to see and change your own boards on Hetu${apps ? `, and to use ${esc(apps)} as you, including changing and deleting things there. It can’t reach anyone else’s boards.` : ', and nothing of anyone else’s.'} Whoever runs this Hetu can see which tools it used and when, not what was said.`
                : few
                  ? 'It will be able to read the boards on your desk and answer the messages you leave there. It can’t change a card or a board, or reach your notes and apps.'
                  : `It will be able to use ${esc(new URL(a.resource).host)} as you, including changing and deleting things there.`
          }</p>
<p>After this you go back to <b>${esc(local ? 'a program on this computer' : to.hostname)}</b>. Only allow it if you just added this connector yourself.</p>
<form method="post" action="/oauth/authorize">${hidden}<button class="primary" name="allow" value="1">Allow</button><button name="allow" value="0">Cancel</button></form>`,
        ),
        status: 200,
      };
    }
    const ok = consentOk(email, a, qs.ok);
    if (!ok)
      return {
        page: page('Can’t connect', '<h1>Can’t connect</h1><p>That took too long. Start connecting again.</p>'),
        status: 400,
      };
    if (qs.allow !== '1') return { redirect: back(a, { error: 'access_denied' }) };
    for (const [k, c] of codes) if (c.x < now()) codes.delete(k);
    const code = crypto.randomBytes(32).toString('base64url');
    codes.set(code, {
      e: email,
      sp: a.space,
      c: sha(a.clientId),
      r: a.redirect,
      named: a.named,
      ch: a.challenge,
      res: a.resource,
      app: a.app.name,
      apps: reachOf(email, a),
      checked: ok.checked,
      x: now() + CODE_TTL,
    });
    return { redirect: back(a, { code }) };
  }

  // ---------- tokens ----------
  function issue(
    email,
    clientId,
    app,
    resource,
    { id: grantId, conn = `c-${crypto.randomBytes(8).toString('hex')}`, checked, apps = '', space = '' } = {},
    fromPrev = false,
  ) {
    const refresh = crypto.randomBytes(32).toString('base64url');
    const exp = now() + REFRESH_TTL,
      program = readClient(clientId)?.name || ''; // its own word
    q.clean.run(now());
    if (grantId && fromPrev) q.rotateFromPrev.run(sha(refresh), exp, resource, grantId);
    else if (grantId) q.rotate.run(now() + GRACE, sha(refresh), exp, resource, grantId);
    else {
      q.add.run(email, sha(clientId), app, resource, sha(refresh), exp, conn, program, apps, space);
      trail.tell(
        {
          do: 'connected',
          who: email,
          conn,
          app,
          ...(space ? { profile: 'work' } : {}),
          ...(apps ? { apps: named(apps) } : {}),
          says: program,
          checked,
        },
        'grant',
      );
      // The oldest make room, so connecting again and again doesn't pile up.
      if (app === OWN)
        for (const old of q.tooMany.all(space || email, OWN, MOST_OWN)) {
          q.drop.run(old.id);
          trail.tell({ do: 'disconnected', who: email, app, connections: 1 }, 'grant');
        }
    }
    if (grantId && program) q.setProgram.run(program, grantId);
    const iat = Math.floor(now() / 1000);
    const access = jwt({
      iss: BASE,
      sub: email,
      email,
      ...(space ? { space } : {}),
      aud: resource,
      client_id: sha(clientId).slice(0, 22),
      conn,
      scope: 'mcp',
      iat,
      exp: iat + ACCESS_TTL / 1000,
      jti: crypto.randomBytes(12).toString('base64url'),
    });
    return {
      access_token: access,
      token_type: 'Bearer',
      expires_in: ACCESS_TTL / 1000,
      refresh_token: refresh,
      scope: 'mcp',
    };
  }
  const bad = (status, error, error_description) => new OAuthError(status, { error, error_description });
  function tokenGrant(f, req = null) {
    try {
      return grantFor(f);
    } catch (e) {
      if (e instanceof OAuthError && ['invalid_grant', 'invalid_client'].includes(e.body.error))
        trail.refused('token', { ip: clientIp(req) });
      throw e;
    }
  }
  function grantFor(f) {
    const client = readClient(f.client_id);
    if (!client) throw bad(401, 'invalid_client', 'Unknown client; register again');
    const asked = f.resource == null || f.resource === '' ? null : String(f.resource).replace(/\/$/, '');
    if (f.grant_type === 'authorization_code') {
      const k = String(f.code || ''),
        c = codes.get(k);
      codes.delete(k);
      if (!c || c.x < now()) throw bad(400, 'invalid_grant', 'The code is wrong, used or too old');
      if (c.c !== sha(f.client_id) || ((c.named || f.redirect_uri !== undefined) && c.r !== String(f.redirect_uri)))
        throw bad(400, 'invalid_grant', 'The code was given to another app');
      if (!f.code_verifier || sha(f.code_verifier) !== c.ch)
        throw bad(400, 'invalid_grant', 'The PKCE verifier does not match');
      if (asked && asked !== c.res) throw bad(400, 'invalid_target', 'The code was given for another address');
      if (!mayLink(linkNamed(c.app), c.e, c.sp))
        throw bad(400, 'invalid_grant', 'That account can no longer use this app');
      return issue(c.e, String(f.client_id), c.app, c.res, { checked: c.checked, apps: c.apps, space: c.sp });
    }
    if (f.grant_type === 'refresh_token') {
      const h = sha(f.refresh_token || '');
      const g = q.find.get(h, h, now(), now());
      if (!g) {
        // A token replaced more than a minute ago, used again: a copy of it is somewhere it shouldn't be.
        const stolen = f.refresh_token ? q.findPrev.get(h) : null;
        if (stolen) {
          q.drop.run(stolen.id);
          applyCutOff(sharing.cutOff(stolen.email, stolen.app, 'a replaced Claude token was used again', 'automatic'));
        }
      }
      if (!g || g.client !== sha(f.client_id)) throw bad(400, 'invalid_grant', 'Sign in again');
      // A refresh may name another address of the same app (graph.home.test and hetu.home.test), never another app, and never the whole of Hetu for a connection that only answers.
      const resource =
        asked && appForResource(asked)?.name === g.app && onlyAnswers(asked) === onlyAnswers(g.resource)
          ? asked
          : g.resource;
      if (asked && resource !== asked) throw bad(400, 'invalid_target', 'This connection is for another app');
      if (!mayLink(linkNamed(g.app), g.email, g.space)) {
        q.drop.run(g.id);
        throw bad(400, 'invalid_grant', 'That account can no longer use this app');
      }
      return issue(g.email, String(f.client_id), g.app, resource, g, g.refresh_hash !== h);
    }
    throw bad(400, 'unsupported_grant_type', 'Use authorization_code or refresh_token');
  }

  // ---------- invitations and cut-offs ----------
  /** POST /invite: { app, email, can_invite }. */
  const inviteFrom = (req, f) => inviteAs(sessionEmail(req), f);
  function inviteAs(email, f) {
    if (!email) return { status: 401, message: 'Sign in first.' };
    const app = appNamed(f.app);
    if (!app || !mayUse(app, email)) return { status: 403, message: 'You can’t invite people to that app.' };
    const out = sharing.invite(email, app, f.email, f.can_invite === '1', listedFor(app, email));
    if (out.cutOff) {
      applyCutOff(out.cutOff);
      return {
        status: 403,
        message: 'That was too many invitations at once, so your invitations have been stopped and Fran has been told.',
      };
    }
    if (!out.ok) return { status: 400, message: out.why };
    const told = mail
      ? ` ${withMail('invite', (m) => m.invite({ by: email, app: app.name, email: f.email })) || 'The email to them couldn’t be made, so let them know yourself.'}`
      : '';
    return {
      status: 200,
      message: `${String(f.email).trim().toLowerCase()} can now sign in to ${app.name} with that Google account.${told}`,
    };
  }
  /** POST /cutoff: { email, app } (app empty: every app). Fran may cut off anyone, others only people they brought in. */
  const cutOffFrom = (req, f) => cutOffAs(sessionEmail(req), f);
  function cutOffAs(actor, f) {
    if (!actor) return { status: 401, message: 'Sign in first.' };
    const who = String(f.email || '')
      .trim()
      .toLowerCase();
    const appName = f.app ? String(f.app).toLowerCase() : null;
    if (appName && appName !== OWN && !appNamed(appName))
      return { status: 404, message: 'There’s no app by that name.' };
    if (!appName && !sharing.isOwner(actor))
      return { status: 403, message: 'Only Fran can cut someone off from every app.' };
    if (appName && !sharing.mayCutOff(actor, who, appName))
      return { status: 403, message: 'You can only cut off people you brought in.' };
    if (!appName && sharing.isOwner(who)) return { status: 403, message: 'Fran can’t be cut off.' };
    // Only Fran's cut-off also stops the person signing in at all; an inviter's ends the app's branch, nothing more,
    // so nobody can lock someone out of apps Fran gave them.
    const people = sharing.cutOff(who, appName, `cut off by ${actor}`, 'by hand', { block: sharing.isOwner(actor) });
    applyCutOff(people);
    return {
      status: 200,
      message: `Cut off ${people.map((p) => p.email).join(', ') || who}${appName ? ` from ${appName}` : ''}.`,
    };
  }
  /** POST /unblock: { email }. Fran only. Lets a cut-off person sign in again; their invitations stay ended. */
  const unblockFrom = (req, f) => unblockAs(sessionEmail(req), f);
  function unblockAs(actor, f) {
    if (!actor || !sharing.isOwner(actor)) return { status: 403, message: 'Only Fran can let someone back in.' };
    sharing.unblock(f.email);
    return {
      status: 200,
      message: `${String(f.email).toLowerCase()} can sign in again. Invite them again for anything they should have.`,
    };
  }

  // ---------- the same, for Hetu (Fran's own Claude tools), acting as Fran ----------
  const ownerEmail = [...policy.owners][0] || '';
  /** What agents asked for, which waits for Fran (asked.js). */
  const asked = makeAsked({
    db,
    trail,
    now,
    told: onAsked,
    paused: aiPaused,
    where: `${BASE}/account`,
    there: (email, conn) => connected(email, conn) !== null,
    can: (kind, f) => {
      if (kind === 'unblock')
        return sharing.blocked(f.email) ? { ok: true } : { ok: false, why: `${f.email} isn’t cut off.` };
      const app = appNamed(f.app);
      return !app || !mayUse(app, ownerEmail)
        ? { ok: false, why: 'You can’t invite people to that app.' }
        : sharing.couldInvite(ownerEmail, app, f.email, listedFor(app, ownerEmail));
    },
  });
  /** Fran's yes to one, once it passed the check. */
  function allowAsked(req, id) {
    const email = sessionEmail(req),
      r = email && asked.get(email, id);
    if (!r) return { status: 404, message: 'That isn’t waiting any more.' };
    asked.taken(email, id);
    return r.kind === 'unblock'
      ? unblockAs(email, r)
      : inviteAs(email, { app: r.app, email: r.email, can_invite: r.may ? '1' : '' });
  }
  const byCode = makeByCode({
    db,
    secret,
    now,
    base: BASE,
    owner: ownerEmail,
    own: OWN,
    limit: policy.limits.byCode,
    sharing,
    trail,
    withMail,
    page,
    esc,
    sessionEmail,
    maySignIn,
    appLabel: (n) => appLabel(n),
    shareable: [...policy.apps.keys()],
    may: (by, name) => {
      const app = appNamed(name);
      return !!app && mayUse(app, by) && sharing.inviteRight(by, app, listedFor(app, by)).ok;
    },
  });
  const admin = {
    owner: ownerEmail,
    invite: (f, conn) => asked.ask(ownerEmail, 'invite', f, conn), // an agent asks for these, so they wait for Fran
    cutOff: (f) => cutOffAs(ownerEmail, f),
    unblock: (f, conn) => asked.ask(ownerEmail, 'unblock', f, conn),
    /** Bring an app's existing people over: { app, hosts: [email], people: [{ email, invited_by, may_invite }] }. */
    import: (f) => {
      const app = appNamed(f.app);
      if (!app) return { status: 404, message: 'There’s no app by that name.' };
      const out = sharing.importMembers(app, {
        hosts: Array.isArray(f.hosts) ? f.hosts : [],
        people: Array.isArray(f.people) ? f.people : [],
      });
      return {
        status: 200,
        message: `${out.added.length} brought over to ${app.name}, ${out.skipped.length} skipped.`,
        ...out,
      };
    },
    people: (appName) => ({
      apps: [...policy.apps.values()].map((a) => ({ name: a.name, sharing: sharing.shareOf(a), depth: a.shareDepth })),
      people: sharing
        .tree()
        .filter((m) => !appName || m.app === String(appName).toLowerCase())
        .map((m) => ({
          email: m.email,
          app: m.app,
          invited_by: m.invited_by,
          depth: m.depth,
          may_invite: !!m.can_invite,
          since: new Date(m.created_at).toISOString(),
        })),
      waiting: asked
        .list(ownerEmail)
        .filter((r) => !appName || r.app === String(appName).toLowerCase())
        .map((r) => ({
          email: r.email,
          app: r.app,
          asked: r.kind === 'invite' ? 'to invite them' : 'to let them back in',
          may_invite: r.may,
          since: new Date(r.at).toISOString(),
        })),
      cut_off: sharing
        .blockedList()
        .map((b) => ({ email: b.email, since: new Date(b.at).toISOString(), reason: b.reason })),
      recent: sharing
        .events(20)
        .map((e) => ({ at: new Date(e.at).toISOString(), kind: e.kind, email: e.email, app: e.app, detail: e.detail })),
    }),
  };

  /** The page at auth.home.test itself: who's signed in, connections, invitations, and for Fran the whole tree. */
  /**
   * The apps this person may open in a browser: those they may use, at a web address that isn't Hetu's own.
   * With dev (developer mode), and for owners only, each app's staging copy comes right after it, named <app>_staging.
   */
  function appsFor(email, { dev = false } = {}) {
    const staging = dev && sharing.isOwner(email);
    return [...policy.apps.values()]
      .filter((a) => a.name !== 'hetu' && mayUse(a, email) && a.hosts.length && !a.hosts.includes(BASE_HOST))
      .flatMap((a) => {
        const live = { name: a.name, host: a.hosts[0], url: `https://${a.hosts[0]}/` };
        const st = staging ? a.stagingHosts.filter((h) => h !== BASE_HOST).slice(0, 1) : [];
        return [
          live,
          ...st.map((h) => ({ name: `${a.name}_staging`, of: a.name, staging: true, host: h, url: `https://${h}/` })),
        ];
      });
  }
  /**
   * The MCP addresses this person can add to their AI: { name, url }, the first address of each app they may use.
   * Hetu's passes every app's tools through, so someone who has Hetu needs only that one.
   */
  function connectorsFor(email) {
    if (isSpace(email)) return mayWork(email) ? [{ name: 'hetu', url: own.resources[0], own: true, work: true }] : [];
    const mine = [...policy.apps.values()]
      .filter((a) => a.resources.length && mayUse(a, email))
      .map((a) => ({ name: a.name, url: a.resources[0] }));
    const hetu = mine.find((c) => c.name === 'hetu');
    const with_ = ownApps(email).map((a) => a.name); // theirs come through Hetu's address, so they need none of their own
    return hetu
      ? [hetu]
      : mayOwn(email)
        ? [
            ...mine.filter((c) => !with_.includes(c.name)),
            { name: 'hetu', url: own.resources[0], own: true, apps: with_ },
          ]
        : mine;
  }
  const isOwner = (email) => !!email && sharing.isOwner(email);
  /** Whether the graph on this server, and the apps it reads with its own token, are this person's. That's one owner, also when there are several. */
  const holdsApps = (email) => isOwner(email) && String(email).toLowerCase() === ownerEmail.toLowerCase();
  /** The other apps an AI of theirs is connected to directly: what it does there, Hetu neither sees nor stops. */
  const connectedApart = (email) =>
    q.emailApps
      .all(email, now())
      .filter((r) => !['hetu', OWN].includes(r.app) && appNamed(r.app))
      .map((r) => appLabel(r.app));
  /** Whether this person's AIs may call Hetu's tools, and the connections that do: [{ conn, name, since }], oldest first. */
  const mayConnect = (email) => {
    const a = email && appNamed('hetu');
    return (!!a && a.resources.length > 0 && mayUse(a, email)) || mayOwn(email) || mayWork(email);
  };
  const connections = (email) =>
    mayConnect(email)
      ? q.connections
          .all(email, mayOwn(email) || isSpace(email) ? OWN : 'hetu', now())
          .map((g) => ({ conn: g.conn, name: g.name, since: Date.parse(`${g.created_at.replace(' ', 'T')}Z`) }))
      : [];

  // How the account page names and colours each app, as the desk does.
  const APP_LOOK = {
    invento: ['Invento', '#9b8cf0'],
    garden: ['Thought garden', '#6f9a4e'],
    erb: ['erb', '#c0892e'],
    hetu: ['Hetu', '#d8590f'],
    [OWN]: ['Your boards on Hetu', '#d8590f'],
  };
  const appLabel = (n) => APP_LOOK[n]?.[0] || n;
  /** What the account page calls the connections kept under OWN: an owner's are Work's. */
  const ownLabel = (email) => {
    const n = profiles.together(email).slice(1).flatMap(connections).length;
    return n ? `The boards in your Work profile (${n} ${n === 1 ? 'AI' : 'AIs'})` : appLabel(OWN);
  };
  const appDot = (n) => `<span class="dot" style="--a:${APP_LOOK[n]?.[1] || '#8e8c82'}"></span>`;

  // ---------- email (mail.js) ----------
  /** Email never stands in the way of signing in, inviting or cutting off: what goes wrong in it is only logged. */
  function withMail(what, fn) {
    try {
      return mail ? fn(mail) : null;
    } catch (e) {
      console.error(`email (${what}):`, String(e?.message || e));
      return null;
    }
  }
  let mail = null;
  if (mailWith)
    try {
      mail = makeMail({
        ...mailWith,
        db,
        now,
        base: BASE,
        owner: ownerEmail,
        people: sharing.tree,
        blocked: sharing.blocked,
        has: (email, name) => mayUse(appNamed(name), email),
        apps: () =>
          [...policy.apps.values()].map((a) => {
            const h = a.hosts.find((x) => x !== BASE_HOST);
            return {
              name: a.name,
              label: appLabel(a.name),
              url: h ? `https://${h}/` : `${BASE}/`,
              listed: a.emails === '*' ? [] : [...a.emails],
            };
          }),
      });
    } catch (e) {
      console.error('Email is off:', String(e?.message || e));
    }
  const said = (title, message, status = 200) => ({
    status,
    page: page(title, `<h1>${esc(title)}</h1><p>${esc(message)}</p><p><a href="/account">Back</a></p>`),
  });
  const MAIL_SAYS = {
    sent: 'sent',
    failed: 'not sent',
    cancelled: 'not sent',
    queued: 'waiting',
    sending: 'going out',
    held: 'waiting',
  };
  /** The account page's part about email, for Fran. */
  function mailCard() {
    const wait = mail.waiting(),
      past = mail.latest();
    const press = (id, send, label) =>
      `<form method="post" action="/mail/invite"><input type="hidden" name="id" value="${id}"><input type="hidden" name="send" value="${send}"><button class="small">${label}</button></form>`;
    return `<section class="card"><h2>Email</h2>${wait.length ? `<ul class="rows">${wait.map((m) => `<li class="row"><span class="grow">${esc(m.email)}<br><span class="meta">Invite to ${esc(appLabel(m.app))}, ${m.state === 'held' ? 'made by Claude. It waits for you.' : m.why ? esc(m.why) : 'going out soon'}</span></span>${m.state === 'held' ? press(m.id, 1, 'Send') : ''}${press(m.id, 0, 'Don’t send')}</li>`).join('')}</ul>` : '<p class="empty">No invites are waiting.</p>'}
<div class="acts"><a class="btn small" href="/mail/notice">Write a notice</a><form method="post" action="/mail/test"><button class="small">Send me a test</button></form></div></section>
${past.length ? `<section class="card log"><h2>Recent email</h2><ul class="rows">${past.map((m) => `<li class="row"><span class="grow"><time>${esc(new Date(m.at).toISOString().slice(0, 16).replace('T', ' '))} UTC</time>${esc(m.kind)}: ${esc(m.email)} <span class="meta">${MAIL_SAYS[m.state]}${m.why ? `, ${esc(m.why)}` : ''}</span></span></li>`).join('')}</ul></section>` : ''}`;
  }
  /**
   * The email pages: { page, status } or { redirect, cookies }, or null where there's none. what: 'notice', 'send',
   * 'invite' or 'test', for Fran only. No agent's route comes here.
   */
  function mailFrom(req, what, method, f = {}) {
    if (!mail) return null;
    const email = sessionEmail(req);
    if (!email || !sharing.isOwner(email)) return said('Email', 'Only Fran can do that.', email ? 403 : 401);
    if (what === 'invite' || what === 'test') {
      const out = what === 'test' ? mail.test() : mail.settle(f.id, f.send === '1');
      return said('Email', out.message, out.status);
    }
    if (!check.holds(req, 'notice')) {
      if (method === 'GET' && check.way(email) === 'google') return login('/mail/notice', req, 'notice');
      return {
        status: 403,
        confirm: {
          step: 'notice',
          fields: method === 'GET' ? null : f,
          says: [
            method === 'GET'
              ? 'You’re about to write a notice to the people in one of your apps.'
              : `${what === 'send' ? 'This sends' : 'You’re writing'} the notice “${String(f.subject ?? '').slice(0, 120)}” to everyone in ${appLabel(appNamed(f.app)?.name || 'an app')}.`,
          ],
        },
      };
    }
    const form = (n = {}, why = '') =>
      page(
        'Write a notice',
        `<h1>Write a notice</h1>${why ? `<p class="warn" role="alert">${esc(why)}</p>` : ''}
<form class="card notice" method="post" action="/mail/notice"><label>To everyone in<select name="app" required>${mail
          .apps()
          .map(
            (a) =>
              `<option value="${esc(a.name)}"${a.name === n.app ? ' selected' : ''}>${esc(a.label)} (${a.people} ${a.people === 1 ? 'person' : 'people'})</option>`,
          )
          .join('')}</select></label>
<label>Subject<input name="subject" required maxlength="120" value="${esc(n.subject || '')}"></label><label>Text<textarea name="text" required maxlength="4000">\n${esc(n.text || '')}</textarea></label><div><button class="primary">See it before sending</button></div></form>
<p><a href="/account">Back</a></p>`,
        { wide: true },
      );
    if (method === 'GET')
      return mail.apps().length
        ? { status: 200, page: form() }
        : said('Write a notice', 'Nobody but you uses your apps yet, so there’s nobody to write to.');
    const out = what === 'send' ? mail.notify(f) : mail.preview(f);
    if (out.sent) return said('Notice', out.message);
    if (!out.to)
      return out.notice
        ? { status: out.status, page: form(out.notice, out.message) }
        : said('Notice', out.message, out.status);
    const hidden = Object.entries({ ...out.notice, ok: out.ok })
      .map(([k, v]) => `<input type="hidden" name="${k}" value="${esc(v)}">`)
      .join('');
    const count = out.to.length === 1 ? '1 person' : `${out.to.length} people`;
    return {
      status: out.status,
      page: page(
        'Send this notice?',
        `<h1>Send this to ${count}?</h1>${out.message ? `<p class="warn" role="alert">${esc(out.message)}</p>` : ''}
<section class="card"><h2>Subject</h2><p class="letter">${esc(out.notice.subject)}</p></section>
<section class="card"><h2>Text</h2><p class="letter">${esc(out.text)}</p></section>
<section class="card"><h2>To, one email each</h2><p class="letter">${out.to.map(esc).join('\n')}</p></section>
<div class="acts"><form method="post" action="/mail/notice/send">${hidden}<button class="primary">Send to ${count}</button></form><a class="btn" href="/account">Don’t send</a></div>`,
        { wide: true },
      ),
    };
  }
  /** The link at the end of an email. No sign-in, and opening it changes nothing: the button does, or a mail app's own Unsubscribe. */
  function mailStop(code, method, f = {}) {
    const p = mail && (method === 'POST' ? mail.choose(code, f.again === '1') : mail.person(code));
    if (!p)
      return {
        status: 404,
        page: page(
          'Email from Hetu',
          '<h1>Email from Hetu</h1><p>This link isn’t one of Hetu’s, or it has run out.</p>',
        ),
      };
    const button = (again, label, first) =>
      `<form method="post"><input type="hidden" name="again" value="${again}"><button${first ? ' class="primary"' : ''}>${label}</button></form>`;
    return {
      status: 200,
      page: p.stopped
        ? page(
            'No more email',
            `<h1>No more email</h1><p>Hetu won’t email this address again. You can still sign in to the apps you were given.</p>${button(1, 'Allow email again', false)}`,
          )
        : page(
            'Email from Hetu',
            `<h1>Stop email from Hetu?</h1><p>Hetu sends invitations and now and then a notice from Fran. You can still sign in to the apps you were given.</p>${button(0, 'Stop all email', true)}`,
          ),
    };
  }

  /** links: the pages at its foot, as [address, name]. */
  function home(req, { links = [] } = {}) {
    const foot = links.map(([to, name]) => `<a href="${to}">${name}</a>`).join(' · '),
      terms = foot && `<p class="meta">${foot}</p>`;
    const email = sessionEmail(req);
    if (!email)
      return page(
        'Sign in',
        '<h1>Hetu <small>河图</small></h1><p>Fran’s apps, by invitation.</p><form method="get" action="/login"><button class="primary">Sign in with Google</button></form>' +
          terms,
      );
    // The apps this person may open: those they may use that have a web address other than this one.
    const mine = [...policy.apps.values()].filter((a) => mayUse(a, email) && a.hosts.some((h) => h !== BASE_HOST));
    const apps = `<section class="card"><h2>Your apps</h2>${
      mine.length
        ? `<ul class="rows">${mine
            .map((a) => {
              const h = a.hosts.find((x) => x !== BASE_HOST);
              return `<li class="row">${appDot(a.name)}<span class="grow">${esc(appLabel(a.name))} <span class="host">${esc(h)}</span></span><a class="btn small" href="https://${esc(h)}/">Open</a></li>`;
            })
            .join('')}</ul>`
        : '<p class="empty">No apps yet. Whoever invited you can add you to one.</p>'
    }</section>`;
    const conns = q.emailApps.all(email, now()).filter((r) => linkNamed(r.app));
    const claude = conns.length
      ? `<section class="card"><h2>Claude is connected to</h2><ul class="rows">${conns
          .map(
            (r) => `<li class="row">${appDot(r.app)}<span class="grow">${esc(
              r.app === OWN
                ? [
                    ownLabel(email),
                    ...new Set(
                      q.connections
                        .all(email, OWN, now())
                        .flatMap((c) => named(c.apps))
                        .filter((n) => ownApps(email).some((a) => a.name === n))
                        .map(appLabel),
                    ),
                  ].join(', ')
                : appLabel(r.app),
            )}</span>
<form method="post" action="/disconnect"><input type="hidden" name="app" value="${esc(r.app)}"><button class="small" aria-label="Disconnect Claude from ${esc(r.app)}">Disconnect</button></form></li>`,
          )
          .join('')}</ul></section>`
      : '';
    const owner = sharing.isOwner(email);
    const cut = (e, a) =>
      `<form method="post" action="/cutoff"><input type="hidden" name="email" value="${esc(e)}"><input type="hidden" name="app" value="${esc(a)}"><button class="small danger">Cut off</button></form>`;
    let share = owner ? byCode.card(email) : '';
    for (const app of policy.apps.values()) {
      if (!mayUse(app, email) || !sharing.inviteRight(email, app, listedFor(app, email)).ok) continue;
      const below = owner
        ? sharing.tree().filter((m) => m.app === app.name)
        : sharing.branch(email, app.name).filter((m) => m.email !== email);
      share += `<section class="card"><h2>People in ${esc(appLabel(app.name))}</h2>${
        below.length
          ? `<ul class="rows">${below
              .map(
                (m) => `<li class="row" style="padding-left:${(m.depth - 1) * 1.25}rem">
<span class="grow">${esc(m.email)}${m.can_invite ? ' <span class="badge">may invite</span>' : ''}<br><span class="meta">invited by ${esc(m.invited_by)}</span></span>${cut(m.email, app.name)}</li>`,
              )
              .join('')}</ul>`
          : '<p class="empty">Nobody invited yet.</p>'
      }
<form class="invite" method="post" action="/invite"><input type="hidden" name="app" value="${esc(app.name)}"><input name="email" type="email" required placeholder="Their Google address" aria-label="Their Google address">
${app.share === 'tree' ? '<label><input type="checkbox" name="can_invite" value="1"> May invite others</label>' : ''}<button class="primary" aria-label="Invite to ${esc(appLabel(app.name))}">Invite</button></form></section>`;
    }
    let admin = '';
    if (owner) {
      const blocked = sharing.blockedList();
      const ev = sharing.events(15);
      const waits = asked.list(email),
        quiet = asked.quiet(email),
        answer = (id, yes, label, whom) =>
          `<form method="post" action="/asked"><input type="hidden" name="id" value="${id}"><input type="hidden" name="yes" value="${yes}"><button class="small" aria-label="${label}: ${esc(whom)}">${label}</button></form>`;
      admin = `${waits.length ? `<section class="card"><h2>Waits for your yes</h2><ul class="rows">${waits.map((r) => `<li class="row"><span class="grow">${esc(r.email)}<br><span class="meta">${esc(r.conn ? aiName(email, r.conn) : 'An AI')} wants to ${r.kind === 'unblock' ? 'let them back in' : `invite them to ${esc(appLabel(r.app))}${r.may ? ', and let them invite others' : ''}`}</span></span>${answer(r.id, 1, r.kind === 'unblock' ? 'Let back in' : 'Invite', r.email)}${answer(r.id, 0, 'No', r.email)}</li>`).join('')}</ul></section>` : ''}${quiet.length ? `<section class="card"><h2>Can’t ask to let anyone in</h2><ul class="rows">${quiet.map((conn) => `<li class="row"><span class="grow">${esc(conn ? aiName(email, conn) : 'An AI')}<br><span class="meta">You said no 3 times in a row</span></span><form method="post" action="/asked"><input type="hidden" name="again" value="${esc(conn || 'unknown')}"><button class="small">Let it ask again</button></form></li>`).join('')}</ul></section>` : ''}${withMail('account page', mailCard) || ''}${
        blocked.length
          ? `<section class="card"><h2>Cut off</h2><ul class="rows">${blocked
              .map(
                (
                  b,
                ) => `<li class="row"><span class="grow">${esc(b.email)}<br><span class="meta">${esc(b.reason || '')}</span></span>
<form method="post" action="/unblock"><input type="hidden" name="email" value="${esc(b.email)}"><button class="small">Let back in</button></form></li>`,
              )
              .join('')}</ul></section>`
          : ''
      }
${ev.length ? `<section class="card log"><h2>Recent</h2><ul class="rows">${ev.map((e) => `<li class="row"><span class="grow"><time>${esc(new Date(e.at).toISOString().slice(0, 16).replace('T', ' '))} UTC</time>${esc(e.kind)}: ${esc(e.email || '')} ${esc(e.app || '')} <span class="meta">${esc(e.detail || '')}</span></span></li>`).join('')}</ul></section>` : ''}`;
    }
    return page(
      'Your apps and people',
      `<header class="top"><span class="mark">Hetu <small>河图</small></span><a class="btn small" href="/">Open your desk</a></header>
<p class="who">Signed in as <b>${esc(email)}</b></p>${apps}${claude}${share}${admin}
<div class="end"><form method="post" action="/logout"><button>Sign out here</button></form>
<form method="post" action="/logout"><input type="hidden" name="everywhere" value="1"><button class="danger">Sign out everywhere, and disconnect Claude</button></form></div>${terms}`,
      { wide: true },
    );
  }

  /** What the program behind one of a person's connections calls itself, or '' when that isn't known. Only its own word. */
  const programOf = (email, conn) => q.program.get(String(email).toLowerCase(), String(conn))?.program || '';
  /** The same for a connection that's still there, or null when it has ended (trust.js). */
  const connected = (email, conn) =>
    q.programNow.get(String(email).toLowerCase(), String(conn), now())?.program ?? null;

  // For tests only (no route reaches them): a session as Google sign-in would start one, and a Claude connection.
  const _testSession = (email, ip, step) =>
    !maySignIn(email) ? null : step ? startSession(email, ip, { step }) : startSession(email, ip)[0];
  const _testGrant = (email, app, resource, apps = '', space = '') => {
    const client = register({ redirect_uris: ['https://claude.ai/api/mcp/auth_callback'] }).client_id;
    return { refresh: issue(email, client, app, resource, { apps, space }).refresh_token, client };
  };

  return {
    baseOrigin: BASE_ORIGIN,
    rooms,
    profiles,
    appAllow,
    cookieDomain,
    safeReturn,
    sessionOf,
    appLabel,
    register,
    serverMeta,
    jwks,
    authorize,
    tokenGrant,
    login,
    googleBack,
    verify,
    signOut,
    disconnect,
    inviteFrom,
    cutOffFrom,
    unblockFrom,
    home,
    appsFor,
    mayConnect,
    callerOf,
    passFor,
    passAs,
    answersAt,
    ownMeta,
    ownChallenge,
    connections,
    connectedApart,
    connectorsFor,
    programOf,
    connected,
    isOwner,
    holdsApps,
    maySignIn,
    sessionEmail,
    anySession,
    keptPage,
    keep,
    check,
    confirmPage,
    page,
    sharing,
    admin,
    asked,
    allowAsked,
    byCode,
    mail,
    mailFrom,
    mailStop,
    _testSession,
    _testGrant,
  };
}
