// The items on item cards (desk/cards/items.js): Invento's, as Hetu's graph has them. The graph service on this server reads Invento; this asks
// it at most once a minute, however many pages and cards want them, and keeps the last answer in auth.db. So a card still says what it knew
// when the graph or Invento is down, and an item that's deleted in Invento still has its card, with the day it was last seen.
//
// They're one person's, so nobody else is given any (may), also not another owner. A photo isn't copied: the page asks Invento for it, which decides who may see it.
import { asText, isItemCard } from '../../desk/cards/items-rules.js';

const FRESH = 55_000,
  PHOTO = /^[\w-][\w.-]{0,199}$/,
  HOUR = 3600_000;

/** read(): the graph's answer, { ok, at, boxes, items }, or it throws. */
export function makeItems({ db, desk, read, may = () => true, now = Date.now, log = console }) {
  db.exec('CREATE TABLE IF NOT EXISTS desk_items (id INTEGER PRIMARY KEY CHECK (id = 1), doc TEXT NOT NULL)');
  const save = db.prepare(
    'INSERT INTO desk_items (id, doc) VALUES (1, ?) ON CONFLICT(id) DO UPDATE SET doc = excluded.doc',
  );
  // gone: items that were there and aren't now, each with seen, when it last was.
  let shelf = JSON.parse(db.prepare('SELECT doc FROM desk_items WHERE id = 1').get()?.doc || 'null') || {
    at: null,
    boxes: [],
    items: [],
    gone: [],
  };
  let ok = false,
    asked = -Infinity,
    running = null,
    saved = '',
    savedAt = -Infinity;

  const photo = (x) => {
    if (!PHOTO.test(x.photo || '')) return '';
    try {
      return new URL(`/photos/${x.photo}`, x.url).href;
    } catch {
      return '';
    }
  };
  const clean = (x) => ({
    id: String(x.id),
    name: String(x.name || ''),
    qty: Number(x.qty) || 0,
    tags: (x.tags || []).map(String),
    notes: String(x.notes || ''),
    url: /^https?:\/\//.test(x.url) ? x.url : '',
    box: String(x.box || ''),
    box_name: String(x.box_name || ''),
    photo: photo(x),
  });
  /** The items that cards on this person's boards stand for by name. */
  const onCards = (e) =>
    new Set(
      desk
        .look(e)
        .flatMap((b) =>
          b.layout.panes.filter(isItemCard).flatMap((p) => (p.app === 'item' ? [p.item] : p.picks || [])),
        ),
    );

  async function ask(e) {
    asked = now();
    let r;
    try {
      r = await read();
    } catch (err) {
      ok = false;
      log.warn?.(`items not read: ${err.message || err}`);
      return;
    }
    ok = !!r.ok;
    const items = (r.items || []).map(clean),
      here = new Set(items.map((x) => x.id));
    let gone = shelf.gone.filter((x) => !here.has(x.id));
    // Only an answer from Invento itself says that something was deleted.
    if (ok) {
      const seen = shelf.at || r.at,
        lost = shelf.items
          .filter((x) => !here.has(x.id) && !gone.some((g) => g.id === x.id))
          .map((x) => ({ ...x, seen }));
      if (lost.length || gone.length) {
        const on = onCards(e);
        gone = [...gone, ...lost].filter((x) => on.has(x.id));
      }
    }
    shelf = {
      at: r.at || shelf.at,
      boxes: (r.boxes || []).map((b) => ({ id: String(b.id), code: String(b.code || ''), name: String(b.name || '') })),
      items,
      gone,
    };
    const what = JSON.stringify([shelf.boxes, items, gone]);
    if (what !== saved || now() - savedAt > HOUR) {
      save.run(JSON.stringify(shelf));
      saved = what;
      savedAt = now();
    }
  }
  /** Read them again if that's a minute ago. Those who ask meanwhile share one answer. */
  const fresh = (email) => {
    if (!running && now() - asked < FRESH) return null;
    return (running ??= ask(String(email).toLowerCase()).finally(() => {
      running = null;
    }));
  };

  /** What a page needs for its cards and for choosing items. */
  async function state(email) {
    if (!may(email)) return { status: 200, ok: false, at: null, boxes: [], items: [], gone: [] };
    await fresh(email);
    return { status: 200, ok, ...shelf };
  }
  /** What a card gives out. null: nothing has ever been read. */
  async function textOf(email, p) {
    if (!may(email)) return null;
    await fresh(email);
    return shelf.at ? asText(p, shelf) : null;
  }
  return { state, textOf };
}

/** Asks the graph on this server, or null when the two don't know each other. */
export function itemsReader(cfg, fetchImpl = fetch) {
  const token = String(cfg.ADMIN_TOKEN || '').trim(),
    base = String(cfg.GRAPH_URL || 'http://127.0.0.1:8792').replace(/\/$/, '');
  return token
    ? async () => {
        const r = await fetchImpl(`${base}/api/items?fresh=1`, {
          headers: { authorization: `Bearer ${token}` },
          signal: AbortSignal.timeout(20_000),
        });
        if (!r.ok) throw new Error(`the graph answered ${r.status}`);
        return r.json();
      }
    : null;
}
