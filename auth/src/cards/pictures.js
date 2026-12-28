// The pictures that Picture cards made (ai.js). They cost money, so unlike a still from a webcam they are kept: each card's
// last ones, as files beside the database, and so in the nightly backup. Only the person whose card made one can open it.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const EACH = 20; // pictures kept for a card
const BIGGEST = 4 * 1024 * 1024; // bytes of one
const WIDEST = 4096; // pixels along a side: a small file can still be a huge picture, too much for a phone
const HELD = 100 * 1024 * 1024; // bytes of a person's that custom cards may hold on to
const HOLDS = 200; // pictures one custom card may hold on to
export const PICTURE = /^[0-9a-f]{32}$/;

/** What kind of picture these bytes are, by how they begin, or '' when it isn't one Hetu shows. Nobody's word is taken for it. */
export function kindOf(b) {
  if (b.length > 100 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b.length > 100 && b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])))
    return 'image/png';
  if (b.length > 100 && b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP')
    return 'image/webp';
  return '';
}

/** How large the picture in these bytes says it is, { w, h }, or null when it doesn't say. */
export function sizeOf(b) {
  const kind = kindOf(b);
  if (kind === 'image/png') return { w: b.readUInt32BE(16), h: b.readUInt32BE(20) };
  if (kind === 'image/webp') {
    const part = b.toString('latin1', 12, 16);
    if (part === 'VP8X') return { w: b.readUIntLE(24, 3) + 1, h: b.readUIntLE(27, 3) + 1 };
    if (part === 'VP8L') {
      const n = b.readUInt32LE(21);
      return { w: (n & 0x3fff) + 1, h: ((n >>> 14) & 0x3fff) + 1 };
    }
    return part === 'VP8 ' ? { w: b.readUInt16LE(26) & 0x3fff, h: b.readUInt16LE(28) & 0x3fff } : null;
  }
  // A JPEG is a row of parts, each with its length. The one that starts the picture has its size.
  for (let i = 2; kind && i + 9 < b.length && b[i] === 0xff;) {
    const mark = b[i + 1];
    if (mark === 0xff) {
      i++;
      continue;
    }
    if (mark >= 0xc0 && mark <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(mark))
      return { h: b.readUInt16BE(i + 5), w: b.readUInt16BE(i + 7) };
    if (mark === 0xda || mark === 0xd9) break;
    i += 2 + Math.max(2, b.readUInt16BE(i + 2));
  }
  return null;
}

