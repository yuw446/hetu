// Marking cards as locked or private, or taking the mark off (locks.js), from the desk page only: what a choice does to a stack's cards, what it
// asks for, and what the page says of it before and after.
//
// - Closing more asks nothing. Opening a private card, to locked or to nothing, asks for a check of its own each time ('loosen'), since every
//   connected AI, X-ray and Work chat can read the card then. Taking a lock off asks as every change to the card does ('unlock').
// - A stack's cards go with it: those that have the kind the stack had, or that the new kind closes more.
import crypto from 'node:crypto';
import { calledIn, calledWith } from '../../desk/cards/dress.js';
import { calledOf } from '../custom/made.js';
import { MOST_SENSITIVE, RANK, within } from './locks.js';
import { notesOf } from '../../desk/cards/open-rules.js';
import { unread } from './unread.js';

const bad = (error, status = 400) => ({ status, error });

/** site: site.js, kept: kept.js, both may be null. */
export function makeMarking({ desk, site = null, kept = null }) {
  const find = (e, ids) =>
    new Map(
      desk
        .list(e)
        .flatMap((board) => board.layout.panes.filter((p) => ids.includes(p.id)).map((p) => [p.id, { board, p }])),
    );
  const nameOf = (p) => (calledIn(p) && calledWith(p, p.title)) || p.name || p.title || calledOf(p.app);
  const said = ({ board, p }) => ({ id: p.id, name: String(nameOf(p)).slice(0, 80), board: board.name });
  /** What marking these cards means: { marks: [[id, kind]], loosens, boards: those whose check it needs }, or { status, error }. kind: 'locked', 'private' or ''. */
  function plan(e, ids, kind) {
    const at = find(e, ids);
    if (!ids.length || at.size < ids.length) return bad('That card isn’t on a board any more.', 404);
    if (kind && [...at.values()].some(({ board, p }) => p.board || p.app === 'chain' || desk.isLocked(e, board.id)))
      return bad('Mark the cards in it instead.');
    const had = desk.locks.kinds(e),
      to = new Map(),
      where = new Map();
    for (const [id, { board, p }] of at) {
      const was = had.get(id) || '';
      where.set(id, board.id);
      to.set(id, kind);
      if (p.app === 'folder' && !p.board)
        for (const x of within(board.layout.panes, id)) {
          const its = had.get(x) || '',
            one = board.layout.panes.find((q) => q.id === x);
          if (ids.includes(x) || (kind && (one.board || one.app === 'chain'))) continue; // what those hold is on a board of its own
          if ((was && its === was) || (RANK[kind] || 0) > (RANK[its] || 0)) {
            to.set(x, kind);
            where.set(x, board.id);
          }
        }
    }
    const marks = [...to].filter(([id]) => (had.get(id) || '') !== kind);
    if (had.size + marks.filter(([id]) => !had.has(id)).length > MOST_SENSITIVE)
      return bad(`${MOST_SENSITIVE} sensitive cards is the most.`);
    const less = marks.filter(([id]) => (RANK[kind] || 0) < (RANK[had.get(id)] || 0));
    return {
      marks,
      loosens: less.some(([id]) => had.get(id) === 'private'),
      opens: less.length > 0,
      boards: [...new Set(marks.map(([id]) => where.get(id)))],
      notes: marks.map(([id]) => at.get(id)?.p || panesOf(e).get(id)?.p).flatMap(notesOf),
    };
  }
  /** Marking these as Live, or taking that off, a stack's cards with it: { ids, boards }, or { status, error }. What a card sends by itself stays. */
  function live(e, ids, on) {
    const at = find(e, ids);
    if (!ids.length || at.size < ids.length) return bad('That card isn’t on a board any more.', 404);
    if (on && [...at.values()].some(({ board, p }) => p.board || p.app === 'chain' || desk.isLocked(e, board.id)))
      return bad('Mark the cards in it instead.');
    const had = desk.locks.marked(e),
      all = new Set(ids);
    for (const { board, p } of at.values())
      if (p.app === 'folder' && !p.board)
        for (const x of within(board.layout.panes, p.id)) {
          const one = board.layout.panes.find((q) => q.id === x);
          if (!one.board && one.app !== 'chain') all.add(x);
        }
    const news = [...all].filter((id) => had.has(id) !== on);
    if (on && new Set([...had, ...desk.locks.list(e), ...news]).size > MOST_SENSITIVE)
      return bad(`${MOST_SENSITIVE} sensitive cards is the most.`);
    const there = panesOf(e);
    return { ids: news, boards: [...new Set(news.map((id) => there.get(id).board.id))] };
  }
  const panesOf = (e) => new Map(desk.list(e).flatMap((board) => board.layout.panes.map((p) => [p.id, { board, p }])));
  /** What a check for opening these is bound to: them and what they become, and nothing else. */
  const bond = (marks) =>
    crypto
      .createHash('sha256')
      .update(JSON.stringify([...marks].sort()))
      .digest('hex')
      .slice(0, 32);
  /** Before cards are made private: the other cards that closes, and where what's in them is out already. */
  function reach(e, ids) {
    const p = plan(e, ids, 'private');
    if (p.error) return p;
    const mine = p.marks.map(([id]) => id),
      there = panesOf(e),
      others = desk.spread.would(e, mine).filter((id) => there.has(id)),
      all = [...mine, ...others],
      on = new Set(all.map((id) => there.get(id).board.id));
    return {
      status: 200,
      closes: others.map((id) => said(there.get(id))),
      sites: site ? site.holding(all) : [],
      computers: (kept?.computers(e) || []).filter((c) => c.boards.some((b) => on.has(b))).map((c) => c.name),
    };
  }
  /** The marks that keep a card closed that has none itself: { live: those on a board or that can come back, gone: those whose card was deleted for good }. */
  function closers(e, id) {
    const by = desk.spread.now(e).by,
      p = panesOf(e).get(id)?.p,
      roots = new Set([
        ...(by.get(`card ${id}`) || []),
        ...notesOf(p).flatMap((n) => [...(by.get(`note ${n}`) || [])]),
        ...((p?.made && by.get(`made ${p.made}`)) || []),
      ]);
    const there = new Set([...desk.all(e).flatMap((b) => b.layout.panes), ...desk.closed.panes(e)].map((x) => x.id));
    return { live: [...roots].filter((x) => there.has(x)), gone: [...roots].filter((x) => !there.has(x)) };
  }
  /** Those of these cards that no AI reads though they have no mark now, each with the names of what closes it. */
  function still(e, ids) {
    const at = panesOf(e);
    return ids.flatMap((id) => {
      const { live, gone } = at.has(id) ? closers(e, id) : { live: [], gone: [] };
      return desk.locks.kinds(e).get(id) !== 'private' && live.length + gone.length
        ? [
            {
              ...said(at.get(id)),
              by: live.map((x) => (at.has(x) ? said(at.get(x)).name : 'a closed card')),
              gone: gone.length,
            },
          ]
        : [];
    });
  }
  /** The cards on the boards that no AI reads, or not whole, because of another card. */
  function closed(e) {
    if (!desk.locks.privates(e).size) return [];
    const mine = desk.locks.privates(e),
      all = new Set([...unread(desk, e).cards, ...desk.spread.now(e).cards]);
    return [...panesOf(e).keys()].filter((id) => all.has(id) && !mine.has(id));
  }
  /** For the page: the marked cards, those of them that are only locked, those that another one's mark closes, and
   *  the boards where this browser may change them. behind: an AI may still find one by searching (held-notes.js). */
  const marked = (e, open = null, behind = false) => ({
    cards: desk.locks.list(e),
    locked: [...desk.locks.kinds(e)].filter(([, k]) => k === 'locked').map(([id]) => id),
    closed: closed(e),
    ...((live) => (live.length ? { live } : {}))([...desk.locks.marked(e)]),
    open: open || {},
    ...(behind ? { behind: true } : {}),
  });
  return { plan, live, bond, reach, closers, still, marked };
}
