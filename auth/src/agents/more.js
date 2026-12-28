// What agents may do so many times a day: make boards, and send feedback. Past that, the agent's call is kept as one question, which waits on
// the desk in that AI's row (desk/agents/ais.js) until Fran allows a few more or says no. No agent's tool answers one.
//
// - One question for each kind of limit, whichever agents run into it, since they share the limit. Asking again changes nothing, so what they
//   read can't change under their finger.
// - Yes allows MORE more, for 24 hours, for all agents. The place the desk has for boards stays as it is, and so does everything else.
// - No lasts an hour, so one pressed by mistake doesn't hold up a day's work.
// - A question goes by itself after a day, once the limit has room again, and when its AI is paused or disconnected.
// - It needs no fresh check (check.js): it lets nobody in, and whoever could press it can make boards on the desk without any limit.
import crypto from 'node:crypto';
import { NO_TRAIL } from '../system/trail.js';
import { plain } from './live.js';

export const MORE = 5;
const DAY = 24 * 3600_000,
  NO_FOR = 3600_000;
const CONN = /^c-[0-9a-f]{16}$/; // the others ('old', 'legacy', 'token') may have no row on the desk after a restart, so a question of theirs would show nowhere
/** what: the thing that's counted. its(args): which one the agent wanted, for the question, which puts it in quotation marks: so it has none itself. */
const KINDS = {
  boards: {
    what: 'boards',
    does: 'make',
    did: 'made',
    its: (a) => plain(plain(a?.name, 60).replace(/["“”„‟«»]/g, ' '), 60),
  },
  tickets: { what: 'feedback tickets', does: 'send', did: 'sent', its: () => '' },
};

/**
 * there(email, conn): whether that connection is still there. paused(email, conn): whether they paused it. told(email): what waits for their
 * changed. used(email, kind): { n, most, full }: how many were made in 24 hours, the most without any more, and whether the next one would be refused for that.
 */
export function makeMore({
  db,
  used,
  there = () => true,
  paused = () => false,
  told = () => {},
  trail = NO_TRAIL,
  now = Date.now,
}) {
  db.exec(`CREATE TABLE IF NOT EXISTS more_asked (who TEXT NOT NULL, kind TEXT NOT NULL, id TEXT NOT NULL, conn TEXT NOT NULL, its TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (who, kind));
    CREATE TABLE IF NOT EXISTS more_given (who TEXT NOT NULL, kind TEXT NOT NULL, n INTEGER NOT NULL, at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS more_no (who TEXT NOT NULL, kind TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (who, kind))`);
  const q = {
    all: db.prepare('SELECT * FROM more_asked WHERE who = ? ORDER BY at'),
    ask: db.prepare('INSERT OR REPLACE INTO more_asked (who, kind, id, conn, its, at) VALUES (?, ?, ?, ?, ?, ?)'),
    drop: db.prepare('DELETE FROM more_asked WHERE who = ? AND id = ?'),
    dropOf: db.prepare('DELETE FROM more_asked WHERE who = ? AND conn = ?'),
    give: db.prepare('INSERT INTO more_given (who, kind, n, at) VALUES (?, ?, ?, ?)'),
    given: db.prepare('SELECT COALESCE(SUM(n), 0) AS n FROM more_given WHERE who = ? AND kind = ? AND at > ?'),
    old: db.prepare('DELETE FROM more_given WHERE at <= ?'),
    gave: db.prepare(
      'SELECT kind, SUM(n) AS n, at FROM more_given WHERE who = ? AND at > ? GROUP BY kind, at ORDER BY at',
    ),
    back: db.prepare('DELETE FROM more_given WHERE who = ? AND kind = ? AND at = ?'),
    no: db.prepare('INSERT OR REPLACE INTO more_no (who, kind, at) VALUES (?, ?, ?)'),
    said: db.prepare('SELECT 1 FROM more_no WHERE who = ? AND kind = ? AND at > ?'),
  };
  const low = (email) => String(email).toLowerCase();
  /** How many more than usual are allowed now. */
  const extra = (email, kind) => q.given.get(low(email), kind, now() - DAY).n;
  /** The yeses that make up extra(), each with when it ends, for the list of what's allowed (allowed.js). */
  const gave = (email) =>
    q.gave.all(low(email), now() - DAY).map((r) => ({ ...r, what: KINDS[r.kind].what, until: r.at + DAY }));
  /** They take one of them back. What was made with it stays. */
  function takeBack(email, kind, at) {
    if (q.back.run(low(email), kind, at).changes)
      trail.tell({ do: 'more-ended', who: low(email), kind, why: 'person' }, 'grant');
    told(low(email));
  }
  const here = (who, conn) => CONN.test(conn) && there(who, conn) && !paused(who, conn);
  /** What waits for them, oldest first: { id, kind, conn, its, n, more }. */
  const list = (email) =>
    q.all
      .all(low(email))
      .filter((r) => r.at > now() - DAY && here(r.who, r.conn) && used(r.who, r.kind).full)
      .map((r) => ({ id: r.id, kind: r.kind, conn: r.conn, its: r.its, n: used(r.who, r.kind).n, more: MORE }));

  /** An agent's call was refused for a limit: r = { status, message or error, full: the kind }. Answers what to tell the agent. Any other answer goes back as it is. */
  function refused(email, r, args, conn = '') {
    if (!r?.full) return r;
    const { full: kind, ...plainNo } = r,
      who = low(email);
    if (!Object.hasOwn(KINDS, kind) || !conn || !here(who, conn)) return plainNo;
    const { what, did, its } = KINDS[kind],
      { n } = used(who, kind);
    if (q.said.get(who, kind, now() - NO_FOR))
      return {
        status: 400,
        message: `Agents ${did} ${n} ${what} in 24 hours, and Fran said no to more for now. Don’t try again unless Fran brings it up.`,
      };
    const had = list(who).find((x) => x.kind === kind);
    if (!had) {
      trail.act({ do: 'asked-for-more', who, conn, kind }, 'grant');
      q.ask.run(who, kind, crypto.randomBytes(18).toString('base64url'), conn, its(args), now());
      told(who);
    }
    return {
      status: 200,
      waiting: true,
      message: `Nothing was ${did} yet. Agents ${did} ${n} ${what} in 24 hours, which is as many as they may, so Hetu ${had ? 'is asking' : 'asked'} Fran to allow ${MORE} more. Fran answers on the desk, from the gold AI icon at the top right. No tool can answer for Fran. Tell Fran that it waits there, and make the same call again once Fran says it’s allowed.`,
    };
  }
  /** Their answer. */
  function answer(email, { id, yes } = {}, said = {}) {
    const who = low(email),
      r = list(who).find((x) => x.id === String(id ?? ''));
    if (!r) return { status: 404, error: 'That isn’t waiting any more.' };
    if (yes !== true) {
      trail.tell({ do: 'no-more', who, conn: r.conn, kind: r.kind, ...said }, 'grant');
      q.no.run(who, r.kind, now());
    } else {
      try {
        trail.act({ do: 'more-allowed', who, conn: r.conn, kind: r.kind, n: MORE, ...said }, 'grant');
      } catch (err) {
        if (err.unwritten) return { status: 503, error: err.message };
        throw err;
      }
      q.old.run(now() - DAY);
      q.give.run(who, r.kind, MORE, now());
    }
    q.drop.run(who, r.id);
    told(who);
    return {
      status: 200,
      said:
        yes === true
          ? `AIs may ${KINDS[r.kind].does} ${MORE} more ${KINDS[r.kind].what}. Tell yours to try again.`
          : '',
    };
  }
  /** The AI was paused. */
  const stopFor = (email, conn) => {
    q.dropOf.run(low(email), conn);
    told(low(email));
  };
  return { extra, gave, takeBack, list, refused, answer, stopFor };
}
