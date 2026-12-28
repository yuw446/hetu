// What no AI reads of someone's boards, because they marked a card as private (locks.js): the one place that answers for a card, a note and
// an artifact. Every way in for an AI asks here: Hetu's tools (custom/made-closed.js), the chats (talks.js), X-ray (xray.js), the graph (graph.js)
// and, for notes, the pieces service, which is told the list (held-notes.js).
//
// - What a marked card holds is as closed as the card: its note and its code, so every other card that shows either is closed too.
// - It stays so when the card, its stack or its board is closed, since those can come back.
// - Of a closed card an agent hears the kind and which cards it's joined to. Not its name, what its sockets are called or how large it is.
// - What it gave to other cards is closed too: a note whole, and what another card saves and gives out (spread.js, desk.rowCards).
// - One that's only locked is read as before.

import { notesOf } from '../../desk/cards/open-rules.js';

/** Said to an agent in place of whatever it asked for. */
export const UNREAD =
  'Fran marked this as private, so no AI reads or changes it: only its kind is known. Nothing was changed. Go on without it, and don’t ask for what’s in it.';
/** A chain that's folded names its board after its first Semantic card's words. */
const NAMED = /^Chain: /;

/** desk: desk.js. Answers { cards, notes, artifacts }, each a Set of ids: the cards marked as private, and those that show a note or code that's closed. */
export function unread(desk, email) {
  const once = desk.once || ((what, who, work) => work()),
    is = once('unread', String(email).toLowerCase(), () => unreadNow(desk, email));
  return { cards: new Set(is.cards), notes: new Set(is.notes), artifacts: new Set(is.artifacts) };
}
function unreadNow(desk, email) {
  const cards = new Set(desk.locks.privates(email));
  if (!cards.size) return { cards, notes: new Set(), artifacts: new Set() };
  const { notes, artifacts } = desk.spread.now(email);
  for (const p of [...desk.all(email).flatMap((b) => b.layout.panes), ...desk.closed.panes(email)])
    if (notesOf(p).some((n) => notes.has(n)) || artifacts.has(p.made)) cards.add(p.id);
  return { cards, notes, artifacts };
}

/** A cord as an AI hears of it: only which cards it joins when one of them is closed. closed: a Set or Map of their ids. */
export const cordFor = (c, closed) =>
  [c.from, c.to].some((end) => end.split('.').some((id) => closed.has(id))) ? { from: c.from, to: c.to } : c;

/** A board's name as an AI hears it: without the words that came from a closed card on it. */
export const nameFor = (b, closed) =>
  NAMED.test(b.name) && b.layout.panes.some((p) => closed.has(p.id)) ? 'Chain' : b.name;

/** Boards as an AI hears of them: such a name is also the title of the card that the chain was folded into, on another board. */
export function named(desk, email, boards, closed = unread(desk, email).cards) {
  if (!closed.size) return boards;
  const less = new Set(
    desk
      .all(email)
      .filter((b) => nameFor(b, closed) !== b.name)
      .map((b) => b.id),
  );
  if (!less.size) return boards;
  const pane = (p) => (less.has(p.board) && NAMED.test(p.title) ? { ...p, title: 'Chain' } : p);
  return boards.map((b) => ({
    ...b,
    name: nameFor(b, closed),
    layout: { ...b.layout, panes: b.layout.panes.map(pane) },
  }));
}
