// Hetu (河图), Fran's intranet graph server: a read API and an MCP endpoint over the graph (with Invento's and the garden's own tools
// passed through), the sign-in Claude uses to connect, and the sync that keeps the graph fresh.
// No framework: Node's own http module and built-in SQLite. Runs behind nginx.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { openStore } from './store.js';
import { scheduleSync, makeFreshen, freshBoards } from './sync.js';
import { shelf } from './adapters/invento.js';
import { aroundOf } from './around.js';
import { mentionsOf, wordsOf } from './names.js';
import { makeMcp, OWN_TOOLS } from './mcp.js';
import { makeOAuth, OAuthError } from './oauth.js';
import { makeRelay, relayApps } from './relay.js';
import { makeAuthVerifier, Unsure } from './authjwt.js';
import { PeopleError, makePeople } from './people.js';
import { makeBoards } from './boards.js';
import { makeTrail } from './trail.js';
import { makeCode } from './code/read.js';
import { makeTasks, makeThoughts } from './tasks.js';
import { stopsWell } from './stopping.js';
import { makeAgain, replyOf } from './again.js';

class Http extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

/** What an AI reads when Hetu can't say yet who is calling. deploy/nginx-hetu.conf has the like for when this program isn't there either. */
const UPDATING = {
  error: 'temporarily_unavailable',
  error_description:
    'Hetu is updating and will be back in a few seconds. Nothing was done. Wait 5 seconds and make the same call again. You don’t have to sign in again.',
  retry_after_seconds: 5,
};
const MAX_BODY = 1024 * 1024;
const MAX_MCP_BODY = 25 * 1024 * 1024; // an Invento photo can come as base64 through add_photo
/** The request body: JSON, or a form (the OAuth token request and the Allow page send forms). */
function readBody(req, max = MAX_BODY) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > max) {
        reject(new Http(413, 'Too large'));
        req.destroy();
      } else chunks.push(c);
    });
    req.on('end', () => {
      if (!chunks.length) return resolve(undefined);
      const text = Buffer.concat(chunks).toString('utf8');
      if (/application\/x-www-form-urlencoded/i.test(req.headers['content-type'] || ''))
        return resolve(Object.fromEntries(new URLSearchParams(text)));
      try {
        resolve(JSON.parse(text));
      } catch {
        reject(new Http(400, 'Bad JSON'));
      }
    });
    req.on('error', reject);
  });
}
function json(res, status, data, headers = {}) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    ...headers,
  });
  res.end(JSON.stringify(data));
}
function html(res, status, body, headers = {}) {
  res.writeHead(status, {
    'Content-Type': 'text/html; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Frame-Options': 'DENY',
    // No form-action rule: Allow posts here and is redirected on to Claude, which browsers would count against it.
    'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'",
    ...headers,
  });
  res.end(body);
}
function redirect(res, to, cookies = []) {
  res.writeHead(302, {
    Location: to,
    'Cache-Control': 'no-store',
    ...(cookies.length ? { 'Set-Cookie': cookies } : {}),
  });
  res.end();
}
const bearer = (req) => /^Bearer\s+(\S+)$/i.exec(req.headers.authorization || '')?.[1] || '';

/** Constant-time check against the graph token. */
function isGraphToken(t, token) {
  if (!t || !token) return false;
  const h = (v) => crypto.createHash('sha256').update(String(v).trim()).digest();
  return crypto.timingSafeEqual(h(t), h(token));
}

// Read as it was sent: with new URL(req.url, …), //x/api/new is /api/new on a host called x, which nginx's own rules
// never saw.
const urlOf = (req) => {
  try {
    return new URL(`http://x${req.url.startsWith('/') ? '' : '/'}${req.url}`);
  } catch {
    throw new Http(400, 'That address can’t be read.');
  }
};

