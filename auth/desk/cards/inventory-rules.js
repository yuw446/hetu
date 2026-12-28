// The rules of the inventory cards (inventory.js), and of the server that keeps what they show (src/cards/inventory.js). No page in here.

/** The most of everything. */
export const MOST = {
  items: 5000,
  boxes: 500,
  codes: 2000, // boxes ever made: a code is never given twice
  text: 4_000_000, // bytes of all the words together, since the whole inventory is read at once
  photos: 8, // on one item
  photo: 1_000_000, // bytes
  name: 200,
  notes: 5000, // as many as in Invento, and as many tags
  tags: 30,
  tag: 40,
  qty: 99_999,
  paid: 1e9,
};
/** The cards there are: which part of the inventory one shows. */
export const PARTS = {
  boxes: { name: 'Boxes', about: 'Where your items are' },
  items: { name: 'My items', about: 'Everything you keep, or what’s in one box' },
  item: { name: 'One item', about: 'The one you picked, to change' },
  add: { name: 'Add an item', about: 'A photo, tags, how many and which box' },
};
export const isPart = (v) => typeof v === 'string' && Object.hasOwn(PARTS, v);

/** The four of them, joined: pick a box and its items show, pick an item and it opens. */
export const INVENTORY = {
  panes: [
    { id: 'boxes', app: 'inventory', part: 'boxes', x: 0, y: 0, w: 312, h: 432 },
    { id: 'add', app: 'inventory', part: 'add', x: 0, y: 456, w: 312, h: 504 },
    { id: 'items', app: 'inventory', part: 'items', x: 384, y: 0, w: 480, h: 960 },
    { id: 'item', app: 'inventory', part: 'item', x: 936, y: 0, w: 384, h: 960 },
  ],
  cables: [
    { from: 'boxes', out: 'box', to: 'items', in: 'box' },
    { from: 'boxes', out: 'box', to: 'add', in: 'box' },
    { from: 'items', out: 'item', to: 'item', in: 'item' },
  ],
};

/** Tags made tidy: one line each, none twice however it's written. */
export function cleanTags(list) {
  const out = new Map();
  for (const t of list) {
    const tag = String(t ?? '')
      .replace(/[\s,]+/g, ' ')
      .trim()
      .slice(0, MOST.tag);
    if (tag && !out.has(tag.toLowerCase())) out.set(tag.toLowerCase(), tag);
  }
  return [...out.values()].slice(0, MOST.tags);
}
/** What an item is called: its name, else its tags. */
export const titleOf = (x) => x.name || x.tags.join(', ') || 'No name';
export const boxTitle = (b) => b.name || b.code;

/** Items in no box, as a pick beside the ids of boxes. */
export const LOOSE = 'none';
/** The items in the box that was picked (null: all of them) that have every word typed in their name, tags or notes. */
export function shown(items, { box = null, typed = '' } = {}) {
  const words = typed.toLowerCase().split(/\s+/).filter(Boolean);
  return items.filter((x) => {
    if (box !== null && (box === LOOSE ? x.box !== null : x.box !== box)) return false;
    const all = [x.name, ...x.tags, x.notes].join('\n').toLowerCase();
    return words.every((w) => all.includes(w));
  });
}
/** The tags in use, the most used first. */
export function tagsIn(items) {
  const n = new Map();
  for (const x of items) for (const t of x.tags) n.set(t, (n.get(t) || 0) + 1);
  return [...n].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([t]) => t);
}
/** A price as typed, "12.5" or "$12.50": a number, null for none, or undefined when it isn't one. */
export function priceOf(text) {
  const t = text.trim().replace(/^[^\d.,-]+/, '');
  if (!t) return text.trim() ? undefined : null;
  if (!/^(\d{1,3}(,\d{3})+|\d+)?(\.\d*)?$/.test(t) || !/\d/.test(t)) return undefined;
  const n = Math.round(Number(t.replaceAll(',', '')) * 100) / 100;
  return n <= MOST.paid ? n : undefined;
}
export const countOf = (n, one, more = `${one}s`) => `${n.toLocaleString('en-US')} ${n === 1 ? one : more}`;

/** Where the server answers for it, and where it gives a photo. */
export const AT = '/desk/api/inventory';
export const photoAt = (id, small = false) => `${AT}/photos/${id}${small ? '/small' : ''}`;

/** Which part of the inventory a card shows, and the cords between those cards, for a page that took them out because it doesn't know that card (boards/layout.js). */
export function keepInventory(sent, stored, sameCord) {
  const had = new Map((stored.panes || []).filter((p) => p.app === 'inventory').map((p) => [p.id, p]));
  if (!had.size || !Array.isArray(sent.panes)) return sent;
  const there = new Set(sent.panes.map((p) => p?.id)),
    cables = Array.isArray(sent.cables) ? sent.cables : [];
  return {
    ...sent,
    panes: sent.panes.map((p) => (had.has(p?.id) && !p.part ? { ...p, part: had.get(p.id).part } : p)),
    cables: [
      ...cables,
      ...(stored.cables || []).filter(
        (c) => had.has(c.from) && there.has(c.from) && there.has(c.to) && !cables.some((x) => x && sameCord(x, c)),
      ),
    ],
  };
}
