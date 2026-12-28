// The trail: who called what in Hetu, by whose yes, and how it ended. One log for all of Hetu.
//
// - It's kept in files of its own (/data/trail), one JSON entry a line, and this is the only code that writes there. Nothing in
//   Hetu changes or deletes an entry, and no address, tool or card reads them: trail-read.js does, on the server.
// - Each entry carries a fingerprint (h) made from its own words and the entry before it, so changing an old one breaks all that
//   follow. The nightly backup copies the files as they are, and that copy can't be written over from this server.
// - What was said stays out: no prompt, answer, note, name of a thing, key, address or error text. Only ids, sizes, times and words
//   from Hetu's own lists, and the host of a site that a card asks, since nothing else would say later where that went. What a program says of itself (says, claim) is cut short and never trusted.
// - Network addresses, and the accounts of people who were refused, are in day files apart (place-…), deleted after 30 days.
// - Four kinds, each with its own chain, so that one kind can't crowd out another and old files go whole:
//     look   only looked at something: a file a day, for 30 days
//     act    changes, uses, answers, keys: a file a month, for a year
//     door   signing in, connecting, being refused: the same
//     grant  what was allowed, and taken back: kept
// - Three ways in. act() is for a step that changes, pays or sends: it throws Unwritten when it can't be written down, and the step must
//   not go on. look() and tell() never stop anything. Whatever makes things safer (signing out, cutting off, taking back, a no) uses tell().
import { AsyncLocalStorage } from 'node:async_hooks';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const DAY = 24 * 3600_000,
  MB = 1024 * 1024;
const KINDS = {
  look: { per: 10, keep: 30 },
  act: { per: 7, keep: 365 },
  door: { per: 7, keep: 365 },
  grant: { per: 7, keep: Infinity },
}; // per: how much of the date names its file
/** A day's most entries. each: from one connection, one card, or one person's own presses. all: from all connections together, and from all
 *  the cards and keys of one person. So nothing that runs by itself can use up a yes, and nobody can use up what's another's. Someone who
 *  isn't an owner has less (guest) in each of theirs, and all of them together have no more than guests. */
export const LIMITS = {
  look: { each: 5000, all: 20_000 },
  act: { each: 5000, all: 10_000 },
  door: { each: 3000, all: 3000 },
  grant: { each: 5000, all: 5000 },
  guest: 1000,
  guests: 5000,
  places: 20_000,
  roomToLook: 1024 * MB,
  roomToAct: 200 * MB,
};
const PLACE_DAYS = 30,
  MAX_LINE = 4096,
  TAIL = 64 * 1024;
const HASH = /,"h":"([\w-]{43})"\}$/;
const hash = (before, body) => crypto.createHash('sha256').update(before).update(body).digest('base64url');

export class Unwritten extends Error {
  constructor() {
    super('Hetu couldn’t write this down in its log, so it wasn’t done. Try again in a moment.');
    this.unwritten = true;
  }
}
export const newTrace = () => crypto.randomBytes(16).toString('hex');
export const newId = () => crypto.randomBytes(8).toString('hex');

/** One value as an entry holds it: short, on one line, and only of kinds that can't hide anything. */
function plain(v, deep = 0) {
  if (typeof v === 'boolean') return v;
  if (typeof v === 'number') return Number.isFinite(v) ? v : undefined;
  if (typeof v === 'string')
    return (
      v
        .replace(/[\p{Cc}\p{Cf}\u2028\u2029]+/gu, ' ')
        .trim()
        .slice(0, 120) || undefined
    );
  if (deep || !v || typeof v !== 'object') return undefined;
  if (Array.isArray(v))
    return v.length
      ? v
          .slice(0, 12)
          .map((x) => plain(x, 1))
          .filter((x) => x !== undefined)
      : undefined;
  return Object.fromEntries(
    Object.entries(v)
      .slice(0, 12)
      .map(([k, x]) => [k.slice(0, 40), plain(x, 1)])
      .filter(([, x]) => x !== undefined),
  );
}

