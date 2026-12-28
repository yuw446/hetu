// Messages from visitors of a website (site.js) to whoever's page it is. The box on the page is a frame with a small page of Hetu's own in it, at /letter of
// that same address (../site/letter.html), so that no card's code can read what's typed there or send anything itself.
//   - Off at first. Its owner turns it on at the Website card (desk/cards/letters.js), and it's on the page from the next Update, whose window says so. Off
//     counts at once, also for pages people have open.
//   - What comes in is a stranger's words. They go to the owner's own desk page and nowhere else: no tool, search, outlet, note, email, log or error has them.
//   - Nothing is kept of who sent one but the address they typed. The limits go by the network address, in memory only.
//   - They go when their owner deletes them, after a year, and with their owner's access.
import crypto from 'node:crypto';
import net from 'node:net';
import { oneAddress } from '../people/mail.js';
import { escaped } from '../site/text.js';
import fs from 'node:fs';

const MINUTE = 60_000,
  HOUR = 60 * MINUTE,
  DAY = 24 * HOUR;
export const WORDS = 1000, // characters of a message
  ANSWER = 120, // and of the address for an answer
  BODY = 8 * 1024,
  FULL = 200, // messages a website holds
  KEEP = 365 * DAY,
  SOON = 3000; // ms a person needs at the least to write something
const LIMITS = { each: [MINUTE, 1], eachDay: [DAY, 5], site: [HOUR, 30], siteDay: [DAY, 100] };

const PAGE = fs.readFileSync(new URL('../site/letter.html', import.meta.url), 'utf8'),
  SCRIPT = /<script>([\s\S]*)<\/script>/.exec(PAGE)[1],
  ITS_OWN = `script-src 'sha256-${crypto.createHash('sha256').update(SCRIPT).digest('base64')}'`;

/** The rules of the frame. address: the website's, whole. deploy/nginx-sites.conf and nginx-alias.conf send the same, and a test compares them. */
export const letterRules = (address) =>
  `sandbox allow-scripts; default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src https://${address}/letter; form-action 'none'; base-uri 'none'`;
/** What nginx adds to a website's own rules, so that this one page may be in a frame there, and no other. */
export const letterFrame = (address) => `frame-src https://${address}/letter`;

/** A stranger's words, without what can't be seen or turns the text around. */
export const plainWords = (s, most) =>
  [
    ...String(s ?? '')
      .replace(/\r\n?|[\u2028\u2029]/g, '\n')
      .replace(/\t/g, ' ')
      .replace(/(?![\n\u200c\u200d])[\p{Cc}\p{Cf}\p{Cs}\p{Co}]/gu, '')
      .replace(/\n{3,}/g, '\n\n')
      .trim(),
  ]
    .slice(0, most)
    .join('');
