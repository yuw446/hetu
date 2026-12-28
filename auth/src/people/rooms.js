// Programs that show someone's desk outside a browser: Hetu Room (../client-room), which stands a board's cards in a 3D room. Google
// doesn't allow its sign-in in a program's own window, so the person's normal browser does that, and hands back to the program:
//
//   1. The program makes a secret and a `state`, listens on 127.0.0.1, and opens /app/allow in the browser with its port, the state and
//      the secret's SHA-256.
//   2. There the person passes a fresh check (the step 'app', check.js), bound to exactly those three, and presses Allow.
//   3. The browser goes back to http://127.0.0.1:<port>/back with a code, which the program trades once, with its secret, for its pass.
//
// A pass isn't a session. It has a table and a cookie of its own, and nothing that asks for a session (core.js) knows it: only what server.js
// lets it reach, which is the desk. It never passes a fresh check, so with it nobody and nothing can be let in. For owners only.
import crypto from 'node:crypto';
import { NO_TRAIL } from '../system/trail.js';

const DAY = 24 * 3600_000,
  LASTS = 30 * DAY,
  IDLE = 14 * DAY,
  CODE = 60_000,
  ASK = 10 * 60_000,
  MOST = 5,
  WRONG = 10,
  LOOK = 20_000;
const HASH = /^[A-Za-z0-9_-]{43}$/; // 32 bytes, and a SHA-256, are both 43 characters
const sha = (s) => crypto.createHash('sha256').update(String(s)).digest('base64url');
const line = (s, n) =>
  String(s ?? '')
    .replace(/[^\x20-\x7e]/g, '')
    .trim()
    .slice(0, n);

