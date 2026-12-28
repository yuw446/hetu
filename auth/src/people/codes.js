// Codes that let friends in: Fran makes one, shows it as a QR code or reads its 12 letters out, and whoever has it signs in with their own
// Google account, whose address nobody had to know before. Making one takes a fresh check (check.js), and no agent's tool can do it.
//
// - A code for one person, into Hetu alone and for a day at most, lets the first one straight in, since making it was the yes. With any other,
//   each person only waits, and their yes to each takes a check of its own. So a photo of a poster lets nobody in, and one of a code for one
//   person lets in one, whom they see and can cut off.
// - It's kept as a random id. The letters are made from that and the server's secret, so the database alone doesn't give them, and they can
//   look at a code again. That takes a check too, since every home.test app is sent the session's cookie.
// - It's used up when Google has said who it is, not when it's typed. A wrong, used, ended and cancelled code all get the same answer.
// - Nobody a code lets in may invite others, and someone cut off isn't let back in by one. Someone who's here already gets nothing by one.
// - At most 50 people (INVITES_BY_CODE) are here by code, each with boards and storage on a small server.
import crypto from 'node:crypto';

const HOUR = 3600_000,
  MOST_CODES = 10,
  DAY = 24 * HOUR,
  TRIES = 10, // for one address
  ALL_TRIES = 300, // for everyone together
  TRIES_IN = 10 * 60_000;
export const LASTS = {
    hour: [HOUR, '1 hour'],
    day: [DAY, '1 day'],
    week: [7 * DAY, '7 days'],
    month: [30 * DAY, '30 days'],
  },
  MOST_PEOPLE = 20;
export const LETTERS = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'; // no I, L, O or U, which are read as others
const PLAIN = /^[\x21-\x7e]{3,254}$/;
export const WRONG = 'That code doesn’t work. It may have a typo, be used already, or have ended. Ask for a new one.';

/** What someone typed or scanned, as the 12 letters, or ''. */
export function lettersOf(said) {
  const s = String(said ?? '')
    .slice(0, 200)
    .toUpperCase()
    .replace(/[\s-]/g, '')
    .replace(/O/g, '0')
    .replace(/[IL]/g, '1');
  return s.length === 12 && [...s].every((c) => LETTERS.includes(c)) ? s : '';
}

/**
 * may(by, app): whether that person may invite to that app now. isOwner(email), blocked(email), signedUp(email): may sign in already.
 * admit(by, email, apps, code): lets them in, in one go. room(): how many more people may come by code. told(e): Fran hears of someone:
 * { email, by, waits, code }.
 */
