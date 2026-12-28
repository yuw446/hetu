// Finding the names of things in a text, for the words in a note that are marked (words.js). The graph service has the same finder for what
// mentions what (../../src/names.js), and test/words.test.js checks that the two stay the same. No page is needed to read this file.

/** The things an Entry card can stand for, by their id in the graph. */
export const THING_ID = /^(invento:(item|box)|garden:thought|erb:(herb|formula)|pieces:note):[A-Za-z0-9_-]{1,80}$/;
/** What each kind is called, and its icon. */
export const KINDS = {
  item: ['Item', 'box'],
  box: ['Box', 'box'],
  thought: ['Thought', 'sprout'],
  herb: ['Herb', 'flower'],
  formula: ['Formula', 'cup'],
  note: ['Note', 'note'],
  task: ['Task', 'checklist'],
  card: ['Card', 'board'],
};
/** The card on a board that an address leads to, with the version its link is kept on: { card, v }, or null. here: this Hetu's own address. */
export function cardAt(href, here) {
  let u;
  try {
    u = new URL(href);
  } catch {
    return null;
  }
  const card = u.searchParams.get('card'),
    v = u.searchParams.get('v') || '';
  return u.origin === here &&
    u.pathname === '/' &&
    !u.searchParams.has('code') &&
    /^[a-z0-9][a-z0-9-]{0,39}$/.test(card || '')
    ? { card, v: /^\d{1,6}$/.test(v) ? Number(v) : 0 }
    : null;
}
export const cardUrl = (card, here, v = 0) => `${here}/?card=${card}${v ? `&v=${v}` : ''}`;
export const APP_OF = { invento: 'Invento', garden: 'the garden', erb: 'erb' };
const plain = (s) =>
  String(s || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
/** The things that fit what was typed, the likeliest first: named so, beginning so, then with every word somewhere in the names. One marked first goes before others that fit as well. */
export function lookUp(things, typed, most = 6) {
  const q = plain(typed).trim(),
    words = q.split(/\s+/).filter(Boolean);
  if (!q) return [];
  const rank = (x) => {
    const all = [x.label, ...x.names].map(plain);
    return all.includes(q)
      ? 0
      : all.some((n) => n.startsWith(q))
        ? 1
        : words.every((w) => all.some((n) => n.includes(w)))
          ? 2
          : 3;
  };
  return things
    .map((x) => [rank(x), x])
    .filter(([r]) => r < 3)
    .sort((a, b) => a[0] - b[0] || !!b[1].first - !!a[1].first || a[1].label.length - b[1].label.length)
    .slice(0, most)
    .map(([, x]) => x);
}

/**
 * things: [{ id, names }]. Answers find(text): [{ start, end, ids }], in order. The longest name wins, so 桂枝汤 isn't also 桂枝, and one name
 * can be several things'. Chinese has no spaces, so hanzi match inside text; other letters only as whole words.
 */
export function makeFinder(things) {
  const letter = (c) => c !== undefined && /[\p{L}\p{N}]/u.test(c) && !/\p{Script=Han}/u.test(c),
    first = new Map(),
    byName = new Map();
  for (const { id, names } of things)
    for (const name of names) {
      const k = name.toLowerCase();
      if (!byName.has(k)) byName.set(k, new Set());
      byName.get(k).add(id);
    }
  for (const [name, ids] of byName) {
    const k = name.slice(0, 2);
    if (!first.has(k)) first.set(k, []);
    first.get(k).push({ name, ids: [...ids], open: letter(name[0]), shut: letter(name.at(-1)) });
  }
  for (const list of first.values()) list.sort((a, b) => b.name.length - a.name.length);
  return (text) => {
    const low = String(text).toLowerCase(),
      found = [];
    if (low.length !== String(text).length) return found; // a rare letter that changes length: places would be off
    for (let i = 0; i < low.length; i++) {
      const x = first
        .get(low.slice(i, i + 2))
        ?.find(
          (n) =>
            low.startsWith(n.name, i) && !(n.open && letter(low[i - 1])) && !(n.shut && letter(low[i + n.name.length])),
        );
      if (x) {
        found.push({ start: i, end: i + x.name.length, ids: x.ids });
        i += x.name.length - 1;
      }
    }
    return found;
  };
}
