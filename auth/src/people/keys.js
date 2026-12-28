// API keys Fran adds in the desk's Settings, for the cards that need an API (Semantic cards, and cards of their own making).
//
// A key goes in and never comes out: no answer of this server holds one, only its name, its host and its last four
// characters. Cards don't get it either. They ask for a request to be sent, and send() below adds the key here, on the
// server, and sends it only to the one host the key was saved for.
//
// At rest each key is encrypted (AES-256-GCM) with a secret kept in a file of its own, not in the database. That file is
// in /data/backups, the one folder the nightly backup leaves out (and so does selfhost/backup.js),
// so no backup can open the keys it holds. After a restore they have to be added again.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import https from 'node:https';
import { pipeline } from 'node:stream';
import dns from 'node:dns';
import net from 'node:net';
import { usesIn } from '../agents/usage.js';
import { NO_TRAIL } from '../system/trail.js';
import { OPEN_GATE } from '../system/gate.js';
import { SERVICES, FOR_ALL, SEARCH } from '../../desk/custom/services.js';
export { SERVICES, FOR_ALL, SEARCH };
import { placeOf as switchOf } from '../cards/keycards.js';
import { lentOut } from './key-lent.js';

/** Services that pass a request on to one of many models, in the OpenAI chat format: OpenRouter, and any other by its address. */
const ROUTERS = ['openrouter', 'router'];
const BASE = /^(\/[A-Za-z0-9_~-][A-Za-z0-9._~-]{0,60}){0,8}$/;
const HOW = ['bearer', 'header', 'query'];
const MAX_KEYS = 30,
  MAX_KEY = 4096,
  MAX_ANSWER = 5 * 1024 * 1024,
  MAX_MS = 60_000;
const SLOT = 1800e3; // ms: use of a key is counted by the half hour, so a day can start in any time zone
const TRIES = 10; // keys a person may have tried in an hour, so nobody checks a list of found ones here
const PER_MINUTE = 30,
  PER_DAY = 500; // requests a card's key may be used for
