// How often a website (site.js) is opened. nginx tells Hetu of each opening by a second request of its own, with the site's name and one word:
//   visit    a browser opened the page
//   signed   the same, in a browser that's signed in to Hetu. nginx only looks whether the cookie is there, and never passes it on
//   other    all else: search engines, link previews, programs
//   - Nothing about who it was reaches this or is kept: no address, no browser's name, no cookie. A reload counts again, so these are visits, never visitors.
//   - By the hour only visits are kept, and only for two days. Who's signed in is told by the day alone, or it would say when a friend was there.
//   - What leaves the Website card by a cord, and what agents read, ends with the last full hour (settled), so nobody can write down when the number went up.
//   - Hetu counts only with a secret made on the server, and only names that are online. It can be flooded, so it writes once a minute, and the numbers end somewhere.
import { sameSecret } from '../system/web.js';
import { NAME } from './site-name.js';

export const ZONE = 'America/New_York';
const HOUR = 3600_000,
  WORDS = { visit: 'visits', signed: 'signed', other: 'other' },
  MOST = 9_999_999, // of one kind on one day
  HOURS = 48,
  DAYS = 731, // two years
  SHOWN = 30;
const days = new Intl.DateTimeFormat('en-CA', { timeZone: ZONE, year: 'numeric', month: '2-digit', day: '2-digit' });
/** The day in Fran's time zone, like 2026-12-28. */
export const dayOf = (ms) => days.format(ms);
/** The `n` days up to this one. */
const upTo = (day, n) =>
  Array.from({ length: n }, (_, i) => {
    const d = new Date(`${day}T12:00:00Z`);
    d.setUTCDate(d.getUTCDate() - (n - 1 - i));
    return d.toISOString().slice(0, 10);
  });

