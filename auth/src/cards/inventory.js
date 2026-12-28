// The inventory: boxes, the things in them and their photos (desk/cards/inventory.js). Each person has their own, kept by their address, and only they can
// read or change it. It belongs to the person and not to a card or a board, so closing a card loses nothing and several cards show the same things.
// The Invento app is something else: its items are shown by items.js, and copied into this one when someone asks for it (from-invento.js).
//
// The photos are files in DATA_DIR/inventory, so they're in the nightly backup: one at a good size, and a small one for lists. What's removed can be put back
// for a week; then it goes for good, and its photos with it.
import fs from 'node:fs';
import path from 'node:path';
import { MOST, cleanTags } from '../../desk/cards/inventory-rules.js';
import { kindOf } from './pictures.js';

const GONE = 7 * 24 * 3600_000,
  SMALL = 48 * 1024, // a small photo comes in one piece
  ID = /^[0-9a-f]{32}$/;
const no = (status, error) => ({ status, error });
const whole = (v, lo, hi) => Number.isInteger(v) && v >= lo && v <= hi;
const line = (v, most) => typeof v === 'string' && v.length <= most;
/** Words as they're kept: without characters nobody can see, each of which takes six in an answer. */
const plain = (v) => v.replace(/[\0-\x08\x0b\x0c\x0e-\x1f\x7f]/g, ''); // eslint-disable-line no-control-regex
const heavy = (...words) => words.reduce((n, w) => n + Buffer.byteLength(w), 0);

