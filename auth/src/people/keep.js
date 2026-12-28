// "Keep this browser in Work": a sign-in that opens nothing of Personal, for a computer that others may see or use.
//
// The limit is the session's own, kept here, and set before anything of Work is shown. Signing in again gives a new session, so the browser also has a
// mark, a cookie that only this address gets, and a session that begins in a marked browser is limited from its first moment. Whoever clears the
// browser's cookies and can sign in to the same Google account gets round it: it guards against what's left open, not against them.
//
// What isn't written for a kept session is closed to it. Everything asks sessionOf or sessionEmail (core.js), and those answer as if nobody were signed
// in. Only what Work needs asks for the person all the same (anySession), and it gets Work's space from profiles.js or nothing, never Personal's.
//
// A passkey opens Personal for an hour (visit), or ends the limit (free). Each takes a check for just that, used once.
import crypto from 'node:crypto';

export const VISIT = 60 * 60_000;
const LASTS = 400 * 24 * 60 * 60_000; // ms a browser keeps the mark, the most there is. Opening Work gives it again

const sha = (s) => crypto.createHash('sha256').update(s).digest('base64url');

/** keptPage(req): what a browser that's kept in Work gets for an address that's only for Personal, or null for another browser. any, session: the session it
 *  carries, and the one whose person may see what's theirs. */
export const pageOfKept =
  ({ any, session, inside, page }) =>
  (req) => {
    if (!any(req) || session(req)) return null;
    const why = inside(req)
      ? 'What you asked for is in Personal, so it isn’t opened here. Open Personal in the Hetu menu with your passkey, or use another browser.</p><p><a href="/">Back to the desk</a>'
      : 'Hetu has no Work for you now, so there’s nothing to open here. Use another browser, or clear what this one keeps for Hetu and sign in again.';
    return {
      status: 403,
      page: page(
        'Kept in Work',
        `<h1>This browser is kept in Work</h1><p>${why}</p><form method="post" action="/logout"><button>Sign out</button></form>`,
      ),
    };
  };

/** ids(req): the sessions whose cookies this request has, as they're kept. secure: whether this address is https. */
export function makeKeep({ db, ids, secure = false, now = Date.now }) {
  db.exec(`CREATE TABLE IF NOT EXISTS kept_browsers (mark TEXT NOT NULL, person TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (mark, person));
    CREATE TABLE IF NOT EXISTS kept_sessions (session TEXT PRIMARY KEY, until INTEGER NOT NULL DEFAULT 0);`);
  const q = {
    of: db.prepare('SELECT until FROM kept_sessions WHERE session = ?'),
    set: db.prepare('INSERT OR REPLACE INTO kept_sessions (session, until) VALUES (?, ?)'),
    drop: db.prepare('DELETE FROM kept_sessions WHERE session = ?'),
    clean: db.prepare('DELETE FROM kept_sessions WHERE session NOT IN (SELECT id_hash FROM sessions)'),
    marked: db.prepare('SELECT 1 FROM kept_browsers WHERE mark = ? AND person = ?'),
    mark: db.prepare('INSERT OR REPLACE INTO kept_browsers (mark, person, at) VALUES (?, ?, ?)'),
    unmark: db.prepare('DELETE FROM kept_browsers WHERE mark = ? AND person = ?'),
    old: db.prepare('DELETE FROM kept_browsers WHERE at < ?'),
  };
  const NAME = secure ? '__Host-hetu_keep' : 'hetu_keep';
  const marks = (req) =>
    String(req?.headers.cookie || '')
      .split(';')
      .map((x) => x.trim())
      .filter((x) => x.startsWith(`${NAME}=`))
      .map((x) => x.slice(NAME.length + 1))
      .filter((x) => /^[\w-]{43}$/.test(x));
  const cookie = (token) =>
    `${NAME}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${LASTS / 1000}${secure ? '; Secure' : ''}`;

  // What a session has asked and not been answered yet, streams above all: they'd go on telling what's closed by now.
  const live = new Map();
  /** This answer is on its way to the session, until it's done. */
  function during(session, res) {
    const all = live.get(session) || new Set();
    live.set(session, all.add(res));
    res.once('close', () => {
      all.delete(res);
      if (!all.size && live.get(session) === all) live.delete(session);
    });
  }
  const cut = (session, but) => {
    for (const res of live.get(session) || []) if (res !== but) res.destroy();
  };

  /** Whether this session belongs to a kept browser, also while Personal is open in it. */
  const kept = (s) => !!q.of.get(s.id);
  /** Whether Personal is closed to it now. */
  const holds = (s) => {
    const row = q.of.get(s.id);
    return !!row && row.until <= now();
  };
  /** How many more ms Personal is open in a kept browser. */
  const left = (s) => Math.max(0, (q.of.get(s.id)?.until ?? 0) - now());
  /** A session began. In a marked browser it's limited at once. */
  function began(req, s) {
    if (marks(req).some((m) => q.marked.get(sha(m), s.email))) q.set.run(s.id, 0);
  }
  /** Keep the browser of this request in Work: its sessions, and those that begin in it later. Answers its cookie. */
  function keep(req, s, res) {
    q.clean.run();
    q.old.run(now() - LASTS);
    const token = marks(req)[0] || crypto.randomBytes(32).toString('base64url');
    q.mark.run(sha(token), s.email, now());
    for (const id of new Set([s.id, ...ids(req)])) {
      q.set.run(id, 0);
      cut(id, res);
    }
    return cookie(token);
  }
  /** Work was opened in a kept browser: its mark lasts from now on again. The cookie, or '' where there's none. */
  function again(req, s) {
    const token = kept(s) && marks(req).find((m) => q.marked.get(sha(m), s.email));
    if (!token) return '';
    q.mark.run(sha(token), s.email, now());
    return cookie(token);
  }
  /** Personal opens in it for an hour. */
  function visit(s) {
    q.set.run(s.id, now() + VISIT);
    setTimeout(() => holds(s) && cut(s.id), VISIT + 1000).unref();
  }
  /** Personal closes again, before the hour is over. */
  function close(s, res) {
    if (!kept(s)) return;
    q.set.run(s.id, 0);
    cut(s.id, res);
  }
  /** Whether an hour in Personal ran out by itself since this was last asked. Its page then has things of Personal to clear away. */
  function over(s) {
    const row = q.of.get(s.id);
    if (!row?.until || row.until > now()) return false;
    q.set.run(s.id, 0);
    return true;
  }
  /** It's no longer kept in Work. */
  function free(req, s) {
    for (const m of marks(req)) q.unmark.run(sha(m), s.email);
    q.drop.run(s.id);
  }
  return { kept, holds, left, began, keep, again, visit, close, over, free, during };
}
