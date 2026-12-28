// What item cards (items.js) and the server (src/cards/items.js) both have to know: which of an app's items a card stands for, and what
// they are as text. An item is { id, name, qty, tags, notes, url, box, box_name, photo }; box is '' for one in none. No page is needed to read this file.
//
// A list holds the items picked by hand (picks). With follow, it also takes in every item that has its box and tags (none is any), now
// and later, but those left out by hand (skips).

export const FROM = new Set(['invento']); // the apps whose items can be cards
export const ITEM_ID = /^[1-9]\d{0,14}$/,
  MOST_PICKS = 300,
  MAX_TAGS = 12;
export const isItemCard = (p) => p?.app === 'item' || p?.app === 'items';

/** Whether an item is in the box and has all the tags. */
export const fits = (item, { box = '', tags = [] } = {}) =>
  (!box || item.box === box) && tags.every((t) => item.tags.includes(t));
const words = (s) =>
  String(s || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .split(/\s+/)
    .filter(Boolean);
/** Whether every word typed is somewhere in the item's name, tags or notes. */
export function found(item, typed) {
  const all = words([item.name, ...item.tags, item.notes].join(' ')).join(' ');
  return words(typed).every((w) => all.includes(w));
}
/** The items as they're listed: by name, as a person would sort them. */
export const inOrder = (items) =>
  [...items].sort(
    (a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }) || a.id - b.id,
  );

/** The items a card shows, those it lost (gone, as they were last seen) after the others. shelf: { items, gone }. */
export function itemsOf(p, { items = [], gone = [] }) {
  const lost = (id) => {
    const g = gone.find((x) => x.id === id);
    return g ? [{ ...g, gone: true }] : [];
  };
  if (p.app === 'item') {
    const it = items.find((x) => x.id === p.item);
    return it ? [it] : lost(p.item);
  }
  const picks = new Set(p.picks || []),
    skips = new Set(p.skips || []);
  return [
    ...inOrder(items.filter((x) => picks.has(x.id) || (p.follow && fits(x, p) && !skips.has(x.id)))),
    ...[...picks].flatMap(lost),
  ];
}

const line = (s) => String(s).replace(/\s+/g, ' ').trim();
const facts = (x) =>
  [
    `${x.qty} ${x.qty === 1 ? 'piece' : 'pieces'}`,
    x.box_name && `in ${line(x.box_name)}`,
    x.tags.length && `tagged ${x.tags.map(line).join(', ')}`,
    x.gone && 'no longer in Invento',
  ]
    .filter(Boolean)
    .join('; ');
/** What a card gives out, for a note or a Semantic card. */
export function asText(p, shelf) {
  const all = itemsOf(p, shelf);
  if (p.app === 'item')
    return all.map((x) => [`${line(x.name)} (${facts(x)})`, x.notes.trim()].filter(Boolean).join('\n\n')).join('');
  return all.map((x) => `- ${line(x.name)} (${facts(x)})${x.notes.trim() ? `: ${line(x.notes)}` : ''}`).join('\n');
}

/** What a board keeps of such a card, leaving out what isn't right (layout.js). */
export function itemFields(p) {
  if (!FROM.has(p.from)) return {};
  const ids = (v) =>
      [...new Set((Array.isArray(v) ? v : []).map(String).filter((x) => ITEM_ID.test(x)))].slice(0, MOST_PICKS),
    some = (k, v) => (v.length ? { [k]: v } : {}),
    ok = (v) => ITEM_ID.test(String(v ?? ''));
  if (p.app === 'item') return { from: p.from, ...(ok(p.item) ? { item: String(p.item) } : {}) };
  return {
    from: p.from,
    ...(ok(p.box) ? { box: String(p.box) } : {}),
    ...some(
      'tags',
      (Array.isArray(p.tags) ? p.tags : [])
        .filter((t) => typeof t === 'string' && t.trim() && t.length <= 100)
        .slice(0, MAX_TAGS),
    ),
    ...some('picks', ids(p.picks)),
    ...(p.follow === true ? { follow: true, ...some('skips', ids(p.skips)) } : {}),
  };
}
