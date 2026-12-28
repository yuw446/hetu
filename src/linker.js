// Links between apps. Tags and places already join apps by sharing one node; the linker adds the rest
// from what the records say, and is rebuilt from scratch after every sync.
//
//  - An item they said a thought is about (Garden cards, props.items): thought ABOUT item.
//  - A thought whose title is a tag ("Lamplight" and items tagged Lamplight): thought ABOUT tag.
//  - A box code written in a thought ("parts are in B-004"): thought MENTIONS box.
//  - [[Thought title]] written in an item's notes: item MENTIONS thought.
//  - The name of an item, a box, a herb, a formula or a garden thought written in a thought, or a thought's title in an item's notes,
//    as whole words: MENTIONS with { inferred: true }, since a name can match by chance (names.js says which names count).
//  - A word in a thought that links to a thing's own address, or to a card on a board: MENTIONS that one, for certain.
//  - A tag or thought named after an erb herb or formula: ABOUT it.
//  - A to-do task that writes [[Thought title]] or a box code (B-001) in its title or notes: task MENTIONS it.
//  - A [[Title]] in a note that names a thought, or the other way round: MENTIONS.
//  - A Semantic card's prompt on a board: MENTIONS what it names, the same ways a thought's text does.
// Notes from Hetu's pieces are writing too: everything above that says thought holds for a note.
import { norm, phraseMatcher, wikiLinks, boxCodes } from './text.js';
import { linked, makeFinder, nameOk, namesOf, urlsOf } from './names.js';

const props = (n) => (typeof n.props === 'string' ? JSON.parse(n.props || '{}') : n.props || {});
const appOf = (id) => id.split(':')[0];

export function link(nodes) {
  const thoughts = nodes.filter((n) => n.type === 'thought' || n.type === 'note'); // writing: garden thoughts and notes
  const cards = nodes.filter((n) => n.type === 'card' && n.text); // Semantic cards on boards, whose text is their prompt
  const items = nodes.filter((n) => n.type === 'item');
  const tags = new Map(nodes.filter((n) => n.type === 'tag').map((n) => [norm(n.label), n.id]));
  const boxes = new Map(
    nodes
      .filter((n) => n.type === 'box')
      .map((n) => [props(n).code, n.id])
      .filter(([c]) => c),
  );
  // A garden thought and a note can share a title: [[Title]] then links to both.
  const titleToThought = new Map();
  for (const t of thoughts) {
    const k = norm(t.label);
    titleToThought.set(k, [...(titleToThought.get(k) || []), t.id]);
  }
  const out = new Map();
  const add = (src, rel, dst, p) => {
    const k = `${src}|${rel}|${dst}`;
    if (!out.has(k)) out.set(k, { src, rel, dst, props: p });
  };

  const itemIds = new Set(items.map((i) => i.id));
  for (const t of thoughts) {
    for (const n of props(t).items || []) if (itemIds.has(`invento:item:${n}`)) add(t.id, 'ABOUT', `invento:item:${n}`);
    const tag = tags.get(norm(t.label));
    if (tag) add(t.id, 'ABOUT', tag);
    const text = `${t.label}\n${t.text || ''}`;
    for (const code of boxCodes(text)) {
      const box = boxes.get(code);
      if (box) add(t.id, 'MENTIONS', box);
    }
  }
  // [[Title]] in a note, a thought or a prompt. Two of one app's own are linked by that app's adapter (LINKS_TO).
  for (const w of [...thoughts, ...cards]) {
    const app = appOf(w.id);
    for (const title of wikiLinks(w.text))
      for (const th of titleToThought.get(norm(title)) || []) if (appOf(th) !== app) add(w.id, 'MENTIONS', th);
  }
  for (const c of cards)
    for (const code of boxCodes(c.text)) {
      const box = boxes.get(code);
      if (box) add(c.id, 'MENTIONS', box);
    }

  // A word linked to a thing by its address ([multimeter](https://invento…/#/item/31)): they said which one they mean.
  const byUrl = urlsOf(nodes),
    rest = new Map();
  for (const w of [...thoughts, ...cards]) {
    const l = linked(w.text, byUrl);
    rest.set(w.id, l.rest);
    for (const { id } of l.ids) if (id !== w.id) add(w.id, 'MENTIONS', id);
  }

  // A thought's title written in an item's notes. Each title's matcher is made once: the loop is items x thoughts.
  const titles = thoughts.filter((t) => nameOk(t.label)).map((t) => ({ t, title: phraseMatcher(t.label) }));
  for (const it of items) {
    const p = props(it),
      own = `${p.named ? it.label : ''}\n${p.notes || ''}`,
      ownLower = own.toLowerCase();
    for (const title of wikiLinks(own)) {
      for (const th of titleToThought.get(norm(title)) || []) add(it.id, 'MENTIONS', th);
    }
    for (const { t, title } of titles) if (title(own, ownLower)) add(it.id, 'MENTIONS', t.id, { inferred: true });
  }
  // To-do tasks: [[Thought title]] and box codes written in them.
  for (const t of nodes.filter((n) => n.type === 'task')) {
    const text = `${t.label}\n${props(t).notes || ''}`;
    for (const title of wikiLinks(text)) {
      for (const th of titleToThought.get(norm(title)) || []) add(t.id, 'MENTIONS', th);
    }
    for (const code of boxCodes(text)) {
      const box = boxes.get(code);
      if (box) add(t.id, 'MENTIONS', box);
    }
  }
  // erb: a tag or a thought named after an herb or formula (in hanzi, pinyin or English) is ABOUT it.
  const about = new Set(),
    byName = new Map();
  for (const e of nodes)
    if (e.type === 'herb' || e.type === 'formula')
      for (const raw of props(e).names || []) {
        const k = norm(raw);
        if (k && !byName.has(k)) byName.set(k, e.id);
      }
  for (const n of byName.size ? nodes : []) {
    if (n.type !== 'tag' && n.type !== 'thought' && n.type !== 'note') continue;
    const e = byName.get(norm(n.label));
    if (e) {
      add(n.id, 'ABOUT', e);
      about.add(`${n.id}|${e}`);
    }
  }
  // Names written in a thought, a note or a prompt: the ones the desk marks in a note (names.js). A name can match by chance, so they're inferred.
  const find = makeFinder(nodes.map((n) => ({ id: n.id, names: namesOf(n) })).filter((x) => x.names.length));
  for (const w of [...thoughts, ...cards]) {
    for (const { ids } of find(`${w.label}\n${rest.get(w.id)}`))
      for (const id of ids) {
        // One of the garden's thoughts is linked to another by the garden itself.
        if (id !== w.id && !(id.startsWith('garden:') && appOf(w.id) === 'garden') && !about.has(`${w.id}|${id}`))
          add(w.id, 'MENTIONS', id, { inferred: true });
      }
  }
  return [...out.values()];
}