/** base: this service's address. may(email): whether this person may have one now, asked at every request. told(email, row): one was let in. */
export function makeRooms({ db, base, may, trail = NO_TRAIL, told = () => {}, over = () => {}, now = Date.now }) {
  const COOKIE = String(base).startsWith('https://') ? '__Host-hetu_app' : 'hetu_app';
  db.exec(`CREATE TABLE IF NOT EXISTS app_passes (id TEXT PRIMARY KEY, email TEXT NOT NULL, hash TEXT NOT NULL UNIQUE, system TEXT NOT NULL, version TEXT NOT NULL,
    ip TEXT NOT NULL, at INTEGER NOT NULL, used_at INTEGER NOT NULL)`);
  const q = {
    add: db.prepare(
      'INSERT INTO app_passes (id, email, hash, system, version, ip, at, used_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
    ),
    by: db.prepare('SELECT * FROM app_passes WHERE hash = ? AND at > ? AND used_at > ?'),
    all: db.prepare('SELECT * FROM app_passes WHERE email = ? AND at > ? AND used_at > ? ORDER BY at DESC, rowid DESC'),
    used: db.prepare('UPDATE app_passes SET used_at = ? WHERE id = ?'),
    drop: db.prepare('DELETE FROM app_passes WHERE id = ? AND email = ?'),
    clean: db.prepare('DELETE FROM app_passes WHERE at <= ? OR used_at <= ?'),
  };
  const asks = new Map(); // the Allow button's id → { email, session, ask, checked, until }
  const codes = new Map(); // a code's hash → { email, hash, checked, until }
  const wrong = new Map(); // address → when its refused trades were
  const lines = new Map(); // an answer that's still going → the request it's for
  const tidy = () => {
    for (const m of [asks, codes]) for (const [k, x] of m) if (x.until <= now()) m.delete(k);
    for (const [k, all] of wrong) if (all.at(-1) <= now() - 60_000) wrong.delete(k);
  };
  const since = () => [now() - LASTS, now() - IDLE];

  // ---------- letting one in ----------
  /** What a program asks with: { port, state, hash }, or null. Everything else on the page, its own name too, is Hetu's word. */
  function read(f) {
    const port = /^[1-9]\d{3,4}$/.test(f?.port) ? Number(f.port) : 0;
    return port >= 1024 && port <= 65535 && HASH.test(f.state) && HASH.test(f.hash)
      ? { port, state: String(f.state), hash: String(f.hash) }
      : null;
  }
  /** Names this one request, so that a check for it counts for no other. */
  const nameOf = (a) => sha(JSON.stringify([a.port, a.state, a.hash]));
  /** The Allow button's id, once they passed the check for this request. s: their session. It's kept here, so the page can't change what is allowed. */
  function offer(s, ask, checked) {
    tidy();
    const id = crypto.randomBytes(32).toString('base64url');
    asks.set(id, { email: s.email, session: s.id, ask, checked, until: now() + ASK });
    return id;
  }
  /** Allow or Cancel was pressed: where the browser goes, which is always this computer, or null when that isn't waiting. */
  function answer(s, id, yes) {
    tidy();
    const x = asks.get(String(id ?? ''));
    if (!x || !s || x.email !== s.email || x.session !== s.id || !may(x.email)) return null;
    asks.delete(id);
    const back = (more) =>
      `http://127.0.0.1:${x.ask.port}/back?${new URLSearchParams({ ...more, state: x.ask.state })}`;
    if (!yes) return back({ no: '1' });
    const code = crypto.randomBytes(32).toString('base64url');
    codes.set(sha(code), { email: x.email, hash: x.ask.hash, checked: x.checked, until: now() + CODE });
    return back({ code });
  }
  /** The program's half: the code and its secret, for a pass. The code is used up by any try. */
  function trade(b, ip) {
    tidy();
    const bad = (wrong.get(ip) || []).filter((t) => t > now() - 60_000);
    if (bad.length >= WRONG) return { status: 429, error: 'Too many tries. Wait a minute.' };
    const k = sha(b?.code ?? ''),
      c = codes.get(k);
    codes.delete(k);
    if (!c || !HASH.test(b.secret) || sha(b.secret) !== c.hash || !may(c.email)) {
      wrong.set(ip, [...bad, now()]);
      trail.refused('app', { ip });
      return { status: 403, error: 'That sign-in is over. Start again.' };
    }
    const pass = `hetu_app_${crypto.randomBytes(32).toString('base64url')}`,
      row = {
        id: `app-${crypto.randomBytes(4).toString('hex')}`,
        email: c.email,
        system: line(b.system, 40),
        version: line(b.version, 20),
        ip: line(ip, 45),
        at: now(),
      };
    // Written down first: what isn't in the log isn't let in.
    trail.act({ do: 'app-on', who: c.email, app: row.id, checked: c.checked, place: { ip } }, 'grant');
    q.clean.run(...since());
    q.add.run(row.id, row.email, sha(pass), row.system, row.version, row.ip, row.at, row.at);
    for (const old of q.all.all(row.email, ...since()).slice(MOST)) end(row.email, old.id, 'room');
    told(row.email, row);
    return { status: 200, pass, cookie: COOKIE, until: row.at + LASTS };
  }

  // ---------- using it ----------
  const passIn = (req) =>
    String(req.headers.cookie || '')
      .split(';')
      .map((x) => x.trim())
      .find((x) => x.startsWith(`${COOKIE}=`))
      ?.slice(COOKIE.length + 1) || '';
  const byPass = (pass) => (/^hetu_app_[\w-]{43}$/.test(pass) ? q.by.get(sha(pass), ...since()) : null);
  /** The pass this request came with: { id, email }, or null. Only for what server.js lets one reach. */
  function of(req) {
    const r = byPass(passIn(req));
    if (!r || !may(r.email)) return null;
    if (now() - r.used_at > 60_000) q.used.run(now(), r.id);
    return { id: r.id, email: r.email };
  }
  /** An answer may be held open for hours. It's asked again whether its pass still counts, and cut off when it doesn't. */
  function hold(req, res) {
    lines.set(res, req);
    res.on('close', () => lines.delete(res));
  }
  const look = () => {
    for (const [res, req] of lines)
      if (!of(req)) {
        lines.delete(res);
        res.destroy();
      }
  };
  setInterval(look, LOOK).unref();

  // ---------- ending it ----------
  const list = (email) =>
    q.all
      .all(email, ...since())
      .map((r) => ({ id: r.id, system: r.system, version: r.version, ip: r.ip, at: r.at, usedAt: r.used_at }));
  /** why: 'removed' in Settings, 'signed-out' there, or 'room' for a newer one. It's taken away whatever the log says. */
  function end(email, id, why = 'removed') {
    if (!Number(q.drop.run(String(id), email).changes)) return { status: 404, error: 'That app is gone already.' };
    trail.tell({ do: 'app-off', who: email, app: id, why }, 'grant');
    look();
    over();
    return { status: 200, apps: list(email) };
  }
  /** Signed out in the program itself, which shows its pass. */
  function signOut(pass) {
    const r = byPass(String(pass ?? ''));
    if (r) end(r.email, r.id, 'signed-out');
    return { status: 200, ended: true };
  }
  /** Every one of theirs: signed out everywhere, or cut off. */
  function endAll(email, why = 'everywhere') {
    for (const r of q.all.all(email, 0, 0)) end(email, r.id, why);
    for (const m of [asks, codes]) for (const [k, x] of m) if (x.email === email) m.delete(k);
  }
  return { COOKIE, read, nameOf, offer, answer, trade, of, hold, list, end, signOut, endAll, may };
}