/** A line's own words and its fingerprint, or null when it isn't a whole entry. */
export function readLine(line) {
  const h = HASH.exec(line)?.[1];
  if (!h) return null;
  try {
    return { entry: JSON.parse(line), body: `${line.slice(0, -HASH.exec(line)[0].length)}}`, h };
  } catch {
    return null;
  }
}
export const holds = (before, x) => hash(before, x.body) === x.h;
export const filesOf = (dir, kind) =>
  fs
    .readdirSync(dir)
    .filter((f) => new RegExp(`^${kind}-\\d{4}-\\d\\d(-\\d\\d)?\\.jsonl$`).test(f))
    .sort();
export const CHAINS = Object.keys(KINDS);

const via = new AsyncLocalStorage(); // where what is done now came from, when that isn't a browser or an agent

/** dir: where it's kept. room(): the bytes free there. isOwner(email): whether they have an owner's budgets. */
export function makeTrail({
  dir,
  isOwner = () => true,
  now = Date.now,
  limits = {},
  room = () => {
    const s = fs.statfsSync(dir);
    return s.bavail * s.bsize;
  },
}) {
  const L = { ...LIMITS, ...limits };
  const heads = new Map(); // kind → { file, h, n }: the end of its chain, or nothing when it has to be looked up again
  let day = '',
    counts = new Map(),
    full = new Set(),
    lost = 0,
    free = { at: -Infinity, bytes: Infinity };

  const write = (file, text, safe) => {
    const fd = fs.openSync(path.join(dir, file), 'a', 0o600);
    try {
      const b = Buffer.from(text);
      if (fs.writeSync(fd, b) !== b.length) throw new Error('only part of it was written');
      if (safe) fs.fdatasyncSync(fd);
    } finally {
      fs.closeSync(fd);
    }
  };
  /** The last whole entry of a file, or null, and whether anything stands after it. Read from its end, a piece at a time, so a big file takes no room. */
  function lastOf(file) {
    const fd = fs.openSync(path.join(dir, file), 'r');
    try {
      let at = fs.fstatSync(fd).size,
        rest = Buffer.alloc(0),
        after = false;
      while (at > 0) {
        const piece = Buffer.alloc(Math.min(at, TAIL));
        at -= piece.length;
        fs.readSync(fd, piece, 0, piece.length, at);
        // The first line of a piece may have begun in the one before it. One longer than any entry is no entry, so its middle is let go.
        const text = Buffer.concat([piece, rest]),
          cut = at ? text.indexOf(10) + 1 : 0;
        for (const line of text.subarray(cut).toString('utf8').split('\n').reverse()) {
          if (!line) continue;
          const x = readLine(line);
          if (x) return { x, after };
          after = true;
        }
        rest = at && cut ? text.subarray(0, cut) : text.subarray(0, 2 * MAX_LINE);
      }
      return { x: null, after };
    } finally {
      fs.closeSync(fd);
    }
  }
  /** Whether the file ends in the middle of a line. */
  function open(file) {
    const at = path.join(dir, file),
      size = fs.statSync(at).size,
      b = Buffer.alloc(1),
      fd = fs.openSync(at, 'r');
    try {
      return size > 0 && fs.readSync(fd, b, 0, 1, size - 1) === 1 && b[0] !== 10;
    } finally {
      fs.closeSync(fd);
    }
  }
  /** The end of a chain as the files have it. A line that was cut off (a crash, a full disk) is left as it is, and the next entry says so.
   *  A file with no whole entry in it is passed over for the one before. newest: the last file there is, whatever is in it. */
  function headOf(kind) {
    if (heads.has(kind)) return heads.get(kind);
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    const files = filesOf(dir, kind),
      head = { file: null, newest: files.at(-1) ?? null, h: '', n: 0, mended: false };
    for (const file of files.toReversed()) {
      const { x, after } = lastOf(file);
      if (after || !x) head.mended = true;
      if (x) {
        Object.assign(head, { file, h: x.h, n: x.entry.n });
        break;
      }
    }
    if (head.newest && open(head.newest)) write(head.newest, '\n', true);
    heads.set(kind, head);
    return head;
  }
  const put = (file, head, entry, safe) => {
    const body = JSON.stringify({ n: head.n + 1, ...entry });
    if (body.length > MAX_LINE) throw new Error('an entry is too long');
    const h = hash(head.h, body);
    write(file, `${body.slice(0, -1)},"h":"${h}"}\n`, safe);
    Object.assign(head, { file, newest: file, h, n: head.n + 1, mended: false });
  };
  function append(kind, entry) {
    try {
      const head = headOf(kind),
        file = `${kind}-${new Date(now()).toISOString().slice(0, KINDS[kind].per)}.jsonl`,
        at = new Date(now()).toISOString();
      // A clock set back mustn't reopen an older file: the chain goes on in the newest.
      const to = head.newest && head.newest > file ? head.newest : file;
      // A file begins by naming the end of the one before it.
      if (to !== head.file)
        put(to, head, { at, do: 'file', file: to, before: head.h, ...(head.mended ? { mended: true } : {}) }, true);
      put(to, head, { at, ...entry, ...(head.mended ? { mended: true } : {}) }, kind !== 'look');
      return true;
    } catch (err) {
      heads.delete(kind);
      console.error('trail:', String(err.message || err));
      return false;
    }
  }

  /** Old files go whole, and the trail says which, with the end of each, so that what follows still adds up. */
  function prune() {
    const t = now(),
      keep = (f, per, days) =>
        Date.parse(per === 10 ? f.slice(-16, -6) : `${f.slice(-13, -6)}-01`) +
          (per === 10 ? DAY : 31 * DAY) +
          days * DAY >
        t;
    try {
      for (const f of fs.readdirSync(dir))
        if (/^place-\d{4}-\d\d-\d\d\.jsonl$/.test(f) && !keep(f, 10, PLACE_DAYS - 1)) fs.unlinkSync(path.join(dir, f));
      for (const [kind, k] of Object.entries(KINDS))
        for (const file of filesOf(dir, kind)) {
          // Never the file the chain goes on from.
          if (keep(file, k.per, k.keep) || file >= (headOf(kind).file ?? '')) break;
          const { x } = lastOf(file);
          if (!append('grant', { do: 'file-deleted', file, last: x?.h ?? '', entries: x?.entry.n ?? 0 })) return;
          fs.unlinkSync(path.join(dir, file));
        }
    } catch (err) {
      if (err.code !== 'ENOENT') console.error('trail:', String(err.message || err));
    }
  }
  function today() {
    const d = new Date(now()).toISOString().slice(0, 10);
    if (d === day) return;
    day = d;
    counts = new Map();
    full = new Set();
    prune();
  }
  const space = () => {
    if (now() - free.at > 60_000) {
      try {
        free = { at: now(), bytes: room() };
      } catch {
        free = { at: now(), bytes: Infinity };
      }
    }
    return free.bytes;
  };

  /** The budgets an entry counts for: [[name, the most in it]]. The first is the narrowest: a connection, a card or key, or a person's own presses. */
  function budgetsOf(kind, e) {
    const { each, all } = L[kind],
      whose = e.who || '',
      guest = !!whose && !isOwner(whose),
      few = (n) => (guest ? Math.min(n, L.guest) : n);
    const runs =
      ['key', 'site', 'api', 'web', 'use', 'card-off'].includes(e.do) || (e.do === 'answer' && e.by !== 'person');
    // A guest's AIs (own.js) have budgets of their own, so that they can't stop the owner's.
    if (guest && e.conn)
      return [
        [e.conn, few(each)],
        [`all connections ${whose}`, few(all)],
        ['all guests’ connections', L.guests],
      ];
    const own = e.conn
      ? [
          [e.conn, each],
          ['all connections', all],
        ]
      : runs
        ? [
            [`card ${e.card || e.key || ''} ${whose}`.trim(), few(each)],
            [`all cards ${whose}`.trim(), few(all)],
          ]
        : [[`desk ${whose}`.trim(), few(each)]];
    return guest ? [...own, ['all guests', L.guests]] : own;
  }
  /** Whether there's room for one more of a kind in these budgets today. */
  function fits(kind, budgets) {
    const n = (name) => counts.get(`${kind} ${name}`) || 0;
    if (space() < (kind === 'look' ? L.roomToLook : L.roomToAct) || budgets.some(([name, most]) => n(name) >= most))
      return false;
    for (const [name] of budgets) counts.set(`${kind} ${name}`, n(name) + 1);
    return true;
  }
  /** Where a call came from, and whose account was refused: kept apart from the entry, and not for long. */
  function place(id, where) {
    const n = counts.get('places') || 0,
      got = plain(where || {});
    if (!Object.keys(got).length || n >= L.places || space() < L.roomToLook) return;
    counts.set('places', n + 1);
    try {
      write(`place-${day}.jsonl`, `${JSON.stringify({ id, at: new Date(now()).toISOString(), ...got })}\n`, false);
    } catch {}
  }
  /** place: { ip, account }. Answers the entry's id, or '' when it wasn't written. */
  function add(kind, { place: where, ...e }, must) {
    today();
    if (via.getStore()) e.via = via.getStore();
    const id = /^[0-9a-f]{16}$/.test(e.id) ? e.id : newId(),
      budgets = budgetsOf(kind, e),
      ends = e.phase === 'end';
    // The end of a step that was written down is always let in: there are never more of them than beginnings.
    if (!ends && !fits(kind, budgets)) {
      if (!must && !full.has(`${kind} ${budgets[0][0]}`)) {
        full.add(`${kind} ${budgets[0][0]}`);
        append(kind, { do: 'left-out', of: budgets[0][0] });
      }
      return '';
    }
    if (lost && append('act', { do: 'lost', entries: lost })) lost = 0;
    if (!append(kind, { id, ...plainly(e) })) {
      if (!must) lost++;
      return '';
    }
    if (where) place(id, where);
    return id;
  }
  const plainly = (e) =>
    Object.fromEntries(
      Object.entries(e)
        .filter(([k]) => !['id', 'n', 'h', 'at', 'mended'].includes(k))
        .map(([k, v]) => [k, plain(v)])
        .filter(([, v]) => v !== undefined),
    );

  /** Written down before it's done, or not done. kind: 'act', or 'grant' for something allowed from now on. */
  function act(e, kind = 'act') {
    const id = add(kind, e, true);
    if (!id) throw new Unwritten();
    return id;
  }
  const look = (e) => add('look', e, false);
  const tell = (e, kind = 'act') => add(kind, e, false);

  // ---------- refused at the door ----------
  let shut = null; // the refusals of this minute: { why → times }
  /** Someone was refused. The first is written at once, and the rest of that minute together, so that guessing can't fill the disk. */
  function refused(why, where) {
    if (shut) {
      shut.whys[why] = (shut.whys[why] || 0) + 1;
      if (shut.places++ < 20) place(shut.id, where);
      return;
    }
    const id = tell({ do: 'refused', why, conn: 'door', place: where }, 'door');
    shut = { id, whys: {}, places: 1 };
    setTimeout(() => {
      const { whys } = shut;
      shut = null;
      if (Object.keys(whys).length) tell({ do: 'refused', more: whys, after: id, conn: 'door' }, 'door');
    }, 60_000).unref();
  }

  /** A step with a beginning and an end. go() does it, and answers { status }, with the id of what it made, if anything. safer: it's done whatever the trail says. */
  async function around(e, go, { safer = false, kind = 'act' } = {}) {
    const id = safer ? tell({ ...e, phase: 'begin' }, kind) : act({ ...e, phase: 'begin' }, kind);
    let r,
      ended = 'failed',
      made;
    try {
      r = await go();
      ended = r?.status === 200 ? 'done' : 'refused';
      if (ended === 'done' && r.id && /^[a-z0-9-]{1,40}$/.test(r.id)) made = [r.id];
      return r;
    } finally {
      if (id) tell({ id, do: e.do, phase: 'end', ended, made }, kind);
    }
  }
  /** What is done in go() is marked as done from there: 'room', a program with a pass of its own (rooms.js). */
  const within = (from, go) => via.run(from, go);
  return { act, look, tell, refused, around, within };
}

/** For a Hetu without a trail (a copy on a computer, a test): nothing is written, and nothing stops. */
export const NO_TRAIL = {
  act: () => '',
  look: () => '',
  tell: () => '',
  refused: () => {},
  around: (e, go) => go(),
  within: (from, go) => go(),
};