export const HOST = /^(?=.{4,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{0,61}[a-z0-9]$/;
const FIELD = /^[A-Za-z0-9_-]{1,60}$/;
const CARD = /^[a-z0-9][a-z0-9-]{0,39}$/;
// Headers a card may not set: the server's own, and any that carry someone's sign-in.
const KEPT_HEADERS =
  /^(host|cookie|authorization|proxy-.*|connection|content-length|transfer-encoding|te|trailer|upgrade|expect|accept-encoding|x-forwarded-.*|x-real-ip|forwarded)$/i;

/** A router's address as typed, in two: { host, base }. base is null when it can't be one. Most answer under /v1, so that's what none means. */
function placeOf(typed) {
  const [, host, rest] = /^(?:https:\/\/)?([^/?#]*)(.*)$/i.exec(String(typed ?? '').trim());
  const base = rest.replace(/\/+$/, '').replace(/\/(chat\/completions|models)$/, '') || '/v1';
  return { host: host.toLowerCase(), base: BASE.test(base) ? base : null };
}
/** The secret that encrypts the keys, made on first start. */
export function keysSecret(dataDir) {
  const dir = path.join(dataDir, 'backups'),
    file = path.join(dir, 'keys-secret');
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  if (!fs.existsSync(file)) fs.writeFileSync(file, crypto.randomBytes(32), { mode: 0o600, flag: 'wx' });
  const secret = fs.readFileSync(file);
  if (secret.length !== 32)
    throw new Error(
      `${file} should be 32 bytes. Move it away to start afresh; saved API keys then have to be added again.`,
    );
  return secret;
}

// ---------- sending ----------
const PRIVATE = new net.BlockList();
for (const [a, n] of [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['224.0.0.0', 3],
])
  PRIVATE.addSubnet(a, n, 'ipv4');
/** Whether an address is out on the internet, and not this server or its networks (the tailnet too). */
export function isPublic(address) {
  if (net.isIPv4(address)) return !PRIVATE.check(address, 'ipv4');
  return /^[23]/.test(address) && !/^(2002|2001:0{0,4}):/i.test(address); // IPv6: global unicast, less the kinds that wrap an IPv4 address
}
/** A name lookup that refuses such addresses, used for the connection itself, so the name can't change in between. */
export const publicLookup = (host, options, done, lookup = dns.lookup) =>
  lookup(host, { ...options, all: true }, (err, found) => {
    if (err) return done(err);
    const ok = found.filter((x) => isPublic(x.address));
    if (!ok.length) return done(new Error('not a public address'));
    return options.all ? done(null, ok) : done(null, ok[0].address, ok[0].family);
  });
/** One https request, without following redirects. Answers { status, type, to: where it leads instead, body: Buffer }. most: the bytes of an answer. more: other connection settings, for trying it out. */
export function request({ host, path: p, method, headers, body, ms = MAX_MS, most = MAX_ANSWER }, more = {}) {
  return new Promise((resolve, reject) => {
    const req = https.request(
      {
        host,
        port: 443,
        path: p,
        method,
        headers: { 'user-agent': 'Hetu', ...headers }, // GitHub turns down a request that doesn't say who asks
        lookup: publicLookup,
        agent: false,
        signal: AbortSignal.timeout(ms),
        ...more,
      },
      (res) => {
        const chunks = [];
        let size = 0;
        res.on('data', (c) => {
          size += c.length;
          if (size > most) res.destroy(new Error('too long'));
          else chunks.push(c);
        });
        res.on('end', () =>
          resolve({
            status: res.statusCode,
            type: String(res.headers['content-type'] || ''),
            to: String(res.headers.location || ''),
            body: Buffer.concat(chunks),
          }),
        );
        res.on('error', reject);
      },
    );
    req.on('error', reject);
    // An answer of 101 keeps its connection open, past the time limit too.
    req.on('upgrade', (res, socket) => {
      socket.destroy();
      reject(new Error('not an answer'));
    });
    req.end(body);
  });
}

/** A service that says 403 may mind something else than the key, so its own words are shown, cut short and without the key. */
function refused(name, r, key) {
  let says = String(r.body);
  try {
    const j = JSON.parse(says);
    says = j.error?.message ?? j.message ?? '';
  } catch {
    if (/<\w/.test(says)) says = ''; // a page
  }
  says = String(says)
    .replaceAll(key, '…')
    .replace(/[\p{Cc}\p{Cf}\s]+/gu, ' ')
    .trim();
  if (says.length > 160) says = `${says.slice(0, 159)}…`;
  return `${name} refused to check that key (403), so it isn’t saved. The key itself may be fine.${says ? ` ${name} says: “${says}”` : ''}`;
}

/** The same as fetch() for an address someone typed in: only out on the internet, over https, and without following redirects. */
export function outside(url, { method = 'GET', headers = {}, body, signal } = {}, more = {}) {
  const u = new URL(url);
  return new Promise((resolve, reject) => {
    if (u.protocol !== 'https:' || u.port || !HOST.test(u.hostname)) throw new Error('not a public address');
    const req = https.request(
      {
        host: u.hostname,
        port: 443,
        path: u.pathname + u.search,
        method,
        headers: {
          ...headers,
          ...(typeof body === 'string' && body ? { 'content-length': String(Buffer.byteLength(body)) } : {}),
        },
        lookup: publicLookup,
        agent: false,
        signal,
        ...more,
      },
      (res) => {
        const json = async () => {
          const got = [];
          let size = 0;
          for await (const c of res) {
            size += c.length;
            if (size > MAX_ANSWER) throw new Error('too long');
            got.push(c);
          }
          return JSON.parse(Buffer.concat(got).toString('utf8'));
        };
        resolve({ ok: res.statusCode >= 200 && res.statusCode < 300, status: res.statusCode, body: res, json });
      },
    );
    req.on('error', reject);
    // A body in bits (lending.js) has its length in headers already.
    if (body && typeof body !== 'string')
      pipeline(body, req, (err) => {
        if (err) reject(err);
      });
    else req.end(body);
  });
}

/** What a card asks to have sent to a host: { method, path, headers, data }, or { status, error }. kept: more headers it may not set, in small letters. */
export function readRequest(b, host, kept = []) {
  const method = String(b.method || 'GET').toUpperCase();
  if (!['GET', 'POST', 'PUT', 'PATCH', 'DELETE'].includes(method))
    return { status: 400, error: 'That kind of request can’t be sent.' };
  // The path only: anything that would name another host is refused, not repaired.
  let u;
  try {
    u = new URL(String(b.path), `https://${host}`);
  } catch {
    u = null;
  }
  if (!u || !/^\/(?![/\\])/.test(String(b.path)) || u.origin !== `https://${host}`)
    return { status: 400, error: 'Give a path on that service, starting with /.' };
  const headers = {};
  for (const [k, v] of Object.entries(b.headers && typeof b.headers === 'object' ? b.headers : {})) {
    const name = k.toLowerCase();
    if (
      !FIELD.test(name) ||
      KEPT_HEADERS.test(name) ||
      kept.includes(name) ||
      typeof v !== 'string' ||
      !/^[\x20-\x7e]{0,2000}$/.test(v)
    )
      return { status: 400, error: `The header ${k.slice(0, 60)} can’t be set.` };
    headers[name] = v;
  }
  const data =
    b.body === undefined || b.body === null ? undefined : typeof b.body === 'string' ? b.body : JSON.stringify(b.body);
  if (data !== undefined) {
    if (method === 'GET') return { status: 400, error: 'A GET request has no body.' };
    headers['content-type'] ||= 'application/json';
    headers['content-length'] = String(Buffer.byteLength(data));
  }
  return { method, path: u.pathname + u.search, headers, data };
}

/**
 * secret: 32 bytes (keysSecret). send: how requests go out; tests give their own.
 * stampOf(email, card): the stamp of a card's code as this server holds it, when it does; the page's word is then not enough.
 * spent(email, card, { uses, failed }): told what a card's request to Claude used (usage.js), or that it failed.
 * closed(email, host): whether that site is blocked for custom cards (sites.js).
 * way: what holds for all that goes out (system/gate.js). gate: who may use what (keycards.js). Tests of the keys alone have none.
 */
export function makeKeys({
  db,
  secret,
  send: out = request,
  stampOf = null,
  spent = null,
  gate = null,
  closed = () => false,
  way = OPEN_GATE,
  trail = NO_TRAIL,
  now = Date.now,
}) {
  db.exec(`CREATE TABLE IF NOT EXISTS desk_keys (
      email TEXT NOT NULL, id TEXT NOT NULL, service TEXT NOT NULL, name TEXT NOT NULL, host TEXT NOT NULL, how TEXT NOT NULL, field TEXT NOT NULL,
      box BLOB NOT NULL, ends TEXT NOT NULL, added_at INTEGER NOT NULL, used_at INTEGER, PRIMARY KEY (email, id));
    CREATE TABLE IF NOT EXISTS desk_key_cards (
      email TEXT NOT NULL, key TEXT NOT NULL, card TEXT NOT NULL, title TEXT NOT NULL, stamp TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (email, key, card));
    -- What each card used each key for, by the half hour. Numbers only. no: when the service last turned the key down.
    CREATE TABLE IF NOT EXISTS desk_key_use (email TEXT NOT NULL, slot INTEGER NOT NULL, key TEXT NOT NULL, card TEXT NOT NULL, calls INTEGER NOT NULL, failed INTEGER NOT NULL, cost REAL NOT NULL, PRIMARY KEY (email, slot, key, card));
    CREATE TABLE IF NOT EXISTS desk_key_no (email TEXT NOT NULL, key TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (email, key));`);
  // Added later: where on its host a router answers.
  if (!db.prepare("SELECT 1 FROM pragma_table_info('desk_keys') WHERE name = 'base'").get())
    db.exec("ALTER TABLE desk_keys ADD COLUMN base TEXT NOT NULL DEFAULT ''");
  const q = {
    all: db.prepare('SELECT * FROM desk_keys WHERE email = ? ORDER BY added_at, id'),
    get: db.prepare('SELECT * FROM desk_keys WHERE email = ? AND id = ?'),
    add: db.prepare(
      'INSERT INTO desk_keys (email, id, service, name, host, how, field, box, ends, added_at, base) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    ),
    drop: db.prepare('DELETE FROM desk_keys WHERE email = ? AND id = ?'),
    dropAll: db.prepare('DELETE FROM desk_keys WHERE email = ?'),
    refuseThem: db.prepare('DELETE FROM desk_key_cards WHERE email = ?'),
    used: db.prepare('UPDATE desk_keys SET used_at = ? WHERE email = ? AND id = ?'),
    cards: db.prepare('SELECT * FROM desk_key_cards WHERE email = ? AND key = ? ORDER BY at'),
    yeses: db.prepare('SELECT key, card FROM desk_key_cards WHERE email = ?'),
    card: db.prepare('SELECT * FROM desk_key_cards WHERE email = ? AND key = ? AND card = ?'),
    allow: db.prepare(
      'INSERT OR REPLACE INTO desk_key_cards (email, key, card, title, stamp, at) VALUES (?, ?, ?, ?, ?, ?)',
    ),
    refuse: db.prepare('DELETE FROM desk_key_cards WHERE email = ? AND key = ? AND card = ?'),
    refuseAll: db.prepare('DELETE FROM desk_key_cards WHERE email = ? AND key = ?'),
    count: db.prepare(
      'INSERT INTO desk_key_use (email, slot, key, card, calls, failed, cost) VALUES (?, ?, ?, ?, 1, ?, ?) ON CONFLICT(email, slot, key, card) DO UPDATE SET calls = calls + 1, failed = failed + excluded.failed, cost = cost + excluded.cost',
    ),
    trimUse: db.prepare('DELETE FROM desk_key_use WHERE email = ? AND slot < ?'),
    dropUse: db.prepare('DELETE FROM desk_key_use WHERE email = ?'),
    use: db.prepare(
      'SELECT card, SUM(calls) AS calls, SUM(failed) AS failed, SUM(cost) AS cost FROM desk_key_use WHERE email = ? AND key = ? AND slot >= ? GROUP BY card',
    ),
    no: db.prepare('SELECT at FROM desk_key_no WHERE email = ? AND key = ?'),
    setNo: db.prepare('INSERT OR REPLACE INTO desk_key_no (email, key, at) VALUES (?, ?, ?)'),
    clearNo: db.prepare('DELETE FROM desk_key_no WHERE email = ? AND key = ?'),
    dropNo: db.prepare('DELETE FROM desk_key_no WHERE email = ?'),
  };
  const who = (email) => String(email).toLowerCase();

  // The key is sealed together with whose it is and where it may go, so a row edited to name another host won't open.
  const bound = (r) =>
    Buffer.from(JSON.stringify([r.email, r.id, r.host, r.how, r.field, ...(r.base ? [r.base] : [])]));
  function seal(row, key) {
    const iv = crypto.randomBytes(12),
      c = crypto.createCipheriv('aes-256-gcm', secret, iv);
    c.setAAD(bound(row));
    const text = Buffer.concat([c.update(key, 'utf8'), c.final()]);
    return Buffer.concat([iv, c.getAuthTag(), text]);
  }
  /** The key itself, or null when this server can't open it (after a restore, say). It's used for a request only by way of take(). */
  function open(row) {
    try {
      const box = Buffer.from(row.box),
        d = crypto.createDecipheriv('aes-256-gcm', secret, box.subarray(0, 12), { authTagLength: 16 });
      d.setAAD(bound(row));
      d.setAuthTag(box.subarray(12, 28));
      return Buffer.concat([d.update(box.subarray(28)), d.final()]).toString('utf8');
    } catch {
      return null;
    }
  }

  // ---------- the one way out ----------
  /** The saved key for { service }, or the one with that { id }. */
  const find = (e, want) =>
    want.id === undefined ? q.all.all(e).find((r) => r.service === want.service) : q.get.get(e, String(want.id));
  /** Whether this use of a key is allowed (keycards.js): { no: why not, or '', plugged: whether a cord allows it, row }. */
  function ask(email, want, use, seen) {
    const e = who(email),
      row = find(e, want),
      service = row?.service || want.service || '';
    if (!gate) return { no: '', plugged: false, row };
    return { ...gate.judged(e, use, { service, place: row ? switchOf(row) : service, id: row?.id || '' }, seen), row };
  }
  /** Every key that goes into a request comes from here: { row, key, entry }, or { no }: why not. use: what for (refusal in keycards.js).
   *  In this order: whether it may, then the trail's entry (said: more for it), and only then the key. Throws when the trail can't be written. */
  function take(email, want, use, said = {}) {
    const { no, plugged, row } = ask(email, want, use);
    if (no) return { no };
    const key = row ? open(row) : null;
    if (key === null) return { no: '', plugged, row, key };
    const entry = trail.act({
      do: 'key',
      who: row.email,
      key: row.id,
      service: row.service,
      ...(use?.repo ? { card: 'repo' } : use?.card ? { card: String(use.card) } : {}),
      ...said,
    });
    q.used.run(now(), row.email, row.id);
    return { no: '', plugged, row, key, entry };
  }
  /** Why a card can't have a key now, in words, or ''. It says nothing of whether there is one. */
  const whyNot = (email, want, use, seen) => ask(email, want, use, seen).no;
  /** A request went out with a key: { card, failed, uses, refused: the service turned the key itself down }. */
  function counted(email, id, { card, failed = 0, uses = [], refused = false }) {
    const e = who(email),
      slot = Math.floor(now() / SLOT);
    if (!q.get.get(e, String(id))) return;
    if (
      q.count.run(
        e,
        slot,
        String(id),
        String(card),
        failed ? 1 : 0,
        uses.reduce((n, u) => n + (u.cost || 0), 0),
      ).changes
    )
      q.trimUse.run(e, slot - 35 * 48);
    if (refused) q.setNo.run(e, String(id), now());
    else if (!failed) q.clearNo.run(e, String(id));
  }
  /** What a key was used for since a time: { calls, failed, cost, cards: { card id: { calls, cost } } }. */
  function useOf(r, since) {
    const rows = q.use.all(r.email, r.id, Math.floor(since / SLOT)),
      sum = (k) => rows.reduce((n, x) => n + x[k], 0);
    return {
      calls: sum('calls'),
      failed: sum('failed'),
      cost: sum('cost'),
      cards: Object.fromEntries(rows.map((x) => [x.card, { calls: x.calls, cost: x.cost }])),
    };
  }

  /** Services that still work only where they're plugged in, though their key is gone: [{ place, name }]. Settings can turn that off. */
  const leftOnly = (email) => {
    const has = new Set(q.all.all(who(email)).map(switchOf));
    return [...(gate?.only(email) || [])]
      .filter((p) => !has.has(p))
      .map((place) => ({ place, name: SERVICES[place]?.name || place.replace(/^at /, '') }));
  };
  /** What Settings and the Key cards show. Never the key. since: count its use from then on. */
  const list = (email, since = null) => {
    const only = gate?.only(email);
    return q.all.all(who(email)).map((r) => ({
      id: r.id,
      service: r.service,
      name: r.name,
      host: r.host,
      base: r.base,
      how: r.how,
      field: r.field,
      ends: r.ends,
      addedAt: r.added_at,
      usedAt: r.used_at,
      works: open(r) !== null,
      ...(only?.has(switchOf(r)) ? { only: true } : {}),
      ...(since === null ? {} : { use: useOf(r, since), refusedAt: q.no.get(r.email, r.id)?.at || null }),
      cards: q.cards.all(r.email, r.id).map((c) => ({ card: c.card, title: c.title, stamp: c.stamp, at: c.at })),
    }));
  };

  /** The request that carries a key: { path, headers }. */
  function carrying(row, key, p, headers = {}) {
    if (!key) return { path: p, headers }; // a router that needs none
    if (row.how === 'bearer') return { path: p, headers: { ...headers, authorization: `Bearer ${key}` } };
    if (row.how === 'header') return { path: p, headers: { ...headers, [row.field.toLowerCase()]: key } };
    const u = new URL(p, `https://${row.host}`);
    u.searchParams.set(row.field, key);
    return { path: u.pathname + u.search, headers };
  }

  /**
   * Save a key: { service, key }, or for a service not listed above { service: 'other', name, host, how, field, key }
   * and for a router { service: 'router', name, host: 'https://llm.example.com/v1', key? }.
   * A known service's key is tried first, and one it turns down isn't saved. One key a service; a new one takes its place.
   */
  const tried = new Map(); // email → when
  async function add(email, body) {
    const b = body && typeof body === 'object' ? body : {},
      e = who(email);
    const known = Object.hasOwn(SERVICES, String(b.service)) ? SERVICES[b.service] : null;
    const key = typeof b.key === 'string' ? b.key.trim() : '';
    const router = b.service === 'router';
    if (!known && !router && b.service !== 'other') return { status: 400, error: 'Choose a service.' };
    if (!key && !router) return { status: 400, error: 'Paste the key.' };
    if (router && /^http:/i.test(String(b.host ?? '').trim()))
      return {
        status: 400,
        error: 'The address has to start with https://, or your words and key would travel unprotected.',
      };
    if (key && (key.length < 8 || key.length > MAX_KEY || !/^[\x21-\x7e]+$/.test(key)))
      return { status: 400, error: 'That doesn’t look like an API key.' };
    if (known?.looks && !known.looks.test(key)) return { status: 400, error: known.wants };
    const row = known
      ? { name: known.name, host: known.host, how: known.how, field: known.field, base: known.base || '' }
      : router
        ? {
            name: String(b.name ?? '')
              .trim()
              .slice(0, 60),
            ...placeOf(b.host),
            how: 'bearer',
            field: '',
          }
        : {
            base: '',
            name: String(b.name ?? '')
              .trim()
              .slice(0, 60),
            host: String(b.host ?? '')
              .trim()
              .toLowerCase()
              .replace(/^https:\/\//, '')
              .replace(/\/.*$/, ''),
            how: String(b.how),
            field: b.how === 'bearer' ? '' : String(b.field ?? '').trim(),
          };
    if (!row.name) return { status: 400, error: 'Give it a name.' };
    if (!HOST.test(row.host) || /\.(local|localhost|internal|ts\.net)$/.test(row.host))
      return { status: 400, error: 'The address should look like api.example.com.' };
    if (row.base === null) return { status: 400, error: 'The address should look like https://llm.example.com/v1.' };
    if (!HOW.includes(row.how)) return { status: 400, error: 'Choose how the key is sent.' };
    if (row.how !== 'bearer' && (!FIELD.test(row.field) || (row.how === 'header' && KEPT_HEADERS.test(row.field))))
      return { status: 400, error: `Say which ${row.how === 'header' ? 'header' : 'parameter'} carries the key.` };
    const times = (tried.get(e) || []).filter((t) => t > now() - 3600e3);
    if (times.length >= TRIES) return { status: 429, error: 'That’s a lot of keys in an hour. Try again later.' };
    tried.set(e, [...times, now()]);
    let checked = false;
    if (known) {
      const r = await out({
        host: row.host,
        method: 'GET',
        ms: 10_000,
        ...carrying(row, key, known.check.path, known.check.headers),
      }).catch(() => null);
      if (r && (r.status === 401 || (r.status === 400 && /API_KEY_INVALID/.test(r.body))))
        return { status: 400, error: `${known.name} didn’t accept that key. Check that you copied all of it.` };
      if (r?.status === 403) return { status: 400, error: refused(known.name, r, key) };
      checked = r?.status === 200;
    } else if (router) {
      let inside = false;
      const r = await out({
        host: row.host,
        method: 'GET',
        ms: 10_000,
        ...carrying(row, key, `${row.base}/models`),
      }).catch((e) => {
        inside = /not a public address/.test(e?.message);
        return null;
      });
      if (inside)
        return { status: 400, error: 'That address is inside a private network, so Hetu’s server can’t reach it.' };
      if (r && (r.status === 401 || r.status === 403))
        return {
          status: 400,
          error: key
            ? `${row.name} didn’t accept that key. Check that you copied all of it.`
            : `${row.name} asks for a key.`,
        };
      checked = r?.status === 200;
    }
    const mine = q.all.all(e),
      same = mine.filter((r) =>
        known ? r.service === b.service : r.service === b.service && r.name.toLowerCase() === row.name.toLowerCase(),
      );
    if (!same.length && mine.length >= MAX_KEYS) return { status: 400, error: `${MAX_KEYS} keys is the most.` };
    // The cards that could use the old key keep the new one, unless it goes to another place.
    const old = same.find((r) => r.host === row.host),
      id = old?.id || `key-${crypto.randomBytes(6).toString('hex')}`;
    const full = { email: e, id, ...row };
    db.exec('BEGIN');
    try {
      for (const r of same) {
        q.drop.run(e, r.id);
        q.clearNo.run(e, r.id);
        if (r.id !== id) {
          q.refuseAll.run(e, r.id);
          gate?.keyGone(e, r.id);
        }
      }
      q.add.run(
        e,
        id,
        b.service,
        row.name,
        row.host,
        row.how,
        row.field,
        seal(full, key),
        key.length >= 20 ? key.slice(-4) : '',
        now(),
        row.base,
      );
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
    return { status: 200, id, checked };
  }

  function remove(email, id) {
    const e = who(email);
    if (!q.drop.run(e, String(id)).changes) return { status: 404, error: 'That key is already gone.' };
    q.refuseAll.run(e, String(id));
    q.clearNo.run(e, String(id));
    gate?.keyGone(e, String(id)); // the switch stays: a key saved here later has it too
    return { status: 200 };
  }

  /** Every key of someone who was cut off, and which cards could use them. */
  function forget(email) {
    const e = who(email);
    for (const r of q.all.all(e)) trail.tell({ do: 'key-removed', whom: e, key: r.id, why: 'cut-off' }, 'grant');
    for (const f of [q.dropAll, q.refuseThem, q.dropUse, q.dropNo]) f.run(e);
    gate?.forget(e);
  }

  /** For this server's own cards (ai.js): this person's key for a service, or '' when there is none. Never send it to a page.
   *  Throws when the trail can't be written: a key isn't used unseen. */
  const keyFor = (email, service, use) => take(email, { service }, use).key || '';
  /** The id of the key saved for a service, to count its use by, or ''. */
  const idFor = (email, service) => {
    const r = find(who(email), { service });
    return r && open(r) !== null ? r.id : '';
  };
  /** The host a key goes to, or '': also when it's only for reading GitHub, which no Key card stands for. */
  const hostOf = (email, id) => {
    const r = q.get.get(who(email), String(id));
    return r && r.service !== 'github' ? r.host : '';
  };
  /** Whether a text has one of this person's keys in it, so that it doesn't leave with a board (boardfile.js). */
  const inside = (email, text) =>
    q.all.all(who(email)).some((r) => {
      const key = open(r);
      return !!key && text.includes(key);
    });
  /** The routers a person saved, for their cards to choose from: [{ id, service, name, base, works }]. Never the key. */
  const routers = (email) =>
    q.all
      .all(who(email))
      .filter((r) => ROUTERS.includes(r.service))
      .map((r) => ({
        id: r.id,
        service: r.service,
        name: r.name,
        base: `https://${r.host}${r.base}`,
        works: open(r) !== null,
      }));
  /** One of them for this server's own request: { service, name, base: its address, key }, or null. The key goes only to that address. */
  function router(email, id, use) {
    if (!ROUTERS.includes(find(who(email), { id })?.service)) return null;
    const { row: r, key = null } = take(email, { id }, use);
    if (key === null) return null;
    return { service: r.service, name: r.name, base: `https://${r.host}${r.base}`, key };
  }
  const has = (email, service) => q.all.all(who(email)).some((r) => r.service === service && open(r) !== null);

  // ---------- cards of Fran's own making ----------
  /** Let a card use a key. stamp stands for the card's code as Fran saw it (a hash): other code has to ask again. */
  function allow(email, id, card, { title, stamp } = {}) {
    const e = who(email),
      row = q.get.get(e, id);
    if (!row) return { status: 404, error: 'That key is gone.' };
    if (row.service === 'github')
      return { status: 403, error: 'Only Repo and Source cards read GitHub with your token.' };
    if (!CARD.test(card) || typeof stamp !== 'string' || !/^[\w-]{8,100}$/.test(stamp))
      return { status: 400, error: 'That isn’t a card.' };
    if (gate?.corded(e, id, card))
      return { status: 409, error: 'That key is plugged in here. Press Allow on its Key card.' };
    q.allow.run(
      e,
      id,
      card,
      String(title ?? '')
        .trim()
        .slice(0, 100) || 'A card',
      stamp,
      now(),
    );
    return { status: 200 };
  }
  gate?.onYes((e, id, card) => q.refuse.run(e, id, card));
  function refuse(email, id, card) {
    q.refuse.run(who(email), id, card);
    return { status: 200 };
  }

  /** A yes ends when its card leaves the boards, and doesn't come back with it. cards(): the ids on this person's boards. */
  function swept(email, cards) {
    const e = who(email),
      rows = q.yeses.all(e);
    if (!rows.length) return;
    const on = cards();
    for (const r of rows) if (!on.has(r.card)) q.refuse.run(e, r.key, r.card);
  }

  /** Every yes of these cards ends, also those a Key card's cord carries. */
  function refuseAll(email, cards) {
    const e = who(email);
    for (const r of q.yeses.all(e)) if (cards.includes(r.card)) q.refuse.run(e, r.key, r.card);
    gate?.refuseAll(e, cards);
  }

  const sent = new Map(); // "email key" → times, for the limits
  function overLimit(at) {
    const times = (sent.get(at) || []).filter((t) => t > now() - 24 * 3600e3);
    sent.set(at, times);
    if (times.length >= PER_DAY) return `That’s ${PER_DAY} requests in 24 hours, the most Hetu will send with one key.`;
    if (times.filter((t) => t > now() - 60e3).length >= PER_MINUTE)
      return `That’s ${PER_MINUTE} requests in a minute. Wait a moment.`;
    times.push(now());
    return '';
  }

  /** Whether a yes counts for the card's code as it is now. */
  const holds = (e, card, yes) => !!yes?.stamp && (!stampOf || stampOf(e, card) === yes.stamp);
  /** The yeses that count: [{ key, name, host, card, stamp, at }]. */
  const yeses = (email) =>
    q.all.all(who(email)).flatMap((r) =>
      q.cards
        .all(r.email, r.id)
        .filter((c) => holds(r.email, c.card, c))
        .map((c) => ({ key: r.id, name: r.name, host: r.host, card: c.card, stamp: c.stamp, at: c.at })),
    );
  /** Send a card's request with a key it was allowed: { card, stamp, method, path, headers, body }. Answers { status, reply: { status, type, body, base64? } }. */
  async function send(email, id, body) {
    const b = body && typeof body === 'object' ? body : {},
      e = who(email),
      card = String(b.card),
      NOT = 'This card hasn’t been allowed to use that key.';
    const { no, plugged, row } = ask(e, { id }, { card });
    if (!row) return { status: 403, error: NOT };
    if (no) return { status: 403, error: no };
    if (closed(e, row.host)) return { status: 403, error: `${row.host} is blocked in Settings, under Sites.` };
    const shut = way.no(e, row.host, card);
    if (shut) return { status: 403, error: shut };
    // A cord carries its own yes, for the code as it is now (keycards.js). Without one the card needs the yes from allow().
    const grant = plugged ? { stamp: stampOf?.(e, card) } : q.card.get(e, id, card);
    if (!holds(e, card, grant) || grant.stamp !== b.stamp) return { status: 403, error: NOT };
    const x = readRequest(b, row.host, [row.field.toLowerCase()]);
    if (x.error) return x;
    const { method, path: p, headers, data } = x;
    const over = overLimit(`${e} ${id}`);
    if (over) return { status: 429, error: over };
    const began = now(),
      {
        no: late,
        key = null,
        entry,
      } = take(e, { id }, { card }, { phase: 'begin', version: grant.stamp.slice(0, 16), method });
    if (late) return { status: 403, error: late };
    if (key === null) return { status: 409, error: `Add the ${row.name} key again in Settings.` };
    let r;
    try {
      r = await out({ host: row.host, method, body: data, ...carrying(row, key, p, headers) });
    } catch (err) {
      counted(e, id, { card, failed: 1 });
      trail.tell({ id: entry, do: 'key', phase: 'end', ended: 'unreachable', ms: now() - began });
      console.error('api key request:', row.host, err.code || err.name);
      return { status: 502, error: `${row.name} can’t be reached just now.` };
    }
    trail.tell({
      id: entry,
      do: 'key',
      phase: 'end',
      ended: r.status < 400 ? 'done' : 'failed',
      status: r.status,
      ms: now() - began,
    });
    const claude = row.host === SERVICES.anthropic.host,
      uses = claude ? usesIn(r.type, r.body) : [];
    counted(e, id, { card, uses, failed: r.status >= 400 ? 1 : 0, refused: r.status === 401 });
    if (spent && claude)
      try {
        spent(e, card, { uses, failed: r.status >= 400 && p.split('?')[0] === '/v1/messages' ? 1 : 0 });
      } catch (err) {
        console.error('usage:', err);
      } // the card still gets its answer
    if (
      (stampOf && stampOf(e, card) !== grant.stamp) ||
      (plugged ? !!ask(e, { id }, { card }).no : q.card.get(e, id, card)?.stamp !== grant.stamp)
    )
      return { status: 403, error: 'That was taken back while it was asking.' };
    // Some services repeat a request back. The key doesn't go out that way either, plain or as it was in the address.
    const text = /^text\/|json|xml|javascript|urlencoded/i.test(r.type) || !r.type;
    let raw = r.body.toString(text ? 'utf8' : 'latin1');
    const forms = !key
      ? []
      : new Set([
          key,
          encodeURIComponent(key),
          new URLSearchParams({ k: key }).toString().slice(2),
          JSON.stringify(key).slice(1, -1),
          Buffer.from(key).toString('base64'),
        ]);
    for (const f of forms) raw = raw.replaceAll(f, '[key]');
    return {
      status: 200,
      reply: {
        status: r.status,
        type: r.type,
        body: text ? raw : Buffer.from(raw, 'latin1').toString('base64'),
        ...(text ? {} : { base64: true }),
      },
    };
  }

  const { forHost, lend } = lentOut({
    all: (email) => q.all.all(who(email)),
    who,
    open,
    take,
    carrying,
    overLimit,
    counted,
  }); // for API call cards
  return {
    forHost,
    lend,
    list,
    yeses,
    swept,
    leftOnly,
    add,
    remove,
    forget,
    keyFor,
    take,
    whyNot,
    counted,
    idFor,
    hostOf,
    placeOf: (email, id) => {
      const r = q.get.get(who(email), String(id));
      return r && r.service !== 'github' ? switchOf(r) : '';
    },
    has,
    routers,
    router,
    inside,
    allow,
    refuse,
    refuseAll,
    send,
  };
}

/**
 * The keys as this server's own cards ask for them (ai.js), with the one in .env behind the same rules: { keyFor, whyNot, keysNow, counted,
 * routers }. keys may be null, when their secret can't be read. spare(email, service): the key in .env, for whom it stands in; its use is
 * written down here, the others' in take().
 * may(email): whether this person may still sign in; mayAsk(email, router): and use that router.
 */
export function waysOut({ keys, gate, spare, may, mayAsk, trail = NO_TRAIL }) {
  const lent = (email, service, use) => {
    const key = spare(email, service);
    if (key)
      trail.act({
        do: 'key',
        who: String(email).toLowerCase(),
        key: 'env',
        service,
        ...(use?.card ? { card: String(use.card) } : {}),
      });
    return key;
  };
  const whyNot = (email, want, use, seen) =>
    keys
      ? keys.whyNot(email, want, use, seen)
      : gate.refusal(email, use, { service: want.service || '', place: want.service || '', id: '' }, seen);
  return {
    whyNot,
    keysNow: gate.look,
    keyFor: (email, service, use) =>
      whyNot(email, { service }, use)
        ? ''
        : (may(email) && keys?.keyFor(email, service, use)) || lent(email, service, use),
    counted: (email, want, what) => {
      const id = want.id || keys?.idFor(email, want.service);
      if (id) keys.counted(email, id, what);
    },
    routers: keys && {
      list: (email) => keys.routers(email).filter((r) => mayAsk(email, r)),
      get: (email, id, use) =>
        mayAsk(
          email,
          keys.routers(email).find((r) => r.id === id),
        )
          ? keys.router(email, id, use)
          : null,
    },
  };
}