export function createApp(
  store,
  {
    token,
    syncNow,
    freshen,
    readBoards = null,
    oauth,
    shared,
    relay,
    people,
    boards,
    code = null,
    trail = null,
    tasks = null,
    thoughts = null,
    deskToken = '',
  } = {},
) {
  const soon = new Map(); // 'todo' and 'garden' → a sync of that app that waits for a pause in the changes
  const mcp = makeMcp(store, { syncNow, freshen, relay, people, boards, code, trail, again: makeAgain() });

  async function handle(req, res, url) {
    const p = url.pathname;
    if (p === '/healthz') {
      res.writeHead(200, { 'Content-Type': 'text/plain' });
      return res.end('ok');
    }

    // ---------- sign-in for Claude (OAuth) ----------
    // With the shared home.test sign-in (AUTH_ISSUER), Claude is sent there; the graph's own sign-in below stays only
    // while LEGACY_OAUTH is on, so a connector made before the move keeps refreshing until it is added again.
    if (p === '/.well-known/oauth-protected-resource' || p === '/.well-known/oauth-protected-resource/mcp') {
      if (shared) return json(res, 200, shared.resourceMeta(req.headers.host));
      if (oauth) return json(res, 200, oauth.resourceMeta());
    }
    if (shared && p === '/.well-known/oauth-protected-resource/mcp/answers')
      return json(res, 200, shared.resourceMeta(req.headers.host, true));
    if (oauth) {
      if (p === '/.well-known/oauth-authorization-server') return json(res, 200, oauth.serverMeta());
      if (p === '/oauth/register' && req.method === 'POST') return json(res, 201, oauth.register(await readBody(req)));
      if (p === '/oauth/token' && req.method === 'POST')
        return json(res, 200, oauth.tokenGrant((await readBody(req)) || {}), { Pragma: 'no-cache' });
      if (p === '/oauth/authorize' && (req.method === 'GET' || req.method === 'POST')) {
        const params = req.method === 'POST' ? (await readBody(req)) || {} : Object.fromEntries(url.searchParams);
        const out = oauth.authorize(req, params, req.method);
        return out.page ? html(res, out.status, out.page) : redirect(res, out.redirect, out.cookies || []);
      }
      if (p === '/auth/google/callback') {
        const out = await oauth.googleBack(req, url);
        return out.page
          ? html(res, out.status, out.page, { 'Set-Cookie': out.cookies })
          : redirect(res, out.redirect, out.cookies);
      }
      if (p === '/auth/dev') {
        const out = oauth.devLogin(url.searchParams.get('next'));
        if (out) return redirect(res, out.redirect, out.cookies);
      }
    }

    // ---------- MCP: Claude's token from signing in, or the graph token ----------
    // At /mcp/answers there are only the tools for a Claude that Hetu called (answers.js), and a token made for it is good for nothing else.
    if (p === '/mcp' || (p === '/mcp/answers' && shared)) {
      const few = p !== '/mcp';
      const t = bearer(req);
      // The graph token works only on this server (scripts, Claude Code over ssh): through nginx, only a sign-in does,
      // since /mcp also reaches the apps' tools that change things.
      const own = oauth?.accessEmail(t),
        found = own
          ? { email: own, conn: 'legacy' }
          : (shared ? await shared.read(t) : null) ||
            (!req.headers['x-forwarded-for'] && isGraphToken(t, token)
              ? { email: 'graph-token', conn: 'token' }
              : null),
        who = found?.few && !few ? null : found;
      // The last address is the one nginx added.
      const ip =
        String(req.headers['x-forwarded-for'] || '')
          .split(',')
          .at(-1)
          .trim() || req.socket.remoteAddress;
      if (!who) {
        if (t) trail?.refused(ip);
        if (shared) res.setHeader('WWW-Authenticate', shared.challengeHeader(req.headers.host, !!t, few));
        else if (oauth) res.setHeader('WWW-Authenticate', oauth.challengeHeader(!!t));
        else res.setHeader('WWW-Authenticate', 'Bearer');
        throw new Http(401, 'Sign in to use the graph.');
      }
      if (req.method !== 'POST') {
        res.setHeader('Allow', 'POST');
        throw new Http(405, 'POST JSON-RPC here.');
      }
      const out = await mcp.handle(
        await readBody(req, MAX_MCP_BODY),
        {
          ...{ who: who.email, conn: who.conn, says: String(req.headers['user-agent'] || '').slice(0, 120), ip },
          reply: replyOf(res),
        },
        few,
      );
      if (!out) {
        res.writeHead(202);
        return res.end();
      }
      return json(res, 200, out);
    }

    // ---------- what's new, for the desk's chains (auth/src/agents/ai.js) ----------
    // The desk's service on this server asks, with the admin token the two already share. fresh: pull from the apps
    // first if the last sync is older than this many minutes.
    if (p === '/api/new' && req.method === 'GET') {
      if (req.headers['x-forwarded-for'] || !(isGraphToken(bearer(req), deskToken) || isGraphToken(bearer(req), token)))
        throw new Http(401, 'Not here.');
      const since = url.searchParams.get('since') || '',
        fresh = Number(url.searchParams.get('fresh'));
      if (!/^\d{4}-\d\d-\d\dT[\d:.]+Z$/.test(since)) throw new Http(400, 'since is an ISO time.');
      if (syncNow && fresh > 0 && Date.now() - Date.parse(store.triedAt() || 0) > fresh * 60_000) await syncNow();
      return json(res, 200, { nodes: store.newSince(since, url.searchParams.get('type') || '') });
    }

    // ---------- Invento's items, for the desk's item cards (auth/src/cards/items.js) ----------
    // The same caller and the same rule for fresh, but only Invento is pulled: a page with such cards asks every minute.
    if (p === '/api/items' && req.method === 'GET') {
      if (req.headers['x-forwarded-for'] || !(isGraphToken(bearer(req), deskToken) || isGraphToken(bearer(req), token)))
        throw new Http(401, 'Not here.');
      const fresh = Number(url.searchParams.get('fresh')),
        last = () => store.stats().sources.find((s) => s.source === 'invento');
      if (syncNow && fresh > 0 && Date.now() - Date.parse(last()?.tried_at || 0) > fresh * 60_000)
        await syncNow('invento');
      const s = last();
      return json(res, 200, { ok: !!s?.ok_at && !s.error, at: s?.ok_at || null, ...shelf(store.snapshot().nodes) });
    }

    // ---------- the names of things, for words in the desk's notes, and one thing with what mentions it (auth/src/cards/words.js) ----------
    // The same caller. Notes are pulled first when that's a while ago, so that what was just written counts; they're on this server too.
    if ((p === '/api/words' || p === '/api/thing') && req.method === 'GET') {
      if (req.headers['x-forwarded-for'] || !(isGraphToken(bearer(req), deskToken) || isGraphToken(bearer(req), token)))
        throw new Http(401, 'Not here.');
      const last = () => store.stats().sources.find((s) => s.source === 'pieces');
      if (syncNow && last() && Date.now() - Date.parse(last().tried_at || 0) > 20_000) await syncNow('pieces');
      if (p === '/api/words') return json(res, 200, { things: wordsOf(store.snapshot().nodes) });
      if (freshen) await freshen();
      const n = store.getNode(url.searchParams.get('id') || '', { limit: 2000 });
      if (!n) throw new Http(404, 'That isn’t in Hetu any more.');
      const { out, in: into, ...thing } = n;
      return json(res, 200, {
        thing: { ...thing, text: String(thing.text || '').slice(0, 4000) },
        mentions: mentionsOf(n, into, (id) => store.getNode(id, { limit: 0 })).slice(0, 100),
      });
    }

    // ---------- what a board's card and notes are related to, for X-ray on the desk (auth/src/boards/around.js) ----------
    if (p === '/api/around' && req.method === 'GET') {
      if (req.headers['x-forwarded-for'] || !(isGraphToken(bearer(req), deskToken) || isGraphToken(bearer(req), token)))
        throw new Http(401, 'Not here.');
      const ids = url.searchParams.getAll('id');
      if (!ids.length || ids.length > 24) throw new Http(400, 'Send 1 to 24 ids.');
      if (freshen) await freshen();
      return json(res, 200, { around: aroundOf(ids, (id) => store.getNode(id)) });
    }

    // ---------- Hetu's own code, for the Work chats on the desk (auth/src/system/readers.js) ----------
    // Only the desk's service, not whoever has the token for reading the graph.
    if (p === '/api/code' && req.method === 'POST') {
      if (req.headers['x-forwarded-for'] || !isGraphToken(bearer(req), deskToken)) throw new Http(401, 'Not here.');
      if (!code) throw new Http(404, 'Hetu’s code can’t be read here.');
      const got = await code.call('hetu_code', await readBody(req)).catch((e) => {
        throw e instanceof PeopleError ? new Http(400, e.message) : e;
      });
      return json(res, 200, got);
    }

    // ---------- the desk says that something on its boards was just closed to AIs, or opened (auth/src/cards/held-notes.js) ----------
    // The boards are read again before this answers, so ok means that what was closed isn't here any more.
    if (p === '/api/boards' && req.method === 'POST') {
      if (req.headers['x-forwarded-for'] || !isGraphToken(bearer(req), deskToken)) throw new Http(401, 'Not here.');
      if (!readBoards || [null, 'old'].includes(await readBoards()))
        throw new Http(503, 'The boards couldn’t be read.');
      return json(res, 200, { ok: true });
    }

    // ---------- the to-do app's tasks and the garden's thoughts, for the desk's Tasks and Garden cards (auth/src/cards/tasks.js) ----------
    // The same caller. Only the desk's service may change them here, not whoever has the token for reading the graph.
    if (['/api/tasks', '/api/garden'].includes(p) && ['GET', 'POST'].includes(req.method)) {
      const [app, of, name] =
        p === '/api/tasks' ? [tasks, 'todo', 'The to-do app'] : [thoughts, 'garden', 'The garden'];
      if (req.headers['x-forwarded-for'] || !isGraphToken(bearer(req), deskToken)) throw new Http(401, 'Not here.');
      if (!app) throw new Http(404, `${name} isn’t set up.`);
      const docs = req.method === 'POST' ? (await readBody(req))?.docs : null;
      if (req.method === 'POST' && !Array.isArray(docs)) throw new Http(400, 'Send docs.');
      let r;
      try {
        r = docs ? await app.save(docs) : await app.since(Math.max(0, Number(url.searchParams.get('since')) || 0));
      } catch {
        throw new Http(502, `${name} isn’t answering.`);
      }
      // So that search finds it as it is now, without a pull for every change.
      if (docs && r.status === 200 && syncNow) {
        clearTimeout(soon.get(of));
        soon.set(of, setTimeout(() => syncNow(of).catch((e) => console.error(e)), 5000).unref());
      }
      return json(res, r.status, r.body);
    }

    // ---------- the read API: graph token only ----------
    if (!isGraphToken(bearer(req), token)) {
      res.setHeader('WWW-Authenticate', 'Bearer');
      throw new Http(401, 'Send the graph token as "Authorization: Bearer <token>".');
    }
    if (freshen && req.method === 'GET' && p !== '/api/path') await freshen();
    const qs = url.searchParams;
    if (req.method === 'GET' && p === '/api/search')
      return json(res, 200, {
        results: store.search(qs.get('q'), { type: qs.get('type') || undefined, limit: qs.get('limit') }),
      });
    if (req.method === 'GET' && p === '/api/node') {
      const n = store.getNode(qs.get('id') || '');
      if (!n) throw new Http(404, 'No such node');
      return json(res, 200, n);
    }
    if (req.method === 'GET' && p === '/api/path') {
      const out = await mcp
        .callTool('find_path', { from: qs.get('from'), to: qs.get('to'), max_depth: qs.get('max_depth') })
        .catch((e) => {
          throw e?.name === 'UserError' ? new Http(404, e.message) : e;
        });
      return json(res, 200, out);
    }
    if (req.method === 'GET' && p === '/api/nodes')
      return json(res, 200, { nodes: store.listType(qs.get('type') || '', qs.get('limit')) });
    if (req.method === 'GET' && p === '/api/stats')
      return json(res, 200, { ...store.stats(), relayed_apps: relay?.status() ?? [] });
    if (req.method === 'POST' && p === '/api/sync') {
      if (!syncNow) throw new Http(503, 'Sync is not set up');
      return json(res, 200, await syncNow());
    }
    throw new Http(404, 'Not found');
  }

  return http.createServer(async (req, res) => {
    try {
      await handle(req, res, urlOf(req));
    } catch (e) {
      if (e instanceof OAuthError) {
        if (!res.headersSent) json(res, e.status, e.body);
        else res.end();
        return;
      }
      if (e instanceof Unsure) return json(res, 503, UPDATING, { 'Retry-After': '5' });
      const status = e instanceof Http ? e.status : 500;
      if (status === 500) console.error(e);
      if (!res.headersSent) json(res, status, { error: e instanceof Http ? e.message : 'Server error' });
      else res.end();
    }
  });
}