/** An address a mail link can hold: one, and nothing that means something in a link. */
export const answerOf = (s) => {
  const a = String(s ?? '').trim();
  return a.length <= ANSWER && /^[\w.+'-]+@[a-z\d.-]+$/i.test(a) && oneAddress(a) ? a : null;
};
/** Who the limits count as one: an address, or the /64 a home or a phone has of IPv6. */
export function neighbour(ip) {
  const s = String(ip || '').replace(/^::ffff:(?=\d+\.)/i, '');
  if (!net.isIPv6(s)) return s;
  const [head, tail] = s.split('%')[0].split('::'),
    a = head ? head.split(':') : [],
    b = tail ? tail.split(':') : [],
    all = tail === undefined ? a : [...a, ...Array(Math.max(0, 8 - a.length - b.length)).fill('0'), ...b];
  return all
    .slice(0, 4)
    .map((x) => parseInt(x, 16).toString(16))
    .join(':');
}

/** Whose website it is, while they may have one, or ''. */
export function ownerIn(db, may) {
  const q = db.prepare('SELECT email FROM desk_site WHERE name = ?');
  return (site) => {
    const e = q.get(site)?.email;
    return e && may(e) ? e : '';
  };
}
/** owner(site): the email of whoever's website it is, while it's online and they may have it, or ''. to: who the box says it goes to.
 *  mail(): what sends emails, or null (people/mail.js). */
export function makeLetters({ db, owner, to = '', mail = () => null, now = Date.now }) {
  db.exec(`CREATE TABLE IF NOT EXISTS site_letters (id INTEGER PRIMARY KEY AUTOINCREMENT, email TEXT NOT NULL, site TEXT NOT NULL, words TEXT NOT NULL,
      answer TEXT NOT NULL, at INTEGER NOT NULL, seen INTEGER NOT NULL DEFAULT 0);
    CREATE INDEX IF NOT EXISTS site_letters_of ON site_letters(email, site);
    CREATE TABLE IF NOT EXISTS site_letter_box (email TEXT NOT NULL, site TEXT NOT NULL, may INTEGER NOT NULL DEFAULT 0, there INTEGER NOT NULL DEFAULT 0,
      mail INTEGER NOT NULL DEFAULT 0, told_at INTEGER NOT NULL DEFAULT 0, card TEXT NOT NULL DEFAULT '', PRIMARY KEY (email, site));`);
  const q = {
    box: db.prepare('SELECT * FROM site_letter_box WHERE email = ? AND site = ?'),
    mailed: db.prepare('SELECT * FROM site_letter_box WHERE mail = 1'),
    boxes: db.prepare('SELECT * FROM site_letter_box WHERE email = ?'),
    open: db.prepare('INSERT OR IGNORE INTO site_letter_box (email, site) VALUES (?, ?)'),
    may: db.prepare('UPDATE site_letter_box SET may = ? WHERE email = ? AND site = ?'),
    there: db.prepare('UPDATE site_letter_box SET there = ?, card = ? WHERE email = ? AND site = ?'),
    gone: db.prepare('UPDATE site_letter_box SET there = 0 WHERE site = ?'),
    mail: db.prepare('UPDATE site_letter_box SET mail = ?, told_at = ? WHERE email = ? AND site = ?'),
    told: db.prepare('UPDATE site_letter_box SET told_at = ? WHERE email = ? AND site = ?'),
    add: db.prepare('INSERT INTO site_letters (email, site, words, answer, at) VALUES (?, ?, ?, ?, ?)'),
    all: db.prepare(
      'SELECT id, words, answer, at, seen FROM site_letters WHERE email = ? AND site = ? ORDER BY id DESC',
    ),
    count: db.prepare('SELECT COUNT(*) AS n, SUM(seen = 0) AS fresh FROM site_letters WHERE email = ? AND site = ?'),
    since: db.prepare('SELECT COUNT(*) AS n FROM site_letters WHERE email = ? AND site = ? AND seen = 0 AND at > ?'),
    seen: db.prepare('UPDATE site_letters SET seen = 1 WHERE email = ? AND site = ? AND id <= ?'),
    drop: db.prepare('DELETE FROM site_letters WHERE email = ? AND site = ? AND id = ?'),
    empty: db.prepare('DELETE FROM site_letters WHERE email = ? AND site = ? AND id <= ?'),
    old: db.prepare('DELETE FROM site_letters WHERE at < ?'),
    forget: db.prepare('DELETE FROM site_letters WHERE email = ?'),
    forgetBoxes: db.prepare('DELETE FROM site_letter_box WHERE email = ?'),
  };
  const secret = crypto.randomBytes(32),
    came = new Map(); // what a limit counts by: when each came. Never on disk
  const sign = (site, at) =>
    crypto.createHmac('sha256', secret).update(`${site} ${at}`).digest('base64url').slice(0, 22);
  const stamp = (site) => `${now()}.${sign(site, now())}`;
  /** Whether a stamp is this site's, and neither too new nor too old. */
  const written = (site, s) => {
    const [at, mac] = String(s ?? '').split('.'),
      age = now() - Number(at);
    return mac === sign(site, at) && age >= SOON && age <= DAY;
  };
  const room = (key, [span, most]) => (came.get(key) || []).filter((t) => t > now() - span).length < most;
  const count = (key) => came.set(key, [...(came.get(key) || []), now()]);
  function sweep() {
    for (const [key, all] of came) {
      const left = all.filter((t) => t > now() - DAY);
      if (left.length) came.set(key, left);
      else came.delete(key);
    }
  }
  /** Whose box it is, while visitors can write there: it's on, and it's on the page. */
  const open = (site) => {
    const email = owner(site),
      b = email && q.box.get(email, site);
    return b?.may && b.there ? email : '';
  };
  /** One email an hour at the most, with how many came since the last one and none of their words. */
  function tell(b) {
    if (!b?.mail || now() - b.told_at < HOUR) return;
    const { n } = q.since.get(b.email, b.site, b.told_at);
    if (n && mail()?.letters(b.email, b.site, n)) q.told.run(now(), b.email, b.site);
  }

  return {
    /** Whether the next page of this website gets a box. */
    wanted: (email, site) => !!q.box.get(email, site)?.may,
    /** The page that's online now has one, or hasn't. card: the Website card it was made from. */
    there(email, site, card, has) {
      q.gone.run(site);
      q.there.run(has ? 1 : 0, card, email, site);
    },
    offline: (site) => void q.gone.run(site),
    to,
    /** The page in the frame, or null while nobody can write there. */
    page: (site) =>
      open(site)
        ? PAGE.replace('RULES', () => ITS_OWN)
            .replace('STAMP', () => stamp(site))
            .replaceAll('WRITE', () => escaped(to ? `Write to ${to}` : 'Write a message'))
            .replace('GOES', () =>
              escaped(
                to
                  ? `Goes only to ${to}, who keeps it up to a year.`
                  : 'Goes only to whoever made this page, who keeps it up to a year.',
              ),
            )
        : null,
    /** A visitor's message. body: as it came. Answers a status, and never more about why than the visitor needs. */
    take(site, body, ip) {
      const email = open(site);
      if (!email) return { status: 404 };
      let b;
      try {
        b = JSON.parse(body);
      } catch {}
      const words = typeof b?.words === 'string' ? plainWords(b.words, WORDS) : '';
      if (!words) return { status: 400 };
      if (b.site) return { status: 204 }; // a field nobody sees: something filled in all there were
      const answer = b.answer ? answerOf(b.answer) : '';
      if (answer === null) return { status: 422 };
      if (!written(site, b.stamp)) return { status: 409, stamp: stamp(site) }; // Hetu started anew since, or the page was open for days: it's sent again with this
      const one = `one ${neighbour(ip)}`,
        whole = `site ${site}`;
      if (
        !room(one, LIMITS.each) ||
        !room(one, LIMITS.eachDay) ||
        !room(whole, LIMITS.site) ||
        !room(whole, LIMITS.siteDay)
      )
        return { status: 429 };
      if (q.count.get(email, site).n >= FULL) return { status: 507 };
      sweep();
      count(one);
      count(whole);
      q.add.run(email, site, words, answer, now());
      tell(q.box.get(email, site));
      return { status: 204 };
    },
    /** What the Website cards show without being opened: also for a page that went offline and left messages. */
    boxes: (email) =>
      q.boxes.all(email).map((b) => {
        const { n, fresh } = q.count.get(email, b.site);
        return { site: b.site, card: b.card, on: !!b.may, count: n, fresh: fresh || 0 };
      }),
    /** All there is, for its owner's own desk page. */
    list(email, site) {
      const b = q.box.get(email, site);
      return {
        status: 200,
        on: !!b?.may,
        there: !!b?.there,
        ...(mail()?.reaches(email) ? { mail: !!b?.mail } : {}),
        full: q.count.get(email, site).n >= FULL,
        letters: q.all.all(email, site).map((x) => ({ ...x, seen: !!x.seen })),
      };
    },
    /** Its owner's press. id: the message, or the newest one that was shown. */
    change(email, site, what, id = 0) {
      q.open.run(email, site);
      if (what === 'on' || what === 'off') q.may.run(what === 'on' ? 1 : 0, email, site);
      else if (what === 'mail' || what === 'no-mail') q.mail.run(what === 'mail' ? 1 : 0, now() - HOUR, email, site);
      else if (what === 'seen') q.seen.run(email, site, id);
      else if (what === 'delete') q.drop.run(email, site, id);
      else if (what === 'empty') q.empty.run(email, site, id);
      else return { status: 400, error: 'Not that way.' };
      return this.list(email, site);
    },
    tidy() {
      sweep();
      q.old.run(now() - KEEP);
      for (const b of q.mailed.all()) tell(b);
    },
    forget(email) {
      const e = String(email).toLowerCase();
      q.forget.run(e);
      q.forgetBoxes.run(e);
    },
  };
}