/** dir: the folder for the files. noRoom(email, bytes): why that many more don't fit in what this person may keep, or '' (allowance.js). */
export function makePictures({ db, dir, now = Date.now, noRoom = () => '', held = HELD }) {
  db.exec(`CREATE TABLE IF NOT EXISTS desk_pictures (id TEXT PRIMARY KEY, email TEXT NOT NULL, card TEXT NOT NULL, at INTEGER NOT NULL, kind TEXT NOT NULL, size INTEGER NOT NULL);
    CREATE INDEX IF NOT EXISTS desk_pictures_card ON desk_pictures (email, card, at);
    CREATE TABLE IF NOT EXISTS desk_pictures_held (email TEXT NOT NULL, card TEXT NOT NULL, id TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (email, card, id))`);
  const q = {
    add: db.prepare('INSERT INTO desk_pictures (id, email, card, at, kind, size) VALUES (?, ?, ?, ?, ?, ?)'),
    get: db.prepare('SELECT * FROM desk_pictures WHERE id = ? AND email = ?'),
    card: db.prepare('SELECT * FROM desk_pictures WHERE email = ? AND card = ? ORDER BY at DESC, rowid DESC'),
    all: db.prepare('SELECT * FROM desk_pictures WHERE email = ? ORDER BY at, rowid'),
    drop: db.prepare('DELETE FROM desk_pictures WHERE id = ?'),
    orphan: db.prepare("UPDATE desk_pictures SET card = '' WHERE id = ?"),
    hold: db.prepare('INSERT OR IGNORE INTO desk_pictures_held (email, card, id, at) VALUES (?, ?, ?, ?)'),
    letGo: db.prepare('DELETE FROM desk_pictures_held WHERE email = ? AND card = ? AND id = ?'),
    held: db.prepare('SELECT * FROM desk_pictures_held WHERE email = ? ORDER BY at, rowid'),
  };
  const who = (email) => String(email).toLowerCase(),
    at = (id) => path.join(dir, id);
  function drop(r) {
    q.drop.run(r.id);
    fs.rmSync(at(r.id), { force: true });
  }
  /** The pictures that custom cards hold on to. */
  const heldBy = (e) => new Set(q.held.all(e).map((r) => r.id));

  /** Keep a picture for a card. inUse: the ids that cards show now, which stay whatever happens. Answers its id, or '' when it isn't a picture. */
  function add(email, card, bytes, inUse = new Set()) {
    const e = who(email),
      kind = bytes.length <= BIGGEST ? kindOf(bytes) : '',
      size = kind && sizeOf(bytes);
    if (!size || !(size.w > 0 && size.w <= WIDEST && size.h > 0 && size.h <= WIDEST)) return '';
    const id = crypto.randomBytes(16).toString('hex');
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    fs.writeFileSync(at(id), bytes, { mode: 0o600 });
    q.add.run(id, e, card, now(), kind, bytes.length);
    const stays = new Set([...inUse, ...heldBy(e)]);
    for (const r of q.card
      .all(e, card)
      .filter((x) => !stays.has(x.id) || inUse.has(x.id))
      .slice(EACH))
      if (!stays.has(r.id)) drop(r);
    return id;
  }
  /** Why there's no room for one more, or ''. Asked before one is paid for: one that was made is always kept. */
  const full = (email) => noRoom(who(email), BIGGEST);
  const has = (email, id) => PICTURE.test(String(id)) && !!q.get.get(String(id), who(email));
  /** Where a picture is, { path, kind, size, starts: its first bytes in base64 }, or null when this person has none by that id. It isn't read
   *  in whole: several at once would be too much for this server's memory. */
  function file(email, id) {
    const r = PICTURE.test(String(id)) ? q.get.get(String(id), who(email)) : null;
    if (!r) return null;
    let f = null;
    try {
      f = fs.openSync(at(r.id));
      const b = Buffer.alloc(12);
      fs.readSync(f, b, 0, 12, 0);
      return { path: at(r.id), kind: r.kind, size: fs.fstatSync(f).size, starts: b.toString('base64') };
    } catch {
      return null;
    } finally {
      if (f !== null) fs.closeSync(f);
    }
  }
  /** Forget those of a card that's gone. One that a custom card holds on to stays, without a card of its own. */
  const forget = (email, card) => {
    const e = who(email),
      had = heldBy(e);
    for (const r of q.card.all(e, card))
      if (had.has(r.id)) q.orphan.run(r.id);
      else drop(r);
  };
  const cards = (email) => [
    ...new Set(
      q.all
        .all(who(email))
        .map((r) => r.card)
        .filter(Boolean),
    ),
  ];

  // ---------- what custom cards hold on to (made.js) ----------
  /** The last pictures of these Picture cards, oldest first: [{ id, card, at }]. */
  const last = (email, ids) =>
    ids
      .flatMap((card) => q.card.all(who(email), card).slice(0, EACH).reverse())
      .sort((a, b) => a.at - b.at)
      .map(({ id, card, at: when }) => ({ id, card, at: when }));
  /** Hold on to a picture for a custom card, past the last ones of the card that made it. Answers whether it does: '' or what's wrong. */
  function hold(email, card, id) {
    const e = who(email),
      all = q.held.all(e);
    if (all.some((r) => r.card === card && r.id === id)) return '';
    if (!has(e, id)) return 'gone';
    const ids = new Set([...all.map((r) => r.id), id]);
    if (
      all.filter((r) => r.card === card).length >= HOLDS ||
      q.all.all(e).reduce((n, r) => n + (ids.has(r.id) ? r.size : 0), 0) > held
    )
      return 'full';
    q.hold.run(e, card, id, now());
    return '';
  }
  /** Let go of some of them, or of all. One whose own card is gone, or has made many since, goes for good, unless it's in use (as for add). */
  function letGo(email, card, ids = holds(email, card), inUse = new Set()) {
    const e = who(email);
    for (const id of ids) {
      q.letGo.run(e, card, String(id));
      const r = q.get.get(String(id), e);
      if (
        r &&
        !inUse.has(r.id) &&
        !heldBy(e).has(r.id) &&
        !(
          r.card &&
          q.card
            .all(e, r.card)
            .slice(0, EACH)
            .some((x) => x.id === r.id)
        )
      )
        drop(r);
    }
  }
  const holds = (email, card) =>
    q.held
      .all(who(email))
      .filter((r) => r.card === card)
      .map((r) => r.id);
  /** The custom cards that hold some: card → when it last took one. */
  const holders = (email) => new Map(q.held.all(who(email)).map((r) => [r.card, r.at]));
  /** Everyone with a custom card that holds on to pictures. */
  const people = () =>
    db
      .prepare('SELECT DISTINCT email FROM desk_pictures_held')
      .all()
      .map((r) => r.email);
  return { add, full, has, file, forget, cards, last, hold, letGo, holds, holders, people };
}
