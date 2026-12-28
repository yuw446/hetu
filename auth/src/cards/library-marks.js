// The marks that guard a card, on their way through the library (library.js): a card that's taken out is no less guarded than the one that was saved,
// as with a duplicate (boards/copies.js). Without them the library would be a way for an agent to read what the card itself keeps from it.
//
// - Its own mark, locked or private (locks.js), and that something private, people's feedback or rows reached it (desk.marksOf).
// - What closes a custom card's code goes with the code, since taking a card out can make a new artifact of it.
// - The cards it was saved from are looked at again when it's taken out: one may have been marked since, or saved before marks were kept here.
//   The stricter of the two counts.
import { MOST_SENSITIVE, RANK } from '../boards/locks.js';

const union = (...lists) => [...new Set(lists.flatMap((x) => x || []))];

export function makeLibraryMarks({ desk }) {
  /** What to keep with these cards: { kinds: { card: 'locked' or 'private' }, marks: { card: what desk.marksOf says }, codes: { artifact: the private cards that close it }, lives: { card: true } }. */
  function of(e, panes) {
    const had = desk.locks.kinds(e),
      alive = desk.locks.marked(e),
      marks = desk.marksOf(e),
      { by } = desk.spread.now(e),
      out = { kinds: {}, marks: {}, codes: {}, lives: {} };
    for (const p of panes) {
      if (had.has(p.id)) out.kinds[p.id] = had.get(p.id);
      if (alive.has(p.id)) out.lives[p.id] = true;
      const m = marks(p);
      if (Object.keys(m).length) out.marks[p.id] = m;
      if (p.made && by.has(`made ${p.made}`)) out.codes[p.made] = by.get(`made ${p.made}`);
    }
    return out;
  }
  /** What the new cards get: what was kept (null: from before this was), and what the cards it came from are now. */
  function forNew(e, kept, panes) {
    const now = of(e, panes),
      out = {
        kinds: { ...now.kinds },
        marks: { ...now.marks },
        codes: { ...now.codes },
        lives: { ...now.lives, ...kept?.lives },
      };
    for (const [id, kind] of Object.entries(kept?.kinds || {}))
      if ((RANK[kind] || 0) > (RANK[out.kinds[id]] || 0)) out.kinds[id] = kind;
    for (const [id, m] of Object.entries(kept?.marks || {})) {
      const n = out.marks[id] || {},
        by = union(n.by, m.by),
        rows = Math.max(n.rows ?? -1, m.rows ?? -1);
      out.marks[id] = { ...n, ...m, ...(by.length ? { by } : {}), ...(rows >= 0 ? { rows } : {}) };
    }
    for (const [id, by] of Object.entries(kept?.codes || {})) out.codes[id] = union(out.codes[id], by);
    return out;
  }
  /** Why the new cards can't be marked, or ''. */
  const tooMany = (e, { kinds }) =>
    desk.locks.list(e).length + Object.keys(kinds).length > MOST_SENSITIVE
      ? `${MOST_SENSITIVE} sensitive cards is the most, so this one can’t be added.`
      : '';
  /** Mark the new cards, last of all, since what's written in them comes before. card, code: the new id for an old one. Answers the ids of those that are sensitive. */
  function give(e, { kinds, marks, codes, lives = {} }, card, code) {
    for (const [id, m] of Object.entries(marks)) desk.markAs(e, card(id), m);
    for (const [id, by] of Object.entries(codes)) if (code(id)) desk.spread.mark(e, code(id), by, 'made');
    for (const [id, kind] of Object.entries(kinds)) desk.locks.set(e, [card(id)], kind);
    desk.locks.setLive(e, Object.keys(lives).map(card), true);
    return Object.keys(kinds).map(card);
  }
  return { of, forNew, tooMany, give };
}
