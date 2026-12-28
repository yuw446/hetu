// What things are called, and finding those names in a text: for the linker's guessed MENTIONS (linker.js) and for the desk's notes, which
// mark the same names as they read (../auth/desk/notes/words-rules.js has the same finder: each service carries its own files).
import { norm } from './text.js';

export const MIN_NAME = 6;
const props = (n) => (typeof n.props === 'string' ? JSON.parse(n.props || '{}') : n.props || {});
const HAN = /\p{Script=Han}/gu;
/** Whether a name says enough to be found in running text: six letters, or two hanzi. */
export const nameOk = (s) => {
  const t = norm(s).replace(/[^\p{L}\p{N}]/gu, ''),
    han = (t.match(HAN) || []).length;
  return [...t].length - han + 3 * han >= MIN_NAME;
};
/** An item's name without what follows its first comma or bracket ("Hot glue gun, orange"), when that still says what it is. */
const short = (name) => {
  const s = name.split(/[,(，（、]/)[0].trim();
  return s !== name && (/\s/.test(s) || new RegExp(HAN.source, 'u').test(s)) ? s : null;
};

/** The names something is found by in a text, or none: its own app's things (items, boxes, herbs, formulas) and the garden's thoughts. */
export function namesOf(n) {
  const p = props(n),
    all =
      n.type === 'item'
        ? p.named
          ? [n.label, short(n.label)]
          : []
        : n.type === 'box'
          ? [p.name]
          : n.type === 'thought'
            ? [n.label]
            : n.type === 'herb' || n.type === 'formula'
              ? p.names || []
              : [];
  return [...new Set(all.filter((s) => s && nameOk(s)).map((s) => String(s).replace(/\s+/g, ' ').trim()))];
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

const LINK = /(!?)\[((?:[^[\]\\\n]|\\.){0,300})\]\((https?:[^\s()]+)\)/g;
/** The card on a board that an address of Hetu leads to (…/?card=<id>), as the graph calls it. */
const cardOf = (url) => {
  const m = /[?&]card=([a-z0-9-]{1,40})(?![a-z0-9-])/.exec(url);
  return m ? `desk:card:${m[1]}` : '';
};
const idOf = (url, byUrl) => byUrl.get(url) || byUrl.get(cardOf(url));
/** The links in a Markdown text that lead to a thing, by its address, and the text without them: a word they linked means that one thing. */
export function linked(text, byUrl) {
  const ids = [],
    rest = String(text ?? '').replace(LINK, (all, picture, words, url) => {
      const id = !picture && idOf(url, byUrl);
      if (!id) return all;
      ids.push({ id, words });
      return ' ';
    });
  return { ids, rest };
}
const KNOWN = new Set(['item', 'box', 'thought', 'herb', 'formula']);
/** The things that can be linked by their address. */
export const urlsOf = (nodes) =>
  new Map(
    nodes.flatMap((n) => (n.type === 'card' ? [[n.id, n.id]] : KNOWN.has(n.type) && n.url ? [[n.url, n.id]] : [])),
  );

/** For the desk: every thing a word in a note can stand for. Notes are here for [[Title]] alone, so their names are left out. */
export const wordsOf = (nodes) =>
  nodes
    .filter((n) => KNOWN.has(n.type) || n.type === 'note')
    .map((n) => {
      const p = props(n),
        about =
          n.type === 'item'
            ? p.box_name || p.box || ''
            : n.type === 'box'
              ? p.location || ''
              : n.type === 'herb' || n.type === 'formula'
                ? p.pinyin || ''
                : '';
      return {
        id: n.id,
        type: n.type,
        label: n.label,
        ...(n.url ? { url: n.url } : {}),
        ...(about ? { about } : {}),
        names: n.type === 'box' && p.code ? [p.code, ...namesOf(n)] : namesOf(n),
      };
    });

const SAYS = new Set(['MENTIONS', 'ABOUT', 'LINKS_TO', 'SHOWS']),
  AROUND = 44;
const textOf = (n) => (n.type === 'item' || n.type === 'task' ? props(n).notes || '' : n.text || '');
/** A few words of a text around a place in it, as { before, word, after }. */
export function around(text, start, end) {
  // Only its own line: the words next to it, not the row above in a list. A link keeps its words and loses its address.
  const flat = (s) =>
    s
      .replace(/@v\d{1,6}(?=\]\])/g, '')
      .replace(/!?\[([^\]\n]*)\]\([^)\n]*\)/g, '$1')
      .replace(/\]\([^)\n]*\)?/g, '')
      .replace(/[#>*_`~|[\]]+/g, '')
      .replace(/\s+/g, ' ');
  const lead = flat(
      text
        .slice(Math.max(0, start - 1000), start)
        .split('\n')
        .at(-1)
        .replace(/^\s*(?:[-*+]|\d+[.)])\s+(?:\[[ xX]\]\s+)?/, ''),
    ),
    tail = flat(text.slice(end, end + 1000).split('\n')[0]);
  const before =
    lead.length > AROUND
      ? `…${lead
          .slice(-AROUND)
          .replace(/^[\p{L}\p{N}]*?(?=[\s\p{P}\p{Script=Han}])/u, '')
          .trimStart()}`
      : lead;
  const after =
    tail.length > AROUND
      ? `${tail
          .slice(0, AROUND)
          .replace(/(?<=[\s\p{P}\p{Script=Han}])[a-zA-Z0-9]*$/u, '')
          .trimEnd()}…`
      : tail;
  return { before, word: flat(text.slice(start, end)), after };
}
/** One thing and what mentions it, newest first. node(id): a record as it's kept. links: its links in, from the store. */
export function mentionsOf(thing, links, node) {
  const find = makeFinder([
      { id: thing.id, names: [...namesOf(thing), ...(props(thing).code ? [props(thing).code] : [])] },
    ]),
    out = new Map();
  for (const l of links) {
    if (!SAYS.has(l.rel) || l.node.type === 'tag' || out.has(l.node.id)) continue;
    const n = node(l.node.id);
    if (!n) continue;
    const text = textOf(n),
      wiki = [...text.matchAll(/\[\[([^[\]\n]{1,300})\]\]/g)].find(
        (m) => norm(m[1].replace(/@v\d{1,6}$/, '')) === norm(thing.label),
      ),
      url =
        thing.url || thing.type === 'card'
          ? [...text.matchAll(LINK)].find((m) =>
              thing.type === 'card' ? cardOf(m[3]) === thing.id : m[3] === thing.url,
            )
          : null;
    const at = url
      ? { start: url.index + 1, end: url.index + 1 + url[2].length }
      : wiki
        ? { start: wiki.index, end: wiki.index + wiki[0].length }
        : find(text)[0];
    const says = at ? around(text, at.start, at.end) : null;
    if (says && url) says.after = around(text, url.index, url.index + url[0].length).after;
    out.set(n.id, {
      id: n.id,
      type: n.type,
      label: n.label,
      rel: l.rel,
      ...(n.url ? { url: n.url } : {}),
      ...(props(n).board ? { board: props(n).board } : {}),
      ...(l.edge?.inferred ? { inferred: true } : {}),
      ...(says ? { says } : {}),
      updated: n.updated || '',
    });
  }
  return [...out.values()].sort((a, b) => b.updated.localeCompare(a.updated) || a.label.localeCompare(b.label));
}