export function makeInventory({ db, dir, now = Date.now, noRoom = () => '' }) {
  db.exec(`CREATE TABLE IF NOT EXISTS desk_inv (email TEXT PRIMARY KEY, rev INTEGER NOT NULL, next INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS desk_inv_boxes (email TEXT NOT NULL, id INTEGER NOT NULL, key TEXT NOT NULL, code TEXT NOT NULL, name TEXT NOT NULL, place TEXT NOT NULL, at INTEGER NOT NULL, gone INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (email, id));
    CREATE TABLE IF NOT EXISTS desk_inv_items (email TEXT NOT NULL, id INTEGER NOT NULL, key TEXT NOT NULL, name TEXT NOT NULL, tags TEXT NOT NULL, qty INTEGER NOT NULL, paid REAL, notes TEXT NOT NULL, box INTEGER, at INTEGER NOT NULL, gone INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (email, id));
    CREATE TABLE IF NOT EXISTS desk_inv_photos (id TEXT PRIMARY KEY, email TEXT NOT NULL, item INTEGER NOT NULL, size INTEGER NOT NULL, place REAL NOT NULL);
    CREATE INDEX IF NOT EXISTS desk_inv_photos_item ON desk_inv_photos (email, item);`);
  const q = {
    state: db.prepare('SELECT rev, next FROM desk_inv WHERE email = ?'),
    begin: db.prepare('INSERT OR IGNORE INTO desk_inv (email, rev, next) VALUES (?, 0, 1)'),
    bump: db.prepare('UPDATE desk_inv SET rev = rev + 1 WHERE email = ?'),
    take: db.prepare('UPDATE desk_inv SET next = next + 1 WHERE email = ? RETURNING next - 1 AS id'),
    boxes: db.prepare('SELECT id, code, name, place FROM desk_inv_boxes WHERE email = ? AND gone = 0 ORDER BY id'),
    box: db.prepare('SELECT * FROM desk_inv_boxes WHERE email = ? AND id = ?'),
    codes: db.prepare('SELECT COUNT(*) AS n FROM desk_inv_boxes WHERE email = ?'),
    code: db.prepare('SELECT 1 FROM desk_inv_boxes WHERE email = ? AND code = ?'),
    lastCode: db.prepare(
      "SELECT COALESCE(MAX(CAST(SUBSTR(code, 3) AS INTEGER)), 0) AS n FROM desk_inv_boxes WHERE email = ? AND code GLOB 'H-[0-9]*' AND LENGTH(code) < 8",
    ),
    addBox: db.prepare(
      'INSERT INTO desk_inv_boxes (email, id, key, code, name, place, at) VALUES (?, ?, ?, ?, ?, ?, ?)',
    ),
    setBox: db.prepare('UPDATE desk_inv_boxes SET name = ?, place = ? WHERE email = ? AND id = ?'),
    boxGone: db.prepare('UPDATE desk_inv_boxes SET gone = ? WHERE email = ? AND id = ?'),
    items: db.prepare('SELECT * FROM desk_inv_items WHERE email = ? AND gone = 0 ORDER BY id DESC'),
    item: db.prepare('SELECT * FROM desk_inv_items WHERE email = ? AND id = ?'),
    addItem: db.prepare(
      'INSERT INTO desk_inv_items (email, id, key, name, tags, qty, paid, notes, box, at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    ),
    setItem: db.prepare(
      'UPDATE desk_inv_items SET name = ?, tags = ?, qty = ?, paid = ?, notes = ?, box = ? WHERE email = ? AND id = ?',
    ),
    itemGone: db.prepare('UPDATE desk_inv_items SET gone = ? WHERE email = ? AND id = ?'),
    count: {
      items: db.prepare('SELECT COUNT(*) AS n FROM desk_inv_items WHERE email = ?'),
      boxes: db.prepare('SELECT COUNT(*) AS n FROM desk_inv_boxes WHERE email = ? AND gone = 0'),
    },
    byKey: {
      items: db.prepare('SELECT id FROM desk_inv_items WHERE email = ? AND key = ?'),
      boxes: db.prepare('SELECT id FROM desk_inv_boxes WHERE email = ? AND key = ?'),
    },
    text: db.prepare(`SELECT
      (SELECT COALESCE(SUM(octet_length(name) + octet_length(tags) + octet_length(notes)), 0) FROM desk_inv_items WHERE email = ?1) +
      (SELECT COALESCE(SUM(octet_length(name) + octet_length(place)), 0) FROM desk_inv_boxes WHERE email = ?1) AS n`),
    photos: db.prepare('SELECT id, item FROM desk_inv_photos WHERE email = ? ORDER BY place, rowid'),
    photosOf: db.prepare('SELECT * FROM desk_inv_photos WHERE email = ? AND item = ? ORDER BY place, rowid'),
    photo: db.prepare('SELECT * FROM desk_inv_photos WHERE id = ? AND email = ?'),
    known: db.prepare('SELECT 1 FROM desk_inv_photos WHERE id = ?'),
    addPhoto: db.prepare('INSERT INTO desk_inv_photos (id, email, item, size, place) VALUES (?, ?, ?, ?, ?)'),
    grow: db.prepare('UPDATE desk_inv_photos SET size = ? WHERE id = ?'),
    place: db.prepare('UPDATE desk_inv_photos SET place = ? WHERE id = ?'),
    dropPhoto: db.prepare('DELETE FROM desk_inv_photos WHERE id = ?'),
    oldItems: db.prepare('SELECT email, id FROM desk_inv_items WHERE gone > 0 AND gone < ?'),
    oldBoxes: db.prepare('SELECT email, id FROM desk_inv_boxes WHERE gone > 0 AND gone < ?'),
    dropItem: db.prepare('DELETE FROM desk_inv_items WHERE email = ? AND id = ?'),
    emptyBox: db.prepare('UPDATE desk_inv_items SET box = NULL WHERE email = ? AND box = ?'),
    blankBox: db.prepare("UPDATE desk_inv_boxes SET name = '', place = '' WHERE email = ? AND id = ?"),
  };
  const who = (email) => String(email).toLowerCase(),
    at = (id) => path.join(dir, id),
    AT_ONCE = 10, // photos of one person on their way
    coming = new Map(); // a photo's id → what came of it so far
  const drop = (id) => {
    for (const end of ['', '.small', '.part']) fs.rmSync(at(id + end), { force: true });
  };
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });

  /** Once a day: what was removed a week ago goes for good, and files that are no photo's. A box's row stays without its words, so that its code, which may be on a
   *  label, is never given to another. */
  function tidy() {
    const before = now() - GONE;
    for (const { email, id } of q.oldItems.all(before)) {
      for (const f of q.photosOf.all(email, id)) {
        q.dropPhoto.run(f.id);
        drop(f.id);
      }
      q.dropItem.run(email, id);
    }
    for (const { email, id } of q.oldBoxes.all(before)) {
      q.emptyBox.run(email, id);
      q.blankBox.run(email, id);
    }
    for (const f of fs.readdirSync(dir)) {
      const id = f.split('.')[0];
      if (!coming.has(id) && !q.known.get(id)) drop(id);
    }
  }
  tidy();

  /** An item as the page gets it. there(id): whether that box is there. */
  const shape = ({ id, name, tags, qty, paid, notes, box }, there, photos) => ({
    id,
    name,
    tags: JSON.parse(tags),
    qty,
    paid,
    notes,
    box: box !== null && there(box) ? box : null, // one in a box that was removed is in none, and back in it when the box is
    photos,
  });
  /** All of it, or { same: true } when nothing changed since that revision. */
  function read(email, since = null) {
    const e = who(email),
      rev = q.state.get(e)?.rev ?? 0;
    if (since !== null && Number(since) === rev) return { status: 200, rev, same: true };
    const boxes = q.boxes.all(e),
      there = new Set(boxes.map((b) => b.id)),
      photos = new Map();
    for (const f of q.photos.all(e)) photos.set(f.item, [...(photos.get(f.item) || []), f.id]);
    const items = q.items.all(e).map((x) => shape(x, (id) => there.has(id), photos.get(x.id) || []));
    return { status: 200, rev, boxes, items };
  }
  /** What one change did: { item } or { box } as it is now, or null for one that's gone. Nothing of it when items changed with their box: then the page reads it all. */
  function changed(e, kind, what, id) {
    if (kind === 'box') {
      if (what === 'remove' || what === 'back') return {};
      const { code, name, place } = q.box.get(e, id);
      return { box: { id, code, name, place } };
    }
    const x = q.item.get(e, id);
    if (!x || x.gone) return { item: null };
    const there = (box) => q.box.get(e, box)?.gone === 0;
    return {
      item: shape(
        x,
        there,
        q.photosOf.all(e, id).map((f) => f.id),
      ),
    };
  }
  /** Why this many more bytes of words don't fit, or ''. Fewer always do. */
  const tooMuch = (e, more) =>
    more > 0 && q.text.get(e).n + more > MOST.text
      ? `All the words of an inventory together take at most ${MOST.text / 1e6} MB. Shorten some notes first.`
      : '';

  /** The fields of an item that were sent, over those it has: { fields } or { error }. */
  function fieldsOf(e, b, had) {
    const x = { ...had };
    if (b.name !== undefined) {
      if (!line(b.name, MOST.name)) return { error: `A name has at most ${MOST.name} characters.` };
      x.name = plain(b.name).trim();
    }
    if (b.notes !== undefined) {
      if (!line(b.notes, MOST.notes)) return { error: `Notes have at most ${MOST.notes} characters.` };
      x.notes = plain(b.notes);
    }
    if (b.tags !== undefined) {
      if (!Array.isArray(b.tags) || b.tags.length > MOST.tags)
        return { error: `An item has at most ${MOST.tags} tags.` };
      x.tags = JSON.stringify(cleanTags(b.tags.map((t) => (typeof t === 'string' ? plain(t) : t))));
    }
    if (b.qty !== undefined) {
      if (!whole(b.qty, 1, MOST.qty)) return { error: `The pieces are a whole number from 1 to ${MOST.qty}.` };
      x.qty = b.qty;
    }
    if (b.paid !== undefined) {
      if (b.paid !== null && !(typeof b.paid === 'number' && b.paid >= 0 && b.paid <= MOST.paid))
        return { error: 'That isn’t a price.' };
      x.paid = b.paid === null ? null : Math.round(b.paid * 100) / 100;
    }
    if (b.box !== undefined) {
      const box = b.box === null ? null : whole(b.box, 1, 1e9) && q.box.get(e, b.box);
      if (box !== null && (!box || box.gone)) return { error: 'That box isn’t there any more.' };
      x.box = b.box;
    }
    return { fields: x };
  }
  const KEY = /^[0-9a-f]{16,32}$/;
  /** Why so many new boxes and items, with so many bytes of words together, don't fit, or ''. */
  function fits(email, { boxes, items, bytes }) {
    const e = who(email);
    if (items && q.count.items.get(e).n + items > MOST.items) return `An inventory has at most ${MOST.items} items.`;
    if (boxes && q.count.boxes.get(e).n + boxes > MOST.boxes) return `An inventory has at most ${MOST.boxes} boxes.`;
    if (boxes && q.codes.get(e).n + boxes > MOST.codes)
      return `At most ${MOST.codes} boxes are ever made here, and there aren’t enough codes left.`;
    return tooMuch(e, bytes) || noRoom(e, bytes) || '';
  }

  const DOES = {
    'item-add': (e, b, had, { counted }) => {
      if (!KEY.test(b.key ?? '')) return no(400, 'That isn’t an item.');
      const twice = !counted && q.byKey.items.get(e, b.key);
      if (twice) return { id: twice.id }; // sent again because its answer got lost
      if (!counted && q.count.items.get(e).n >= MOST.items)
        return no(409, `An inventory has at most ${MOST.items} items.`);
      const { error, fields: x } = fieldsOf(e, b, { name: '', tags: '[]', qty: 1, paid: null, notes: '', box: null });
      if (error) return no(400, error);
      const more = heavy(x.name, x.tags, x.notes),
        full = !counted && (tooMuch(e, more) || noRoom(e, more));
      if (full) return no(409, full);
      const { id } = q.take.get(e);
      q.addItem.run(e, id, b.key, x.name, x.tags, x.qty, x.paid, x.notes, x.box, now());
      return { id };
    },
    'item-set': (e, b, had) => {
      const { error, fields: x } = fieldsOf(e, b, had);
      if (error) return no(400, error);
      // Words of what's there always save, as everywhere in Hetu, up to the most of them (people/allowance.js). 507: the page keeps what was typed.
      const full = tooMuch(e, heavy(x.name, x.tags, x.notes) - heavy(had.name, had.tags, had.notes));
      if (full) return no(507, full);
      q.setItem.run(x.name, x.tags, x.qty, x.paid, x.notes, x.box, e, had.id);
      return { id: had.id };
    },
    'item-remove': (e, b, had) => (q.itemGone.run(now(), e, had.id), { id: had.id }),
    'item-back': (e, b, had) => (q.itemGone.run(0, e, had.id), { id: had.id }),
    'box-add': (e, b, had, { code: given = '', counted }) => {
      if (!KEY.test(b.key ?? '')) return no(400, 'That isn’t a box.');
      const twice = !counted && q.byKey.boxes.get(e, b.key);
      if (twice) return { id: twice.id };
      if (!counted && q.count.boxes.get(e).n >= MOST.boxes)
        return no(409, `An inventory has at most ${MOST.boxes} boxes.`);
      if (!counted && q.codes.get(e).n >= MOST.codes)
        return no(409, `${MOST.codes} boxes were made here, and there are no more codes.`);
      const { name = '', place = '' } = b;
      if (!line(name, MOST.name) || !line(place, MOST.name)) return no(400, 'That name is too long.');
      const words = [plain(name).trim(), plain(place).trim()],
        full = !counted && (tooMuch(e, heavy(...words)) || noRoom(e, heavy(b.key, ...words)));
      if (full) return no(409, full);
      const { id } = q.take.get(e),
        code = given && !q.code.get(e, given) ? given : `H-${String(q.lastCode.get(e).n + 1).padStart(3, '0')}`; // H, so that none is taken for one of Invento's
      q.addBox.run(e, id, b.key, code, ...words, now());
      return { id };
    },
    'box-set': (e, b, had) => {
      const { name = had.name, place = had.place } = b;
      if (!line(name, MOST.name) || !line(place, MOST.name)) return no(400, 'That name is too long.');
      const words = [plain(name).trim(), plain(place).trim()],
        full = tooMuch(e, heavy(...words) - heavy(had.name, had.place));
      if (full) return no(507, full);
      q.setBox.run(...words, e, had.id);
      return { id: had.id };
    },
    'box-remove': (e, b, had) => (q.boxGone.run(now(), e, had.id), { id: had.id }),
    'box-back': (e, b, had) => (q.boxGone.run(0, e, had.id), { id: had.id }),
    'photo-first': (e, b) => {
      const f = ID.test(b.photo ?? '') && q.photo.get(b.photo, e);
      if (!f) return no(404, 'That photo isn’t there any more.');
      q.place.run(q.photosOf.all(e, f.item)[0].place - 1, f.id);
      return { id: f.item };
    },
    'photo-remove': (e, b) => {
      const f = ID.test(b.photo ?? '') && q.photo.get(b.photo, e);
      if (!f) return no(404, 'That photo isn’t there any more.');
      q.dropPhoto.run(f.id);
      drop(f.id);
      return { id: f.item };
    },
  };
  /** One change: { do, id, …fields }. Answers { id, was, rev, item or box }: what it did (changed), to put into the inventory as it was at the revision before.
   *  more, for things that come together (from-invento.js), and never from the page: { code } for a new box that has one on its label already, and
   *  { counted: true } when fits said yes to all of them, so that nothing is counted again for each. */
  function change(email, b, more = {}) {
    const e = who(email),
      does = typeof b?.do === 'string' && Object.hasOwn(DOES, b.do) ? DOES[b.do] : null;
    if (!does) return no(400, 'That isn’t a change Hetu knows.');
    let had = null;
    const [kind, what] = b.do.split('-');
    if (what !== 'add' && kind !== 'photo') {
      had = whole(b.id, 1, 1e9) && q[kind].get(e, b.id);
      const back = what === 'back';
      // A box whose week is over has lost its words, and its items: there's nothing to put back.
      if (!had || (!back && had.gone) || (back && had.gone && had.gone < now() - GONE))
        return no(404, `That ${kind} isn’t there any more.`);
    }
    q.begin.run(e);
    const r = does(e, b, had, more);
    if (r.error) return r;
    q.bump.run(e);
    const { rev } = q.state.get(e);
    return { status: 200, id: r.id, was: rev - 1, rev, ...changed(e, kind, what, r.id) };
  }

  /** One piece of a photo, in order: from is where it goes, size how large it will be. The last one makes it the item's. */
  function addPhoto(email, id, item, from, size, bytes) {
    const e = who(email);
    if (!ID.test(id) || !whole(size, 1, Number.MAX_SAFE_INTEGER) || !whole(from, 0, size) || !bytes.length)
      return no(400, 'That isn’t a piece of a photo.');
    if (size > MOST.photo) return no(413, 'That photo is too big.');
    for (const [k, c] of coming)
      if (c.at < now() - 10 * 60_000) {
        coming.delete(k);
        drop(k);
      }
    const have = q.photo.get(id, e);
    if (have) return have.item === item ? { status: 200, size, done: true } : no(409, 'That photo is here already.');
    let c = coming.get(id);
    if (from === 0 && !c) {
      if (q.known.get(id)) return no(409, 'That photo is here already.');
      const x = whole(item, 1, 1e9) && q.item.get(e, item);
      if (!x || x.gone) return no(404, 'That item isn’t there any more.');
      const more = [...coming.values()].filter((y) => y.email === e && y.item === item).length;
      if (q.photosOf.all(e, item).length + more >= MOST.photos)
        return no(409, `An item has at most ${MOST.photos} photos.`);
      const none = noRoom(e, size + SMALL);
      if (none) return no(409, none);
      // Each person has places of their own, so that one who leaves many unfinished doesn't keep the others waiting.
      if ([...coming.values()].filter((y) => y.email === e).length >= AT_ONCE)
        return no(429, 'Too many photos at once. Try again in a moment.');
      coming.set(id, (c = { email: e, item, whole: size, size: 0, at: now() }));
      fs.writeFileSync(at(`${id}.part`), '', { mode: 0o600 });
    }
    if (!c || c.email !== e || c.item !== item) return no(409, 'Start that photo again.');
    if (from + bytes.length <= c.size) return { status: 200, size: c.size }; // sent twice: its answer got lost
    const fail = (status, error) => {
      coming.delete(id);
      drop(id);
      return no(status, error);
    };
    if (size !== c.whole || from !== c.size || from + bytes.length > size) return fail(409, 'Start that photo again.');
    if (from === 0) c.kind = kindOf(bytes);
    fs.appendFileSync(at(`${id}.part`), bytes);
    c.size += bytes.length;
    if (c.size < size) return { status: 200, size: c.size };
    if (c.kind !== 'image/jpeg') return fail(400, 'That isn’t a photo Hetu can use.'); // the page sends JPEGs
    const x = q.item.get(e, item);
    if (!x) return fail(404, 'That item isn’t there any more.');
    fs.renameSync(at(`${id}.part`), at(id));
    coming.delete(id);
    q.addPhoto.run(id, e, item, size, (q.photosOf.all(e, item).at(-1)?.place ?? 0) + 1);
    q.bump.run(e);
    return { status: 200, size, done: true };
  }
  /** The small one of a photo that's here, in one piece. */
  function addSmall(email, id, bytes) {
    const f = ID.test(id) && q.photo.get(id, who(email));
    if (!f) return no(404, 'That photo isn’t there any more.');
    if (bytes.length > SMALL || kindOf(bytes) !== 'image/jpeg') return no(400, 'That isn’t a small photo.');
    if (!fs.existsSync(at(`${id}.small`))) {
      fs.writeFileSync(at(`${id}.small`), bytes, { mode: 0o600 });
      q.grow.run(f.size + bytes.length, id);
    }
    return { status: 200 };
  }
  /** A photo's file, for its owner: { path, size, kind }, or null. small: the one for lists, or the other while there's none. */
  function file(email, id, small = false) {
    if (!ID.test(id) || !q.photo.get(id, who(email))) return null;
    const one = [small && at(`${id}.small`), at(id)].find((p) => p && fs.existsSync(p));
    return one ? { path: one, size: fs.statSync(one).size, kind: 'image/jpeg' } : null;
  }
  return { read, change, fits, addPhoto, addSmall, file, tidy };
}