// ---------- run ----------
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const cfg = process.env;
  const PROD = cfg.NODE_ENV === 'production';
  const SAFE = /^(https:\/\/|http:\/\/localhost:\d+$)/; // one on somebody's own computer needs no certificate (selfhost/home.sh)
  const PORT = Number(cfg.PORT || 8792);
  const HOST = cfg.HOST || '127.0.0.1';
  const DATA_DIR = cfg.DATA_DIR || path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'data');
  const token = String(cfg.GRAPH_TOKEN || '').trim();
  const allowed = String(cfg.ALLOWED_EMAILS || '')
    .split(',')
    .map((e) => e.trim())
    .filter(Boolean);
  const google = {
    clientId: cfg.GOOGLE_CLIENT_ID || '',
    secret: cfg.GOOGLE_CLIENT_SECRET || '',
    authUrl: cfg.GOOGLE_AUTH_URL || 'https://accounts.google.com/o/oauth2/v2/auth',
    tokenUrl: cfg.GOOGLE_TOKEN_URL || 'https://oauth2.googleapis.com/token',
  };
  const issuer = String(cfg.AUTH_ISSUER || '').trim();
  const legacy = !issuer || cfg.LEGACY_OAUTH !== '0';
  const baseHost = (() => {
    try {
      return new URL(cfg.BASE_URL).host;
    } catch {
      return '';
    }
  })();
  const hosts = String(cfg.PUBLIC_HOSTS || baseHost)
    .split(',')
    .map((h) => h.trim())
    .filter(Boolean);
  const problem =
    token.length < 32
      ? 'GRAPH_TOKEN must be set, 32 characters or more (openssl rand -hex 32)'
      : PROD && issuer && !SAFE.test(issuer)
        ? "AUTH_ISSUER must be the sign-in's https address (https://auth.home.test)"
        : issuer && !hosts.length
          ? "PUBLIC_HOSTS (or BASE_URL) must name the graph's addresses, like graph.home.test,hetu.home.test"
          : PROD && legacy && (!google.clientId || !google.secret)
            ? 'GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET are needed so Claude can sign in (or set AUTH_ISSUER and LEGACY_OAUTH=0)'
            : PROD && !allowed.length
              ? 'ALLOWED_EMAILS is empty, so nobody could sign in'
              : PROD && !SAFE.test(cfg.BASE_URL || '')
                ? 'BASE_URL must be the https address (https://graph.home.test)'
                : '';
  if (problem) {
    console.error(`${problem}. Fix it in .env before starting.`);
    process.exit(1);
  }

  fs.mkdirSync(DATA_DIR, { recursive: true });
  const secretFile = path.join(DATA_DIR, '.secret');
  if (!fs.existsSync(secretFile)) fs.writeFileSync(secretFile, crypto.randomBytes(32).toString('hex'), { mode: 0o600 });
  const store = openStore(path.join(DATA_DIR, 'graph.db'));
  const oauth = !legacy
    ? null
    : makeOAuth({
        db: store.db,
        secret: fs.readFileSync(secretFile, 'utf8').trim(),
        baseUrl: cfg.BASE_URL || `http://${HOST}:${PORT}`,
        google,
        allowed,
        devEmail: PROD ? '' : String(cfg.DEV_LOGIN_EMAIL || '').toLowerCase(),
      });
  const shared = issuer
    ? makeAuthVerifier({
        issuer,
        jwksUrl: cfg.AUTH_JWKS_URL || 'http://127.0.0.1:8794/.well-known/jwks.json',
        hosts,
        allowed,
      })
    : null;
  // A box's graph id (invento:box:1) reaches Invento as the code on its label (F-001), looked up in the graph.
  const relay = makeRelay(relayApps(cfg), {
    reserved: OWN_TOOLS(),
    resolve: (id) => store.getNode(id, { limit: 0 })?.app_id ?? null,
  });
  // Inviting people to Fran's apps through Hetu: the shared sign-in's admin API on this server.
  const adminToken = String(cfg.AUTH_ADMIN_TOKEN || '').trim();
  const people = adminToken
    ? makePeople({ url: cfg.AUTH_ADMIN_URL || 'http://127.0.0.1:8794', token: adminToken })
    : null;
  // Custom artifacts and boards on Fran's desk, by the same address and token (boards.js).
  const boards = adminToken
    ? makeBoards({ url: cfg.AUTH_ADMIN_URL || 'http://127.0.0.1:8794', token: adminToken })
    : null;
  // Every tool call goes in the trail, which the desk's service keeps (trail.js).
  const trail = adminToken
    ? makeTrail({ url: cfg.AUTH_ADMIN_URL || 'http://127.0.0.1:8794', token: adminToken })
    : null;
  // Relayed tools act as each app's GRAPH_EXPORT_EMAIL, so whoever signs in here acts as that person there.
  if ((relay.apps.length || people) && allowed.length !== 1) {
    console.error(
      'With Invento or garden tools passed through, or the people tools on (AUTH_ADMIN_TOKEN), ALLOWED_EMAILS must name exactly one person: whoever signs in acts as Fran. Fix it in .env before starting.',
    );
    process.exit(1);
  }
  const syncNow = scheduleSync(store, cfg, Number(cfg.SYNC_MINUTES ?? 15), { log: console });
  const server = createApp(store, {
    token,
    syncNow,
    freshen: makeFreshen(store, cfg),
    readBoards: () => freshBoards(store, cfg, { patience: 8000 }),
    oauth,
    shared,
    relay,
    people,
    boards,
    code: trail && makeCode(), // whether an AI may read it is asked through the trail
    trail,
    tasks: makeTasks(cfg),
    thoughts: makeThoughts(cfg),
    deskToken: adminToken,
  });
  stopsWell(server);
  server.listen(PORT, HOST, () => console.log(`Hetu on http://${HOST}:${PORT}`));
}
