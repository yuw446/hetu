// How far a card marked as private closes (locks.js): its own note and code, and every card that its words can flow to, along cords, chains and
// the notes it writes in. It's kept, by the card it began at: a cord that's pulled, or a card that's closed or deleted, opens nothing. Only
// taking that one mark off does.
//
// - A note that was reached is closed whole, since the words are in it now, and with it every card that shows it.
// - Any other card that was reached keeps its name and code open. What it saves and gives out is closed, like a card that rows reached (desk.rowCards).
import { notesOf } from '../../desk/cards/open-rules.js';
import { reached } from '../cards/private.js';

/** boards(email): every board, the closed ones too. panes(email): the cards closed on a board. marks(email): the ids marked as private. */
export function makeSpread({ db, boards, panes, marks, once = (what, email, work) => work() }) {
  db.exec(
    'CREATE TABLE IF NOT EXISTS desk_closed_by (email TEXT NOT NULL, root TEXT NOT NULL, what TEXT NOT NULL, id TEXT NOT NULL, PRIMARY KEY (email, root, what, id))',
  );
  const q = {
    all: db.prepare('SELECT root, what, id FROM desk_closed_by WHERE email = ?'),
    add: db.prepare('INSERT OR IGNORE INTO desk_closed_by (email, root, what, id) VALUES (?, ?, ?, ?)'),
    drop: db.prepare('DELETE FROM desk_closed_by WHERE email = ? AND root = ?'),
  };
  /** What one mark closes on these boards. had: what it closed before, { card, note, made }, each a Set of ids. more: ways there were besides those on the boards (private.js, flowsOf). */
  function from(all, off, root, had, more = []) {
    const on = all.flatMap((b) => b.layout.panes),
      there = [...on, ...off],
      out = { card: new Set(had?.card), note: new Set(had?.note), made: new Set(had?.made) };
    for (const p of there)
      if (p.id === root) {
        for (const n of notesOf(p)) out.note.add(n);
        if (p.made) out.made.add(p.made);
      }
    for (let n = -1; n !== out.card.size + out.note.size;) {
      n = out.card.size + out.note.size;
      const starts = [
        root,
        ...out.card,
        ...there.filter((p) => notesOf(p).some((x) => out.note.has(x))).map((p) => p.id),
      ];
      for (const id of reached(all, starts, () => false, false, more)) if (id !== root) out.card.add(id);
      for (const p of there) if (out.card.has(p.id)) for (const x of notesOf(p)) out.note.add(x);
    }
    return out;
  }
  const none = () => ({ cards: new Set(), notes: new Set(), artifacts: new Set(), by: new Map() });
  /** What's closed now: { cards: those reached, notes, artifacts, by: 'card <id>', 'note <id>' or 'made <id>' → the marked cards it's closed by }. */
  function now(email, more) {
    const e = String(email).toLowerCase(),
      is = more ? nowBy(e, more) : once('spread', e, () => nowBy(e));
    return {
      cards: new Set(is.cards),
      notes: new Set(is.notes),
      artifacts: new Set(is.artifacts),
      by: new Map(is.by),
    };
  }
  function nowBy(e, more) {
    const roots = marks(e),
      kept = q.all.all(e),
      out = none();
    if (!roots.size && !kept.length) return out;
    const had = new Map();
    for (const { root, what, id } of kept)
      if (!roots.has(root)) q.drop.run(e, root);
      else {
        if (!had.has(root)) had.set(root, { card: new Set(), note: new Set(), made: new Set() });
        had.get(root)[what].add(id);
      }
    if (!roots.size) return out;
    const all = Object.freeze([...boards(e)]), // frozen, so that their cords are gone over once and not for each mark (linksOf in ../cards/private.js)
      off = panes(e);
    for (const root of roots) {
      const got = from(all, off, root, had.get(root), more);
      for (const [what, into] of [
        ['card', out.cards],
        ['note', out.notes],
        ['made', out.artifacts],
      ])
        for (const id of got[what]) {
          into.add(id);
          const k = `${what} ${id}`;
          out.by.set(k, [...(out.by.get(k) || []), root]);
          if (!had.get(root)?.[what].has(id)) q.add.run(e, root, what, id);
        }
    }
    return out;
  }
  /** What marking these cards would close besides them, that isn't closed yet: the ids of the cards. */
  function would(email, ids) {
    const e = String(email).toLowerCase(),
      all = Object.freeze([...boards(e)]),
      off = panes(e),
      was = now(e),
      shows = (p, x) => notesOf(p).some((n) => x.note.has(n)) || x.made.has(p.made) || x.card.has(p.id),
      asked = new Set([...ids, ...marks(e)]),
      closed = { card: was.cards, note: was.notes, made: was.artifacts },
      out = new Set();
    for (const id of ids) {
      const got = from(all, off, id);
      for (const b of all)
        for (const p of b.layout.panes) if (!asked.has(p.id) && shows(p, got) && !shows(p, closed)) out.add(p.id);
    }
    return [...out];
  }
  /** New cards that hold the same as some there are ([[id, the new one's id]], copies.js): what closed those closes these. */
  function alike(email, pairs) {
    const by = now(email).by;
    for (const [from, to] of pairs) mark(email, to, by.get(`card ${from}`) || []);
  }
  /** A new card holds what these marked cards closed, or (what: 'made') a new artifact has code they closed. One whose mark is off by then closes nothing. */
  function mark(email, id, roots, what = 'card') {
    for (const root of roots) q.add.run(String(email).toLowerCase(), root, what, id);
  }
  return { now, would, alike, mark };
}
