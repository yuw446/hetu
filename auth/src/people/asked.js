// What a connected AI asked for that lets someone in: an invitation, or letting someone back in after a cut-off. Nothing happens until
// Fran presses for it, on the desk or on /account, and passes a fresh check (check.js). No agent's tool answers one.
//
// - One for each person and app. Asking again changes nothing, so what they read can't change under their finger.
// - The address must be plain ASCII, so that no letter in it only looks like another.
// - At most 10 wait, each for 3 days. Pausing or disconnecting the AI, or cutting the person off, takes them away.
// - A no lasts a day, for every AI. After three in a row, that AI can't ask again until Fran lets it.
import crypto from 'node:crypto';
import { NO_TRAIL } from '../system/trail.js';

const LASTS = 3 * 24 * 3600_000,
  MOST = 10,
  DAY = 24 * 3600_000,
  ROW = 3,
  PLAIN = /^[\x21-\x7e]{3,254}$/;

/**
 * can(kind, f): whether it could be done now: { ok, why }. there(email, conn): whether that connection is still there.
 * paused(email, conn): whether they paused it. told(email): what waits for them changed. where: the page that shows them all.
 */
export function makeAsked({
  db,
  can,
  there = () => true,
  paused = () => false,
  told = () => {},
  trail = NO_TRAIL,
  where = '/account',
  now = Date.now,
}) {
  db.exec(`CREATE TABLE IF NOT EXISTS asked (id TEXT PRIMARY KEY, who TEXT NOT NULL, kind TEXT NOT NULL, email TEXT NOT NULL, app TEXT NOT NULL,
    may_invite INTEGER NOT NULL, conn TEXT NOT NULL, at INTEGER NOT NULL, UNIQUE (kind, email, app));
    CREATE TABLE IF NOT EXISTS asked_no (who TEXT NOT NULL, kind TEXT NOT NULL, email TEXT NOT NULL, app TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (who, kind, email, app));
    CREATE TABLE IF NOT EXISTS asked_row (who TEXT NOT NULL, conn TEXT NOT NULL, n INTEGER NOT NULL, PRIMARY KEY (who, conn))`);
  const q = {
    all: db.prepare('SELECT * FROM asked WHERE at > ? ORDER BY at'),
    old: db.prepare('DELETE FROM asked WHERE at <= ?'),
    add: db.prepare(
      'INSERT INTO asked (id, who, kind, email, app, may_invite, conn, at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
    ),
    drop: db.prepare('DELETE FROM asked WHERE id = ?'),
    no: db.prepare('INSERT OR REPLACE INTO asked_no (who, kind, email, app, at) VALUES (?, ?, ?, ?, ?)'),
    said: db.prepare('SELECT 1 FROM asked_no WHERE who = ? AND kind = ? AND email = ? AND app = ? AND at > ?'),
    oldNo: db.prepare('DELETE FROM asked_no WHERE at <= ?'),
    count: db.prepare(
      'INSERT INTO asked_row (who, conn, n) VALUES (?, ?, 1) ON CONFLICT(who, conn) DO UPDATE SET n = n + 1',
    ),
    again: db.prepare('DELETE FROM asked_row WHERE who = ? AND conn = ?'),
    rows: db.prepare('SELECT conn FROM asked_row WHERE who = ? AND n >= ?'),
  };
  /** Theirs, oldest first: { id, kind: 'invite' | 'unblock', email, app, may, conn, at }. One whose AI is gone isn't shown, and can't be answered. */
  const list = (who) =>
    q.all
      .all(now() - LASTS)
      .filter((r) => r.who === who && (!r.conn.startsWith('c-') || there(who, r.conn)))
      .map((r) => ({
        id: r.id,
        kind: r.kind,
        email: r.email,
        app: r.app,
        may: !!r.may_invite,
        conn: r.conn,
        at: r.at,
      }));
  /** The AIs that can't ask any more, since they said no three times in a row. */
  const quiet = (who) =>
    q.rows
      .all(who, ROW)
      .map((r) => r.conn)
      .filter((conn) => !conn.startsWith('c-') || there(who, conn));
  const get = (who, id) => list(who).find((r) => r.id === id) || null;
  function drop(rows) {
    for (const r of rows) q.drop.run(r.id);
    for (const who of new Set(rows.map((r) => r.who))) told(who);
  }

  /** An AI asks. f: { email, app, can_invite }. conn: its connection, or '' when that isn't known. */
  function ask(who, kind, f, conn = '') {
    if (!who) return { status: 401, message: 'OWNER_EMAILS is empty, so there’s nobody to ask.' };
    const email = String(f.email ?? '')
        .trim()
        .toLowerCase(),
      app =
        kind === 'invite'
          ? String(f.app ?? '')
              .trim()
              .toLowerCase()
          : '',
      may = f.can_invite === '1';
    if (!PLAIN.test(email))
      return { status: 400, message: 'That doesn’t look like an email address. It has to be in plain letters.' };
    if (paused(who, conn)) return { status: 403, message: 'Fran paused this connection, so it can’t ask.' };
    if (quiet(who).includes(conn))
      return {
        status: 403,
        message: `Fran said no ${ROW} times in a row, so this connection can’t ask to let anyone in until Fran allows it again.`,
      };
    if (q.said.get(who, kind, email, app, now() - DAY))
      return {
        status: 403,
        message: 'Fran said no to this. Don’t ask again unless Fran brings it up. It can’t be asked again for a day.',
      };
    const ok = can(kind, { email, app });
    if (!ok.ok) return { status: 400, message: ok.why };
    const mine = list(who);
    // Those that ran out, or whose AI is gone, make room.
    q.old.run(now() - LASTS);
    q.oldNo.run(now() - DAY);
    drop(q.all.all(0).filter((r) => r.who === who && !mine.some((m) => m.id === r.id)));
    const how = `Fran says yes or no on the desk, or at ${where}, within 3 days. No tool can answer for Fran.`;
    const had = mine.find((r) => r.kind === kind && r.email === email && r.app === app);
    if (had)
      return {
        status: 200,
        waiting: true,
        message: `This waits for Fran already${had.may === may ? '' : `, ${had.may ? 'with' : 'without'} letting them invite others, and that wasn’t changed`}. ${how}`,
      };
    if (mine.length >= MOST)
      return {
        status: 429,
        message: `${MOST} of these wait for Fran already. Some have to be answered first, on the desk or at ${where}.`,
      };
    const id = crypto.randomBytes(18).toString('base64url');
    trail.act({ do: 'asked-to-let-in', who, conn: conn || undefined, kind, whom: email, app, may }, 'grant');
    q.add.run(id, who, kind, email, app, may ? 1 : 0, conn, now());
    told(who);
    return {
      status: 200,
      waiting: true,
      message: `Nothing has changed yet: ${kind === 'invite' ? `inviting ${email} to ${app}` : `letting ${email} back in`} waits for Fran. ${how}`,
    };
  }
  /** Their no. It needs no check, and it's kept. */
  function refuse(who, id) {
    const r = get(who, id);
    if (!r) return false;
    trail.tell({ do: 'not-let-in', who, conn: r.conn || undefined, kind: r.kind, whom: r.email, app: r.app }, 'grant');
    q.no.run(who, r.kind, r.email, r.app, now());
    q.count.run(who, r.conn);
    drop([{ ...r, who }]);
    return true;
  }
  /** Their yes: it's being done. */
  const taken = (who, id) => {
    q.again.run(who, get(who, id)?.conn ?? '');
    drop([{ id, who }]);
  };
  /** They let an AI ask again. */
  function hear(who, conn) {
    if (!quiet(who).includes(conn)) return false;
    trail.tell({ do: 'may-ask-again', who, conn: conn || undefined }, 'grant');
    q.again.run(who, conn);
    told(who);
    return true;
  }
  /** The AI was paused. */
  const stopFor = (who, conn) => drop(q.all.all(0).filter((r) => r.who === who && r.conn === conn));
  /** Someone was cut off: from everything, or from these apps. */
  const forget = (email, apps = null) =>
    drop(q.all.all(0).filter((r) => r.email === email && (!apps || apps.includes(r.app))));
  return { ask, list, quiet, get, refuse, hear, taken, stopFor, forget };
}
