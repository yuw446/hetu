// The room a custom card asked for and was given (README, "Room a card asks for"): pieces of up to 200,000 characters, each under a name, apart from what
// hetu.save keeps. Nothing goes in before a yes on the desk, and taking the yes back deletes nothing: the card can still read and delete, and add nothing.
//
// - The yes is for one card with one artifact and says how much. New versions of its code keep it, since nothing leaves by it. It ends when code from a file or a
//   link comes into the artifact, and when they take back that the code runs (made.js).
// - No tool of an agent's reads, lists or gives this, and it's in no older save, board file, pack, copy or website.
import { gzip, gunzip } from 'node:zlib';
import { promisify } from 'node:util';
import { MB, MOST_ROOM, PIECES, SAVES, NAMES } from '../../desk/custom/room.js';

const pack = promisify(gzip),
  unpack = promisify(gunzip);
const CARD = /^[a-z0-9][a-z0-9-]{0,39}$/;
const NAMED = /^[\p{L}\p{M}\p{N} _.:/-]+$/u; // letters of any language, digits, and what a path or a date is written with
const named = (x) => typeof x === 'string' && x.length <= NAMES && NAMED.test(x);
const bad = (error, status = 400) => ({ status, error });

/** full(email, bytes): why this many more bytes don't fit, or ''. onCard(email, card): the artifact on a card that's on a board, or null. */
export function makeRoom({ db, now = Date.now, full = () => '', onCard }) {
  // most: bytes it may keep, 0 once that was taken back. bytes: as the card counts them, its JSON and the piece's name. size: packed, as it's kept.
  db.exec(`CREATE TABLE IF NOT EXISTS desk_made_rooms (email TEXT NOT NULL, card TEXT NOT NULL, made TEXT NOT NULL, most INTEGER NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (email, card));
    CREATE TABLE IF NOT EXISTS desk_made_store (email TEXT NOT NULL, card TEXT NOT NULL, name TEXT NOT NULL, bytes INTEGER NOT NULL, size INTEGER NOT NULL, at INTEGER NOT NULL, doc BLOB NOT NULL,
      PRIMARY KEY (email, card, name))`);
  const q = {
    room: db.prepare('SELECT made, most, at FROM desk_made_rooms WHERE email = ? AND card = ?'),
    give: db.prepare('INSERT OR REPLACE INTO desk_made_rooms (email, card, made, most, at) VALUES (?, ?, ?, ?, ?)'),
    end: db.prepare('UPDATE desk_made_rooms SET most = 0 WHERE email = ? AND card = ?'),
    endMade: db.prepare('UPDATE desk_made_rooms SET most = 0 WHERE email = ? AND made = ?'),
    sum: db.prepare('SELECT COUNT(*) AS n, SUM(bytes) AS bytes FROM desk_made_store WHERE email = ? AND card = ?'),
    list: db.prepare('SELECT name, bytes, at FROM desk_made_store WHERE email = ? AND card = ? ORDER BY name'),
    size: db.prepare('SELECT bytes, size FROM desk_made_store WHERE email = ? AND card = ? AND name = ?'),
    get: db.prepare('SELECT doc FROM desk_made_store WHERE email = ? AND card = ? AND name = ?'),
    set: db.prepare(
      'INSERT OR REPLACE INTO desk_made_store (email, card, name, bytes, size, at, doc) VALUES (?, ?, ?, ?, ?, ?, ?)',
    ),
    drop: db.prepare('DELETE FROM desk_made_store WHERE email = ? AND card = ? AND name = ?'),
    empty: db.prepare('DELETE FROM desk_made_store WHERE email = ? AND card = ?'),
    forget: db.prepare('DELETE FROM desk_made_rooms WHERE email = ? AND card = ?'),
    cards: db.prepare('SELECT card, at FROM desk_made_rooms WHERE email = ?'),
  };
  const who = (email) => String(email).toLowerCase(),
    GONE = 'That card isn’t here any more.',
    NONE = 'This card has no room of its own yet.';
  /** The card's room, if it was given to the artifact that's on it now. */
  const roomOf = (e, card) => {
    const on = CARD.test(card) ? onCard(e, card) : null,
      r = on && q.room.get(e, card);
    return { on, r: r?.made === on?.id ? r : null };
  };
  const figures = (e, card, r) => {
    const s = r ? q.sum.get(e, card) : null;
    return { most: r?.most || 0, at: r?.at || 0, used: Number(s?.bytes || 0), n: Number(s?.n || 0) };
  };
  /** { most, at, used, n } of a card: bytes it may keep, since when, what it keeps, and in how many pieces. */
  const about = (email, card) => figures(who(email), card, roomOf(who(email), card).r);
  function list(email, card) {
    const e = who(email),
      { on, r } = roomOf(e, card);
    if (!on) return bad(GONE, 404);
    return {
      status: 200,
      ...figures(e, card, r),
      pieces: r ? q.list.all(e, card).map((x) => ({ name: x.name, size: x.bytes, at: x.at })) : [],
    };
  }
  /** Their yes: this card may keep so many MB. asked: the artifact that was on it when they were asked. */
  function give(email, card, mb, asked) {
    const e = who(email),
      { on, r } = roomOf(e, card);
    if (!on) return bad(GONE, 404);
    if (asked !== on.id) return bad('Another card’s code is here now. Look at it again.', 409);
    if (!Number.isInteger(mb) || mb < 1 || mb > MOST_ROOM) return bad(`A card can have 1 to ${MOST_ROOM} MB.`);
    if (!r) q.empty.run(e, card); // what another artifact kept on this card isn't this one's to read
    q.give.run(e, card, on.id, mb * MB, now());
    return { status: 200, ...about(e, card) };
  }
  function end(email, card) {
    const e = who(email);
    if (!roomOf(e, card).on) return bad(GONE, 404);
    q.end.run(e, card);
    return { status: 200, ...about(e, card) };
  }
  /** Keep a piece. value: as JSON text. */
  async function set(email, card, piece) {
    const e = who(email),
      { name, value } = piece || {};
    if (!named(name)) return bad(`A piece’s name is 1 to ${NAMES} letters, digits, spaces and any of _ . : / -`);
    if (typeof value !== 'string' || value.length > SAVES) return bad(`A piece holds ${SAVES} characters.`, 413);
    try {
      JSON.parse(value);
    } catch {
      return bad('That isn’t JSON.');
    }
    if (!roomOf(e, card).r?.most) return { ...bad(NONE, 403), ...about(e, card) };
    const doc = await pack(value);
    // Looked at only now, all at once: while it was packed another piece may have come in, or the yes been taken back.
    const { on, r } = roomOf(e, card);
    if (!on) return bad(GONE, 404);
    if (!r?.most) return { ...bad(NONE, 403), ...about(e, card) };
    const had = q.size.get(e, card, name),
      is = figures(e, card, r),
      bytes = Buffer.byteLength(value) + Buffer.byteLength(name);
    if (!had && is.n >= PIECES) return { ...bad(`A card can keep ${PIECES} pieces.`, 413), ...is };
    // What's smaller than before always goes in, also when there's no room.
    if (bytes > (had?.bytes || 0) && is.used - (had?.bytes || 0) + bytes > r.most)
      return { ...bad(`This card’s ${r.most / MB} MB are full.`, 413), ...is };
    const no = full(e, doc.length - (had?.size || 0));
    if (no) return { ...bad(no, 413), ...is };
    q.set.run(e, card, name, bytes, doc.length, now(), doc);
    return { status: 200, ...about(e, card) };
  }
  /** One piece: { value }, as JSON text, or null when there's none by that name. */
  async function get(email, card, name) {
    const e = who(email),
      { on, r } = roomOf(e, card);
    if (!on) return bad(GONE, 404);
    const x = r && named(name) ? q.get.get(e, card, name) : null;
    return { status: 200, value: x ? (await unpack(x.doc)).toString() : null };
  }
  function drop(email, card, name) {
    const e = who(email),
      { on, r } = roomOf(e, card);
    if (!on) return bad(GONE, 404);
    if (r && named(name)) q.drop.run(e, card, name);
    return { status: 200, ...about(e, card) };
  }
  return {
    about,
    list,
    give,
    end,
    /** The same for every card with this artifact, also those that are closed just now. */
    endMade: (email, made) => void q.endMade.run(who(email), made),
    set,
    get,
    drop,
    /** All it keeps, by their press. What it was given stays. */
    empty: (email, card) => void q.empty.run(who(email), card),
    /** The card is gone for good. */
    forget: (email, card) => {
      q.empty.run(who(email), card);
      q.forget.run(who(email), card);
    },
    /** Those that have room or had it: [{ card, at }]. */
    cards: (email) => q.cards.all(who(email)),
  };
}
