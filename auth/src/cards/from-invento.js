// A person's own things from the Invento app, copied into their inventory here (inventory.js) when they press for it on the Boxes card.
//
// Hetu only looks in Invento: the four tools below read, and nothing else is ever called, so everything there stays as it is. It looks as the person who pressed, with a
// token that ends within a minute (passAs in people/core.js), so Invento decides what they see. Only inventories of their own are copied, not those shared with them.
//
// desk_inv_brought remembers what came, so that pressing again brings only what's new: a thing comes once, also when it was removed or changed here since. The photos come
// one by one through the page, which makes them smaller as it does any photo; until an item's are all here, it's on the list of those to go on with.
import crypto from 'node:crypto';
import { makeOwnApps } from '../agents/own-apps.js';
import { MOST, cleanTags } from '../../desk/cards/inventory-rules.js';
import { kindOf } from './pictures.js';

const LOOKS = new Set(['whoami', 'list_boxes', 'search_items', 'view_photos']);
const LIST = 500, // items Invento gives of one inventory
  INVENTORIES = 10,
  LINE = 6; // looks and copies that wait for the one before, of everyone
const FULL = `Your things in Invento have more words than fit in an inventory here, ${MOST.text / 1e6} MB.`;
const AWAY = /^Invento (can’t be reached|didn’t answer|isn’t open)|too busy/; // what makeOwnApps says when Invento itself said nothing
const bytesOf = (...words) => words.reduce((n, w) => n + Buffer.byteLength(w), 0);
const no = (status, error) => ({ status, error });
const text = (v, most = 5000) => (typeof v === 'string' ? v.slice(0, most) : '');
const list = (v) => (Array.isArray(v) ? v.filter((x) => x && typeof x === 'object') : []);