export function makeCodes({
  db,
  secret,
  may,
  isOwner,
  blocked,
  signedUp,
  admit,
  room = () => 1,
  told = () => {},
  now = Date.now,
}) {
  db.exec(`CREATE TABLE IF NOT EXISTS codes (id TEXT PRIMARY KEY, by_email TEXT NOT NULL, apps TEXT NOT NULL, most INTEGER NOT NULL,
      at INTEGER NOT NULL, until INTEGER NOT NULL, ended INTEGER);
    CREATE TABLE IF NOT EXISTS code_people (id TEXT PRIMARY KEY, code TEXT NOT NULL, email TEXT NOT NULL, state TEXT NOT NULL, at INTEGER NOT NULL, said INTEGER,
      UNIQUE (code, email));`);
  const q = {
    add: db.prepare('INSERT INTO codes (id, by_email, apps, most, at, until) VALUES (?, ?, ?, ?, ?, ?)'),
    get: db.prepare('SELECT * FROM codes WHERE id = ?'),
    mine: db.prepare('SELECT * FROM codes WHERE by_email = ? ORDER BY at DESC'),
    live: db.prepare('SELECT * FROM codes WHERE ended IS NULL AND until > ?'),
    end: db.prepare('UPDATE codes SET ended = ? WHERE id = ? AND ended IS NULL'),
    people: db.prepare('SELECT * FROM code_people WHERE code = ? ORDER BY at'),
    person: db.prepare('SELECT * FROM code_people WHERE code = ? AND email = ?'),
    one: db.prepare('SELECT * FROM code_people WHERE id = ?'),
    came: db.prepare('INSERT INTO code_people (id, code, email, state, at) VALUES (?, ?, ?, ?, ?)'),
    said: db.prepare("UPDATE code_people SET state = ?, said = ? WHERE id = ? AND state = 'waits'"),
    oldNo: db.prepare("DELETE FROM code_people WHERE state = 'no' AND said <= ?"),
    over: db.prepare(
      "DELETE FROM code_people WHERE state = 'waits' AND code IN (SELECT id FROM codes WHERE until <= ? OR ended IS NOT NULL)",
    ),
    drop: db.prepare("DELETE FROM code_people WHERE code = ? AND state = 'waits'"),
    forget: db.prepare("DELETE FROM code_people WHERE email = ? AND state = 'waits'"),
    oldPeople: db.prepare('DELETE FROM code_people WHERE code IN (SELECT id FROM codes WHERE until < ?)'),
    old: db.prepare('DELETE FROM codes WHERE until < ?'),
  };
  const make = (what, id) => crypto.createHmac('sha256', secret).update(`${what}:${id}`).digest();
  /** The 12 letters of a code: 60 bits. */
  const letters = (id) => [...make('invite-code', id).subarray(0, 12)].map((b) => LETTERS[b & 31]).join('');
  const shown = (id) => letters(id).replace(/(.{4})(?=.)/g, '$1-');
  const same = (a, b) => crypto.timingSafeEqual(make('same', a), make('same', b));

  /** Straight in, or only waiting for their yes. */
  const straight = (c) => c.most === 1 && !c.apps.length && c.until - c.at <= DAY;
  /** What isn't needed any more: a no after a day, who waited for a code that's over, and codes that ended a month ago (who came by one is among
   *  the invitations and in the log). */
  function tidy() {
    q.oldNo.run(now() - DAY);
    q.over.run(now());
    q.oldPeople.run(now() - LASTS.month[0]);
    q.old.run(now() - LASTS.month[0]);
  }

  const count = (people, state) => people.filter((x) => x.state === state).length;
  /** A code with who came by it. left: how many more it can let in. on: whether it still works. */
  function whole(c) {
    const people = q.people.all(c.id),
      left = c.most - count(people, 'in');
    return {
      id: c.id,
      by: c.by_email,
      apps: c.apps.split(',').filter(Boolean),
      most: c.most,
      at: c.at,
      until: c.until,
      ended: !!c.ended,
      left,
      on: !c.ended && c.until > now() && left > 0 && isOwner(c.by_email),
      people: people.map(({ id, email, state, at }) => ({ id, email, state, at })),
    };
  }
  const get = (by, id) => {
    const c = q.get.get(String(id ?? ''));
    return c && c.by_email === by ? whole(c) : null;
  };
  /** The letters of one that works, for whoever made it. Only after a check. */
  const reveal = (by, id) => (get(by, id)?.on ? shown(id) : '');
  /** Those that work, and those where someone waits. */
  const list = (by) =>
    q.mine
      .all(by)
      .map(whole)
      .filter((c) => c.on || (!c.ended && c.people.some((p) => p.state === 'waits') && c.until > now()));

  /** What a form asks for, checked: { ok, apps, most, lasts } or { ok: false, why }. Used before the check and again after it. */
  function read(by, f) {
    if (!by || !isOwner(by)) return { ok: false, why: 'Only Fran can make a code.' };
    const apps = [
        ...new Set(
          String(f.apps ?? '')
            .toLowerCase()
            .split(',')
            .filter(Boolean),
        ),
      ],
      most = Number(f.most);
    if (apps.some((a) => !may(by, a))) return { ok: false, why: 'You can’t invite people to that app.' };
    if (!Number.isInteger(most) || most < 1 || most > MOST_PEOPLE)
      return { ok: false, why: `A code is for 1 to ${MOST_PEOPLE} people.` };
    if (!Object.hasOwn(LASTS, String(f.lasts))) return { ok: false, why: 'Choose how long the code works.' };
    if (list(by).length >= MOST_CODES)
      return { ok: false, why: `You have ${MOST_CODES} codes that work. Cancel one first.` };
    if (room() < 1) return { ok: false, why: 'As many people came by code as this server is set to take.' };
    return {
      ok: true,
      apps,
      most,
      lasts: f.lasts,
      straight: straight({ apps, most, at: 0, until: LASTS[f.lasts][0] }),
    };
  }
  function create(by, f) {
    const c = read(by, f);
    if (!c.ok) return c;
    tidy();
    const id = crypto.randomBytes(18).toString('base64url');
    q.add.run(id, by, c.apps.join(','), c.most, now(), now() + LASTS[c.lasts][0]);
    return { ok: true, id };
  }
  /** It stops at once, and whoever waits for it is forgotten. */
  function end(by, id) {
    if (!get(by, id)) return false;
    q.end.run(now(), id);
    q.drop.run(id);
    return true;
  }

  // Guessing: 60 bits are out of reach, and an address gets 10 wrong ones in 10 minutes, everyone together 300. Kept in memory. A home has a
  // whole block of IPv6 addresses, so those count by their first 64 bits.
  const wrong = new Map();
  const homeOf = (ip) => (/^[\da-f:]+$/i.test(ip) && ip.includes(':') ? new URL(`http://[${ip}]`).hostname : ip);
  const placeOf = (ip) => {
    let a = String(ip).replace(/^::ffff:(?=\d+\.)/i, '');
    try {
      a = homeOf(a);
    } catch {}
    if (!a.startsWith('[')) return a;
    const [head, tail] = a.slice(1, -1).split('::'),
      left = head ? head.split(':') : [],
      right = tail ? tail.split(':') : [];
    return [...left, ...(tail === undefined ? [] : new Array(8 - left.length - right.length).fill('0')), ...right]
      .slice(0, 4)
      .join(':');
  };
  /** A typed code: { ok, id } or { ok: false, why, status }. Nothing is used up. */
  function find(said, ip = '') {
    for (const [k, w] of wrong) if (w.until <= now()) wrong.delete(k);
    const at = placeOf(ip),
      w = wrong.get(at),
      all = [...wrong.values()].reduce((n, x) => n + x.n, 0);
    const many = { ok: false, status: 429, why: 'That’s many codes that don’t work. Try again in 10 minutes.' };
    if (w?.n >= TRIES) return many;
    const want = lettersOf(said);
    let hit = null;
    if (want) for (const c of q.live.all(now())) if (same(letters(c.id), want)) hit = c;
    if (hit) {
      const c = whole(hit);
      // One that's used up still answers those who came by it, so they can sign in with it again.
      if (c.on || c.people.some((p) => p.state !== 'no'))
        return { ok: true, id: hit.id, apps: c.apps, straight: straight(c) };
    }
    if (all >= ALL_TRIES) return many; // only now, so that a stranger with many addresses can't keep out a friend whose code is right
    wrong.set(at, { n: (w?.n || 0) + 1, until: w?.until || now() + TRIES_IN });
    return { ok: false, status: 400, why: WRONG };
  }

  /** In one go, so that two who come at the same moment can't both be the last one. */
  function whole_(fn) {
    db.exec('BEGIN IMMEDIATE');
    try {
      const out = fn();
      db.exec('COMMIT');
      return out;
    } catch (e) {
      db.exec('ROLLBACK');
      throw e;
    }
  }
  /** Google said who it is, and they came with this code: { state: 'in' | 'waits' | 'no' | 'already', letters?, apps? }. Everything is looked at
   *  again here, since the code may have ended while they signed in. 'already': they were here before, so the code gives them nothing. */
  function arrive(id, email) {
    const out = whole_(() => {
      const row = q.get.get(String(id)),
        no = { state: 'no' };
      if (!row || blocked(email) || !PLAIN.test(email)) return no;
      const c = whole(row),
        had = q.person.get(c.id, email);
      if (isOwner(email) || signedUp(email)) return { state: 'already', apps: had?.state === 'in' ? [] : c.apps };
      if (had?.state === 'waits' && !c.ended && c.until > now()) return { state: 'waits', letters: shown(c.id) };
      if (had || !c.on || room() < 1 || c.apps.some((a) => !may(c.by, a))) return no;
      const goes = straight(c);
      if (!goes && count(c.people, 'waits') >= c.left) return no;
      q.came.run(crypto.randomBytes(18).toString('base64url'), c.id, email, goes ? 'in' : 'waits', now());
      if (goes) admit(c.by, email, c.apps, c.id);
      return { state: goes ? 'in' : 'waits', fresh: c.by, letters: goes ? '' : shown(c.id) };
    });
    const { fresh, ...rest } = out;
    if (fresh) told({ email, by: fresh, waits: out.state === 'waits', code: String(id) });
    return rest;
  }
  /** One who waits, for whoever made the code: { id, code, email, apps }, or null. */
  function waiting(by, person) {
    const x = q.one.get(String(person ?? '')),
      c = x && get(by, x.code);
    return x?.state === 'waits' && c && !c.ended && c.until > now()
      ? { id: x.id, code: c.id, email: x.email, apps: c.apps }
      : null;
  }
  /** Their answer. A yes comes here only after its check. */
  function answer(by, person, yes) {
    const x = waiting(by, person);
    if (!x) return { ok: false, why: 'That isn’t waiting any more.' };
    if (!yes) {
      q.said.run('no', now(), x.id);
      return { ok: true, ...x };
    }
    return whole_(() => {
      const c = get(by, x.code);
      if (!c.on) return { ok: false, why: `That code was for ${c.most} people, and they’re all in.` };
      if (room() < 1) return { ok: false, why: 'As many people came by code as this server is set to take.' };
      if (blocked(x.email)) return { ok: false, why: `${x.email} is cut off.` };
      if (x.apps.some((a) => !may(by, a))) return { ok: false, why: 'You can’t invite people to that app any more.' };
      q.said.run('in', now(), x.id);
      admit(by, x.email, x.apps, x.code);
      return { ok: true, ...x };
    });
  }
  /** Someone was cut off: they don't wait any more. */
  const forget = (email) => q.forget.run(email);
  return { read, create, get, reveal, list, end, find, arrive, waiting, answer, forget, tidy };
}
