// The security check, a routine that comes with Hetu: once a week it looks through its owner's own Hetu, by fixed rules (check-rules.js, check-code.js), and lists
// what's worth a look. No AI has a part in it, so nothing written on a card or by an app can talk it out of a finding.
//
// - It changes nothing. What can be ended, ends by the owner's press, through the list of what's allowed (allowed.js), with the stamp of what was shown.
// - "Leave as is" holds for exactly what was shown: other code, another site or something else flowing in, and it's back. It can be undone.
// - It's for the owner, on the desk, in Personal. No tool, card, email or notification reads it: a list of the weak spots is not for an AI to have.
// - Part of it that can't be read is named. With nothing found it says "Nothing found in what was checked", never that all is safe.
// - Only the last list is kept, for 30 days.
import crypto from 'node:crypto';
import { NO_TRAIL } from '../system/trail.js';
import { PARTS, makeRules } from './check-rules.js';
import { OFTEN, isTime, isZone, nextAt } from './routine-times.js';

const KEPT = 30 * 86_400_000,
  MOST = 100, // findings that are shown
  LEFT = 500;
const sha = (x) => crypto.createHash('sha256').update(JSON.stringify(x)).digest('hex').slice(0, 24);
class Bad extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

/** hetu: the server's parts by their names there. rules: check-rules.js, or others in a test. */
export function makeSecurityCheck(
  hetu,
  { db, trail = NO_TRAIL, may = () => false, told = () => {}, halted = () => 0, now = Date.now, rules = null },
) {
  // seen: the owner looked at the last list. what: { at, found, missed, read }.
  db.exec(`CREATE TABLE IF NOT EXISTS desk_check (email TEXT PRIMARY KEY, live INTEGER NOT NULL DEFAULT 1, often TEXT NOT NULL, time TEXT NOT NULL, tz TEXT NOT NULL,
      next INTEGER NOT NULL, seen INTEGER NOT NULL DEFAULT 1, at INTEGER NOT NULL DEFAULT 0, what TEXT);
    CREATE TABLE IF NOT EXISTS desk_check_left (email TEXT NOT NULL, id TEXT NOT NULL, stamp TEXT NOT NULL, name TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (email, id));
    CREATE TABLE IF NOT EXISTS desk_check_taken (email TEXT NOT NULL, made TEXT NOT NULL, version INTEGER NOT NULL, conn TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (email, made, version));
    CREATE TABLE IF NOT EXISTS desk_check_files (url TEXT PRIMARY KEY, sha TEXT NOT NULL);`);
  const q = {
    get: db.prepare('SELECT * FROM desk_check WHERE email = ?'),
    live: db.prepare('SELECT * FROM desk_check WHERE live = 1'),
    begin: db.prepare('INSERT OR IGNORE INTO desk_check (email, often, time, tz, next) VALUES (?, ?, ?, ?, ?)'),
    when: db.prepare('UPDATE desk_check SET live = ?, often = ?, time = ?, tz = ?, next = ? WHERE email = ?'),
    next: db.prepare('UPDATE desk_check SET next = ? WHERE email = ?'),
    found: db.prepare('UPDATE desk_check SET at = ?, what = ?, seen = ? WHERE email = ?'),
    seen: db.prepare('UPDATE desk_check SET seen = 1 WHERE email = ?'),
    old: db.prepare('UPDATE desk_check SET what = NULL, seen = 1 WHERE at < ? AND what IS NOT NULL'),
    left: db.prepare('SELECT * FROM desk_check_left WHERE email = ? ORDER BY at DESC'),
    leave: db.prepare('INSERT OR REPLACE INTO desk_check_left (email, id, stamp, name, at) VALUES (?, ?, ?, ?, ?)'),
    again: db.prepare('DELETE FROM desk_check_left WHERE email = ? AND id = ?'),
    taken: db.prepare('SELECT made, version, conn FROM desk_check_taken WHERE email = ? ORDER BY version'),
    take: db.prepare('INSERT OR IGNORE INTO desk_check_taken (email, made, version, conn, at) VALUES (?, ?, ?, ?, ?)'),
    oldTaken: db.prepare('DELETE FROM desk_check_taken WHERE at < ?'),
    urls: db.prepare('SELECT url FROM desk_made_files'),
    body: db.prepare('SELECT body FROM desk_made_files WHERE url = ?'),
    was: db.prepare('SELECT sha FROM desk_check_files WHERE url = ?'),
    keep: db.prepare('INSERT OR REPLACE INTO desk_check_files (url, sha) VALUES (?, ?)'),
  };
  const lower = (email) => String(email).toLowerCase(),
    on = new Set(); // emails whose check runs now
  const looks =
    rules ||
    makeRules(hetu, {
      taken: (e) => q.taken.all(e),
      files: {
        urls: () => q.urls.all().map((r) => r.url),
        sha: (url) =>
          crypto
            .createHash('sha256')
            .update(q.body.get(url)?.body || '')
            .digest('hex'),
        was: (url) => q.was.get(url)?.sha,
        keep: (url, is) => void q.keep.run(url, is),
      },
    });

  /** Look at everything once. What was found before and is still there doesn't count as news. */
  async function look(e) {
    if (on.has(e) || !may(e) || !q.get.get(e)) return;
    on.add(e);
    told(e);
    const at = now(),
      found = [],
      missed = [],
      read = {};
    try {
      for (const [part, go] of Object.entries(looks)) {
        try {
          const r = await go(e, { now: at });
          found.push(...r.found);
          Object.assign(read, r.read);
          if (r.partly) missed.push(part);
        } catch (err) {
          console.error('security check:', part, String(err?.message || err));
          missed.push(part);
        }
      }
      const all = found
        .map(({ key, is, ...f }) => ({ id: sha(key), stamp: sha(is), ...f }))
        .sort((a, b) => a.rank - b.rank || a.name.localeCompare(b.name));
      const had = q.get.get(e),
        before = new Set((had?.what ? JSON.parse(had.what).found : []).map((f) => `${f.id} ${f.stamp}`)),
        news = loud(e, all).some((f) => !before.has(`${f.id} ${f.stamp}`));
      q.found.run(
        at,
        JSON.stringify({ found: all.slice(0, MOST), more: Math.max(0, all.length - MOST), missed, read }),
        news ? 0 : (had?.seen ?? 1),
        e,
      );
      trail.tell({ do: 'security-check', who: e, count: all.length, missed: missed.length });
    } finally {
      on.delete(e);
      told(e);
    }
  }
  /** Those that weren't left as they are, or that changed since. */
  function loud(e, found) {
    const left = new Map(q.left.all(e).map((r) => [r.id, r.stamp]));
    return found.filter((f) => left.get(f.id) !== f.stamp);
  }
  /** Every half minute (../system/rounds.js). */
  function tick() {
    for (const r of q.live.all())
      if (r.next <= now() && may(r.email)) {
        q.next.run(nextAt(r, now()), r.email);
        if (!halted(r.email)) void look(r.email);
      }
  }

  // ---------- for the desk ----------
  function state(email) {
    const e = lower(email),
      r = may(e) && q.get.get(e);
    if (!r) return null;
    const what = r.what ? JSON.parse(r.what) : null,
      shown = what ? loud(e, what.found) : [];
    return {
      live: !!r.live,
      ...{ often: r.often, time: r.time, tz: r.tz, next: r.next },
      ...(on.has(e) ? { on: true } : {}),
      ...(what
        ? {
            at: r.at,
            seen: !!r.seen,
            found: shown.map(({ rank: _, ...f }) => f),
            ...(what.more ? { more: what.more } : {}),
            missed: what.missed.map((m) => PARTS[m] || m),
            read: what.read,
          }
        : {}),
      left: q.left.all(e).map((x) => ({ id: x.id, name: x.name, at: x.at })),
    };
  }
  const row = (e) => {
    const r = q.get.get(e);
    if (!r) throw new Bad('Open Hetu again first.', 409);
    return r;
  };
  /** Those of the last list that a press names, as they were shown: [{ id, stamp }]. */
  function named(e, list) {
    const all = JSON.parse(row(e).what || '{"found":[]}').found,
      some = (Array.isArray(list) ? list.slice(0, MOST) : []).map((x) =>
        all.find((f) => f.id === x?.id && f.stamp === x?.stamp),
      );
    if (!some.length || some.some((f) => !f)) throw new Bad('The list changed. Look at it again.', 409);
    return some;
  }
  const drop = (e, ids) => {
    const r = row(e),
      what = JSON.parse(r.what);
    q.found.run(r.at, JSON.stringify({ ...what, found: what.found.filter((f) => !ids.has(f.id)) }), r.seen, e);
  };
  const DOES = {
    /** The first time a page is open: the page knows the time zone. It's on from the start, and looks for the first time at once, so that there's something to see. */
    begin(e, a) {
      if (!isZone(a.tz)) throw new Bad('Hetu doesn’t know that time zone.');
      const w = { often: 'mon', time: '08:00', tz: a.tz };
      if (q.begin.run(e, w.often, w.time, w.tz, nextAt(w, now())).changes) void look(e);
    },
    when(e, a) {
      row(e);
      if (!OFTEN.includes(a.often)) throw new Bad('Choose how often it runs.');
      if (!isTime(a.time)) throw new Bad('Choose a time.');
      if (!isZone(a.tz)) throw new Bad('Hetu doesn’t know that time zone.');
      const live = a.live !== false;
      trail.tell({ do: 'security-check-set', who: e, on: live }, 'grant');
      q.when.run(live ? 1 : 0, a.often, a.time, a.tz, nextAt(a, now()), e);
    },
    now(e) {
      row(e);
      if (on.has(e)) throw new Bad('It’s looking already.', 409);
      void look(e);
    },
    seen(e) {
      q.seen.run(e);
    },
    leave(e, a) {
      const some = named(e, a.some);
      if (q.left.all(e).length + some.length > LEFT) throw new Bad('Too many are left as they are already.', 409);
      for (const f of some) q.leave.run(e, f.id, f.stamp, f.name, now());
      trail.tell({ do: 'security-check-left', who: e, count: some.length }, 'grant');
    },
    /** Show again what was left as it is. */
    again(e, a) {
      q.again.run(e, String(a.id));
    },
    async end(e, a) {
      const some = named(e, a.some),
        gone = new Set(),
        not = [];
      if (some.some((f) => !f.end)) throw new Bad('That can’t be ended here.');
      for (const f of some) {
        const r = await hetu.allowed.back(e, f.end);
        if (r.status === 200 && r.gone) gone.add(f.id);
        else not.push(f.name);
      }
      if (gone.size) drop(e, gone);
      return { ended: gone.size, not };
    },
  };
  /** One press. a.do: begin, when, now, seen, leave, again or end. */
  async function act(email, a) {
    const e = lower(email);
    try {
      if (!may(e)) throw new Bad('The security check is for whoever this Hetu belongs to.', 403);
      if (!Object.hasOwn(DOES, String(a?.do))) throw new Bad('There’s no such press.', 404);
      const more = (await DOES[a.do](e, a)) || {};
      told(e);
      return { status: 200, ...more, check: state(e) };
    } catch (err) {
      if (err instanceof Bad) return { status: err.status, error: err.message };
      if (err.unwritten) return { status: 503, error: err.message };
      throw err;
    }
  }
  /** For open pages, along with what routines.js says of itself: { rev, waits, news: it found something they haven't looked at, begin: this page is to say its time zone }. */
  function brief(email, routines) {
    const e = lower(email),
      s = state(e);
    if (!s) return { ...routines, ...(may(e) ? { begin: true } : {}) };
    return {
      rev: `${routines.rev}${sha(s).slice(0, 8)}`,
      waits: routines.waits,
      news: !!s.found?.length && !s.seen,
    };
  }
  return {
    ...{ act, state, brief, tick, look },
    /** A new version of a card went in without a press (new-versions.js). */
    wentIn: (email, made, version, conn = '') => void q.take.run(lower(email), made, version, conn, now()),
    tidy() {
      q.old.run(now() - KEPT);
      q.oldTaken.run(now() - KEPT);
    },
  };
}