/** secret: SITES_SEEN, what nginx has to say. Without one nothing is counted. siteAt(name): the website at a name or a second address, or ''. */
export function makeSeen({ db, secret = '', siteAt, now = Date.now }) {
  const on = secret.length >= 32;
  db.exec(`CREATE TABLE IF NOT EXISTS desk_site_since (name TEXT PRIMARY KEY, at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS desk_site_days (name TEXT NOT NULL, day TEXT NOT NULL, visits INTEGER NOT NULL, signed INTEGER NOT NULL, other INTEGER NOT NULL, PRIMARY KEY (name, day));
    CREATE TABLE IF NOT EXISTS desk_site_hours (name TEXT NOT NULL, hour INTEGER NOT NULL, visits INTEGER NOT NULL, PRIMARY KEY (name, hour));`);
  const q = {
    since: db.prepare('SELECT at FROM desk_site_since WHERE name = ?'),
    begin: db.prepare('INSERT OR IGNORE INTO desk_site_since (name, at) VALUES (?, ?)'),
    day: db.prepare(`INSERT INTO desk_site_days (name, day, visits, signed, other) VALUES (?, ?, ?, ?, ?) ON CONFLICT (name, day) DO UPDATE
      SET visits = min(${MOST}, visits + excluded.visits), signed = min(${MOST}, signed + excluded.signed), other = min(${MOST}, other + excluded.other)`),
    hour: db.prepare(
      `INSERT INTO desk_site_hours (name, hour, visits) VALUES (?, ?, ?) ON CONFLICT (name, hour) DO UPDATE SET visits = min(${MOST}, visits + excluded.visits)`,
    ),
    days: db.prepare('SELECT day, visits, signed, other FROM desk_site_days WHERE name = ?'),
    inHour: db.prepare('SELECT visits FROM desk_site_hours WHERE name = ? AND hour = ?'),
    oldDays: db.prepare('DELETE FROM desk_site_days WHERE day < ?'),
    oldHours: db.prepare('DELETE FROM desk_site_hours WHERE hour <= ?'),
    drop: ['since', 'days', 'hours'].map((t) => db.prepare(`DELETE FROM desk_site_${t} WHERE name = ?`)),
  };
  let waits = new Map(), // what came since the last writing: `name day hour` → { visits, signed, other }
    timer = null;
  const hourNow = () => Math.floor(now() / HOUR);

  function write() {
    clearTimeout(timer);
    timer = null;
    const all = waits;
    waits = new Map();
    db.exec('BEGIN');
    try {
      for (const [key, n] of all) {
        const [name, day, hour] = key.split(' ');
        q.day.run(name, day, n.visits, n.signed, n.other);
        if (n.visits) q.hour.run(name, Number(hour), n.visits);
      }
      tidy();
      db.exec('COMMIT');
    } catch (x) {
      db.exec('ROLLBACK');
      throw x;
    }
  }
  function tidy() {
    q.oldDays.run(dayOf(now() - DAYS * 24 * HOUR));
    q.oldHours.run(hourNow() - HOURS);
  }
  const later = () => {
    try {
      write();
    } catch (x) {
      console.error('visits to websites', String(x.message || x)); // these are lost, and the next ones count
    }
  };

  /** The text that leaves the card, and what agents read: '' when nothing is counted. */
  function settled(name) {
    const c = counts(name, true);
    if (!c) return '';
    const { signed, other, ...rest } = c;
    return JSON.stringify({ kind: 'website stats', site: name, ...rest, signed_in_to_hetu: signed, bots: other });
  }
  /** Counts one opening. what: the end of the address nginx asked for, `<name>/<word>` or `at/<address>/<word>`. Answers whether it was nginx. */
  function hear(what, headers) {
    if (!on || headers['x-forwarded-for'] !== undefined || !sameSecret(String(headers['x-hetu-seen'] ?? ''), secret))
      return false;
    const [, at, name, word] = /^(at\/)?([a-z0-9.-]{2,80})\/([a-z]+)$/.exec(what) || [],
      kind = Object.hasOwn(WORDS, word || '') && WORDS[word],
      site = kind && siteAt(name, !!at);
    if (!site) return true;
    const key = `${site} ${dayOf(now())} ${hourNow()}`,
      n = waits.get(key) || { visits: 0, signed: 0, other: 0 };
    n[kind] = Math.min(MOST, n[kind] + 1);
    waits.set(key, n);
    timer ??= setTimeout(later, 60_000).unref?.();
    return true;
  }

  /** The counts of one website, or null when none are kept. whole: only up to the last full hour, and nothing of today on who was signed in. */
  function counts(name, whole) {
    const at = on && q.since.get(name)?.at;
    if (!at) return null;
    if (waits.size) write();
    const today = dayOf(now()),
      rows = new Map(q.days.all(name).map((r) => [r.day, r])),
      hour = q.inHour.get(name, hourNow())?.visits ?? 0,
      sum = (k, all = true) => [...rows.values()].reduce((n, r) => n + (all || r.day !== today ? r[k] : 0), 0),
      less = whole ? hour : 0,
      first = dayOf(Math.max(at, now() - DAYS * 24 * HOUR)),
      visits = (day) => Math.max(0, (rows.get(day)?.visits ?? 0) - (day === today ? less : 0));
    return {
      since: first,
      today: visits(today),
      ...(whole ? {} : { hour }),
      total: Math.max(0, sum('visits') - less),
      signed: sum('signed', !whole),
      other: sum('other', !whole),
      days: upTo(today, SHOWN)
        .filter((day) => day >= first)
        .map((day) => ({ day, visits: visits(day) })),
    };
  }
  return {
    on,
    hear,
    write,
    /** Counting begins, for a website that has none yet. */
    begin: (name) => on && q.begin.run(name, now()),
    /** It went offline: what was counted goes with it. */
    drop(name) {
      for (const key of waits.keys()) if (key.startsWith(`${name} `)) waits.delete(key);
      for (const d of q.drop) d.run(name);
    },
    /** For the card itself. */
    live: (name) => counts(name, false),
    settled,
    /** The websites as the page gets them. seen: for the card itself. stats: what the card may give out by its cord. */
    told: (sites) => (on ? sites.map((s) => ({ ...s, seen: counts(s.name, false), stats: settled(s.name) })) : sites),
  };
}

/** The same for all the websites there are. q: site.js's questions to its table. second: the second addresses (site-alias.js). may(email): whether this person may have websites. */
export function seenOf({ db, secret, now, may, q, second }) {
  const siteAt = (name, at) => (at ? second.siteAt(name) : NAME.test(name) && q.page.get(name) ? name : ''),
    seen = makeSeen({ db, secret, now, siteAt });
  for (const { name } of q.all.all()) seen.begin(name); // those from before Hetu counted
  return {
    ...seen,
    /** What one person's Website card gives out, for a chain on the server and for agents, or ''. */
    statsOf(email, card) {
      const mine = String(email).toLowerCase(),
        s = seen.on && may(mine) && q.all.all().find((x) => x.card === card);
      return s && q.page.get(s.name).email === mine ? seen.settled(s.name) : '';
    },
  };
}