/** use(email, tool, args): what Invento's tool answers that person, as an MCP result. inventory: from makeInventory. */
export function makeFromInvento({ db, inventory, use, now = Date.now }) {
  db.exec(`CREATE TABLE IF NOT EXISTS desk_inv_brought (email TEXT NOT NULL, kind TEXT NOT NULL, was TEXT NOT NULL, id INTEGER NOT NULL, key TEXT NOT NULL,
    photos INTEGER NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (email, kind, was))`); // was: what it's called in Invento. photos: 1 while some are still to come
  const q = {
    all: db.prepare('SELECT kind, was, id, photos FROM desk_inv_brought WHERE email = ? ORDER BY rowid'),
    item: db.prepare("SELECT was, key, photos FROM desk_inv_brought WHERE email = ? AND kind = 'item' AND id = ?"),
    add: db.prepare(
      'INSERT INTO desk_inv_brought (email, kind, was, id, key, photos, at) VALUES (?, ?, ?, ?, ?, ?, ?)',
    ),
    done: db.prepare("UPDATE desk_inv_brought SET photos = 0 WHERE email = ? AND kind = 'item' AND id = ?"),
  };
  class Unread extends Error {}
  async function ask(email, tool, args = {}) {
    if (!LOOKS.has(tool)) throw new Error(`${tool} isn’t only a look`);
    const r = await use(email, tool, args);
    if (r.isError) throw new Unread(text(r.content?.[0]?.text, 300) || 'Invento can’t be reached just now.');
    return r;
  }
  async function facts(...of) {
    const r = await ask(...of);
    try {
      return JSON.parse(r.content[0].text) || {};
    } catch {
      throw new Unread('Invento’s answer can’t be read.');
    }
  }
  class Full extends Error {}
  const failed = (e) => {
    if (e instanceof Unread) return no(502, e.message);
    if (e instanceof Full) return no(409, FULL);
    throw e;
  };
  /** One look or copy at a time, for everyone: all that someone has in Invento is a lot to hold in this service's 256 MB. The others wait, two of each person's at most. */
  const line = []; // who's in it, the one whose turn it is too
  let last = Promise.resolve();
  async function inTurn(e, does) {
    if (line.length >= LINE || line.filter((x) => x === e).length >= 2)
      return no(503, 'Hetu is busy with this just now. Try again in a moment.');
    line.push(e);
    const mine = last.then(() => does(e));
    last = mine.then(
      () => {},
      () => {},
    );
    try {
      return await mine;
    } catch (err) {
      return failed(err);
    } finally {
      line.splice(line.indexOf(e), 1);
    }
  }

  /** An item of Invento's as it fits here, and whether anything of it had to change for that. */
  function fitting(x) {
    const name = x.named === false ? '' : text(x.title),
      notes = text(x.notes, MOST.notes + 1),
      tags = (Array.isArray(x.tags) ? x.tags : []).filter((t) => typeof t === 'string'),
      whole = Number.isInteger(x.qty) && x.qty >= 1 && x.qty <= MOST.qty,
      price = typeof x.purchase_price === 'number' ? x.purchase_price : null,
      paid = price !== null && price >= 0 && price <= MOST.paid ? price : null;
    return {
      fields: {
        name: name.slice(0, MOST.name),
        tags: cleanTags(tags),
        qty: whole ? x.qty : Math.min(Math.max(Math.trunc(x.qty) || 1, 1), MOST.qty),
        paid,
        notes: notes.slice(0, MOST.notes),
      },
      cut: name.length > MOST.name || notes.length > MOST.notes || tags.length > MOST.tags || !whole || paid !== price,
    };
  }
  /** All that's theirs in Invento, and which of it hasn't come yet. It stops once the new words are more than an inventory holds. notes: keep those too. */
  async function look(e, notes) {
    const own = list((await facts(e, 'whoami')).inventories).filter((v) => v.yours === true && Number.isInteger(v.id)),
      had = new Map(q.all.all(e).map((x) => [`${x.kind} ${x.was}`, x])),
      boxes = [],
      items = [],
      fresh = (kind, x) => !had.has(`${kind} ${x.was}`);
    let bytes = 0;
    const weigh = (kind, x, ...words) => {
      if (fresh(kind, x)) bytes += bytesOf(...words);
      if (bytes > MOST.text) throw new Full();
      return x;
    };
    let more = own.length > INVENTORIES;
    for (const v of own.slice(0, INVENTORIES)) {
      const inv = String(v.id),
        its = (x) => x.inventory_id === v.id;
      for (const b of list((await facts(e, 'list_boxes', { inventory: inv })).boxes).filter(its)) {
        const code = text(b.code, 40);
        if (!code) continue;
        const [name, place] = [b.name, b.place].map((s) => text(s, MOST.name));
        boxes.push(weigh('box', { was: `${inv}/${code}`, code, name, place }, name, place));
      }
      const got = list((await facts(e, 'search_items', { inventory: inv, limit: LIST })).items);
      more ||= got.length >= LIST;
      for (const x of got.filter(its)) {
        if (!Number.isInteger(x.id)) continue;
        const { fields, cut } = fitting(x),
          item = {
            was: String(x.id),
            fields: notes ? fields : null,
            cut,
            box: x.box?.code ? `${inv}/${text(x.box.code, 40)}` : null,
            photos: x.photos === 'yes' || (Array.isArray(x.photos) && x.photos.length > 0),
          };
        items.push(weigh('item', item, fields.name, JSON.stringify(fields.tags), fields.notes));
      }
    }
    // Invento gives the ones that changed last first. The oldest gets the lowest number here, so that the list is in the order they were made.
    items.sort((a, b) => Number(a.was) - Number(b.was));
    const newItems = items.filter((x) => fresh('item', x));
    return {
      more,
      bytes,
      here: items.length - newItems.length,
      boxes,
      newBoxes: boxes.filter((x) => fresh('box', x)),
      newItems,
    };
  }
  /** The items that came and still miss photos: { id, name }. */
  function waiting(e) {
    const there = new Map(inventory.read(e).items.map((x) => [x.id, x.name || x.tags.join(', ')]));
    return q.all
      .all(e)
      .filter((x) => x.kind === 'item' && x.photos && there.has(x.id))
      .map((x) => ({ id: x.id, name: there.get(x.id) }));
  }

  /** What would come if they pressed now. Nothing is changed. */
  const plan = (email) =>
    inTurn(String(email).toLowerCase(), async (e) => {
      const { more, here, boxes, newBoxes, newItems } = await look(e, false),
        inside = new Map(),
        fresh = new Set(newBoxes),
        known = new Set(boxes.map((b) => b.was));
      for (const x of newItems) inside.set(x.box, (inside.get(x.box) || 0) + 1);
      return {
        status: 200,
        boxes: boxes
          .map((b) => ({ code: b.code, name: b.name, items: inside.get(b.was) || 0, fresh: fresh.has(b) }))
          .filter((b) => b.fresh || b.items),
        loose: newItems.filter((x) => !known.has(x.box)).length,
        items: newItems.length,
        photos: newItems.filter((x) => x.photos).length,
        here,
        more,
        waiting: waiting(e).length,
      };
    });

  /** Bring in the boxes and the items that haven't come yet, all of them or, when they don't fit, none. */
  const bring = (email) => inTurn(String(email).toLowerCase(), async (e) => put(e, await look(e, true)));
  /** Counted once for all of them, since counting what someone keeps takes long. Nothing else can come between here: it all happens at once. */
  function put(e, { newBoxes, newItems, bytes }) {
    const none = inventory.fits(e, {
      boxes: newBoxes.length,
      items: newItems.length,
      bytes: bytes + 32 * newBoxes.length,
    });
    if (none && (newBoxes.length || newItems.length)) return no(409, none);
    const cut = [],
      add = (b, code) => {
        const r = inventory.change(e, b, { code, counted: true });
        if (r.status !== 200) throw r;
        return r.id;
      };
    db.exec('SAVEPOINT invento');
    try {
      const had = new Map(q.all.all(e).map((x) => [`${x.kind} ${x.was}`, x.id])),
        there = new Set(inventory.read(e).boxes.map((b) => b.id));
      const keep = (kind, was, key, id, photos) => {
        q.add.run(e, kind, was, id, key, photos ? 1 : 0, now());
        had.set(`${kind} ${was}`, id);
      };
      for (const b of newBoxes) {
        const key = crypto.randomBytes(16).toString('hex'),
          id = add({ do: 'box-add', key, name: b.name, place: b.place }, b.code);
        there.add(id);
        keep('box', b.was, key, id, false);
      }
      for (const x of newItems) {
        const key = crypto.randomBytes(16).toString('hex'),
          { fields } = x,
          box = had.get(`box ${x.box}`);
        if (x.cut) cut.push(fields.name || fields.tags.join(', ') || 'No name');
        keep('item', x.was, key, add({ do: 'item-add', key, ...fields, box: there.has(box) ? box : null }), x.photos);
      }
      db.exec('RELEASE invento');
    } catch (err) {
      db.exec('ROLLBACK TO invento; RELEASE invento');
      if (err?.error) return err;
      throw err;
    }
    return {
      status: 200,
      boxes: newBoxes.length,
      items: newItems.length,
      cut: cut.slice(0, 20),
      photos: waiting(e),
    };
  }

  /** The nth photo of an item that came, from 0: { bytes, id, of }, or { of } alone when it isn't one that can come. id is what it's called here, the same each time, so that
   *  one sent twice is one. rest: neither it nor those after it can come, because Invento gives them only together with all before them, and that's too much. It has the item's key in it, which nobody is told, so that nobody else can take that name first. */
  async function photo(email, item, n) {
    const e = String(email).toLowerCase(),
      row = Number.isInteger(item) && q.item.get(e, item);
    if (!row || !Number.isInteger(n) || n < 0 || n >= MOST.photos) return no(404, 'That photo isn’t there.');
    const get = (max) => ask(e, 'view_photos', { item_id: Number(row.was), max }),
      idsOf = (r) => (/\(ids ([\d, ]+)\)$/.exec(text(r.content?.[0]?.text))?.[1] || '').split(', ').filter(Boolean);
    let r;
    try {
      r = await get(n + 1);
    } catch (err) {
      if (!(err instanceof Unread) || AWAY.test(err.message)) return failed(err); // worth trying again
      if (/not found/i.test(err.message)) return { status: 200, of: 0 }; // it was removed there since
      const first = n ? await get(1).catch(() => null) : null;
      return { status: 200, of: Math.max(first ? idsOf(first).length : 0, n + 1), rest: true };
    }
    const ids = idsOf(r),
      part = r.content?.[n + 1],
      bytes = part?.type === 'image' && typeof part.data === 'string' ? Buffer.from(part.data, 'base64') : null;
    if (!ids[n] || !bytes || !kindOf(bytes)) return { status: 200, of: ids.length };
    const id = crypto.createHash('sha256').update(`${row.key} ${ids[n]}`).digest('hex').slice(0, 32);
    return { status: 200, of: ids.length, id, bytes };
  }
  /** That item's photos are here, those that can be. */
  function done(email, item) {
    if (Number.isInteger(item)) q.done.run(String(email).toLowerCase(), item);
    return { status: 200 };
  }
  return { plan, bring, photo, done };
}

/** The inventory with this in it, as inventory.invento. passAs: from core.js. A list and a photo at a time are what it takes, one at a time for everyone, since this service has 256 MB. */
export function withInvento(inventory, { db, passAs, fetchImpl }) {
  const apps = makeOwnApps({
      passFor: ({ email }, name) => passAs(email, name),
      fetchImpl,
      limits: { together: 1, each: 2, waitMs: 20_000, answer: 10 * 1024 * 1024, callMs: 30_000 },
    }),
    app = { name: 'invento', label: 'Invento' },
    use = (email, its, args) => apps.use({ email }, { app, its, names: [], effect: 'looks' }, args);
  return { ...inventory, invento: makeFromInvento({ db, inventory, use }) };
}
