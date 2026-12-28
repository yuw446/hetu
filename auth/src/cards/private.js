// Which cards may hold what people wrote as feedback (feedback.js). An agent can read a good deal of a board through Hetu's
// MCP (made.js), and feedback is other people's words, so what these cards keep and give out stays on the desk.
//
// That's every card feedback flows to, however far along the cords and into the chains it sets off. Once it is one, a card
// stays one after its cord is pulled, since it may still hold what came in. The same goes for the rows of Records cards, which are
// the owner's own data: a card an agent made could otherwise be plugged in to read them out.
//
// What the Connected AIs card (ai-outs.js) gives out stays here too: one AI has no business knowing what another does, or when.
import { portsOf } from '../../desk/cords/patch.js';
import { ways } from '../../desk/agents/uses.js';
import { ownId } from '../../desk/boards/nest.js';
import { holdsFile } from '../../desk/cards/open-rules.js';

/** The ids of the cards on these boards ([{ id, layout }]) that feedback reaches. held: ids that had some before. */
export const reachedByFeedback = (boards, held, more) => reached(boards, held, ['feedback', 'ais'], false, more);
/** Those the Connected AIs card only sets off: it carries nothing to them, but when they ran says when an AI did something. */
const setOffByAis = (boards, held) => reached(boards, held, ['ais'], true);
/** The same for what's Fran's own data: rows of Records cards, items from Invento, the words in the files of File cards, what a Source card reads with a token of theirs, what an API call card is answered, what is sent to a Webhook card, which can be a phone's steps and places, and what was taken from a page in a Browser card. The cards that hold those aren't among them. */
export function reachedByRows(boards, held, more) {
  const own = new Set(boards.flatMap((b) => b.layout.panes.filter((p) => ROWS.includes(p.app)).map((p) => p.id)));
  return new Set([...reached(boards, held, ROWS, false, more), ...openIn(boards)].filter((id) => !own.has(id)));
}
const ROWS = ['records', 'item', 'items', 'file', 'source', 'api', 'hook', 'flyer', 'browser', 'apppage']; // an Invite page: its guests' names and addresses. A page can be one that only they see; apppage: a page of a connected app
/** The same, but only by what's really there: real(pane) is false for a Records card that's still empty, and for a Webhook card nothing was sent to yet. Cards that hold rows or items
 *  themselves are among them here. */
const reachedByReal = (boards, held, real, more) =>
  new Set([
    ...reached(boards, held, (p) => !!p.opened || (ROWS.includes(p.app) && real(p)), false, more),
    ...openIn(boards),
  ]);
/** The custom cards a file is open in: their code reads it without a cord (desk/cards/open-rules.js). */
const openIn = (boards) =>
  boards.flatMap((b) => b.layout.panes.filter((p) => p.app === 'made' && p.opened).map((p) => p.id));
/** All that carries something from one card to another on these boards, as [from, to], each an id. triggers: with what only sets a card off. */
export function flowsOf(boards, triggers = false) {
  const panes = boards.flatMap((b) => b.layout.panes.map((p) => ({ ...p, on: b.id }))),
    at = new Map(panes.map((p) => [p.id, p])),
    out = [];
  // A tools cord carries both ways: the answer to the card that asks, and what it asks to the tool. One into a board card ends at a
  // card of that board, wherever it's used.
  for (const c of boards.flatMap((b) => ways(b.layout))) {
    const from = ownId(c.from),
      p = at.get(from);
    // A trigger carries nothing.
    if (p && (triggers || portsOf(p).out.find((x) => x.name === c.out)?.type !== 'trigger'))
      out.push([from, ownId(c.to)]);
  }
  // A Chain card hands what it gets to another board's In cards, and gives out what gets to that board's Out cards.
  for (const chain of panes)
    if (chain.app === 'chain')
      for (const x of panes)
        if (x.on === chain.board) {
          if (x.app === 'enter') out.push([chain.id, x.id]);
          if (x.app === 'leave') out.push([x.id, chain.id]);
        }
  return out;
}
/** [from, to] pairs by where they start: Map(from → [to]). */
function linked(pairs) {
  const to = new Map();
  for (const [a, b] of pairs)
    if (to.has(a)) to.get(a).push(b);
    else to.set(a, [b]);
  return to;
}
/** flowsOf, by where each starts. Kept for the boards that desk.look gives: those are frozen all through, and other ones as soon as any board changes, so
 *  what's kept for them can't be out of date. One question of an AI asks this many times, and each time it went over every cord there is. */
const kept = new WeakMap(); // boards → { true, false }, by triggers
function linksOf(boards, triggers) {
  if (!Object.isFrozen(boards)) return linked(flowsOf(boards, triggers));
  if (!kept.has(boards)) kept.set(boards, {});
  return (kept.get(boards)[triggers] ??= linked(flowsOf(boards, triggers)));
}
/** from: the kinds of card it starts at, or a function that picks them. more: ways there were besides those on the boards, as flowsOf gives them. */
export function reached(boards, held = [], from, triggers = false, more = []) {
  const starts = typeof from === 'function' ? from : (p) => from.includes(holdsFile(p) ? 'file' : p.app),
    found = new Set(held),
    along = linksOf(boards, triggers),
    beside = linked(more);
  const onwards = (id) => [...(along.get(id) || []), ...(beside.get(id) || [])],
    next = [...found, ...boards.flatMap((b) => b.layout.panes.filter(starts).map((p) => p.id))];
  while (next.length)
    for (const id of onwards(next.pop()))
      if (!found.has(id)) {
        found.add(id);
        next.push(id);
      }
  return found;
}

const BY_YES = 2;

export function makePrivate({ db }) {
  db.exec(
    'CREATE TABLE IF NOT EXISTS desk_private (email TEXT NOT NULL, card TEXT NOT NULL, PRIMARY KEY (email, card))',
  );
  db.exec(
    'CREATE TABLE IF NOT EXISTS desk_private_rows (email TEXT NOT NULL, card TEXT NOT NULL, PRIMARY KEY (email, card))',
  );
  // held: whether rows or items really got to the card, or only an empty Records card so far. Marks from before this was kept count as the first.
  // BY_YES is more: they got there by a cord of an agent's that Fran allowed.
  if (!db.prepare("SELECT 1 FROM pragma_table_info('desk_private_rows') WHERE name = 'held'").get())
    db.exec('ALTER TABLE desk_private_rows ADD COLUMN held INTEGER NOT NULL DEFAULT 1');
  const allRows = db.prepare('SELECT card, held FROM desk_private_rows WHERE email = ?');
  const addRows = db.prepare(
    'INSERT INTO desk_private_rows (email, card, held) VALUES (?, ?, ?) ON CONFLICT (email, card) DO UPDATE SET held = max(held, excluded.held)',
  );
  const oneRow = db.prepare('SELECT held FROM desk_private_rows WHERE email = ? AND card = ?'),
    heldBy = (email, card) => oneRow.get(email, card)?.held ?? 0;
  const all = db.prepare('SELECT card FROM desk_private WHERE email = ?'),
    add = db.prepare('INSERT OR IGNORE INTO desk_private (email, card) VALUES (?, ?)');
  /** These cards among a person's boards, as they are now. */
  function cards(email, boards) {
    const had = reachedByFeedback(
        boards,
        all.all(email).map((r) => r.card),
      ),
      own = boards.flatMap((b) => b.layout.panes.filter((p) => p.app === 'ais').map((p) => p.id));
    return own.length ? new Set([...had, ...own, ...setOffByAis(boards, [])]) : had;
  }
  const rows = (email, boards) =>
    reachedByRows(
      boards,
      allRows.all(email).map((r) => r.card),
    );
  const reallyHeld = (email, least = 1) =>
    allRows
      .all(email)
      .filter((r) => r.held >= least)
      .map((r) => r.card);
  /** The cards that have some of it because Fran allowed an agent a cord (access.js), with those after them. They were told that it stays on the desk. */
  const byYes = (email, boards, more) => reached(boards, reallyHeld(email, BY_YES), () => false, false, more);
  /** The cards that Fran's own data would newly reach, for whether an agent may plug something in (made.js). next: the boards as they
   *  would be. An empty Records card brings nothing yet, nor does a Webhook card before its first text, so an agent can go on making an app.
   *  holds(pane): one that may be given an item later (packages.js), so what it reaches counts too. more: other cards that hold what stays on the desk (spread.js). */
  function brings(email, boards, next, real, holds = () => false, more = []) {
    const held = [...reallyHeld(email), ...more],
      had = reachedByReal(boards, held, real),
      out = new Set([...reachedByReal(next, held, real)].filter((id) => !had.has(id)));
    // One card at a time, apart from what's really there and from each other: what one of them reaches already is no reason to let another's, or a real item, go there too.
    for (const id of new Set(next.flatMap((b) => b.layout.panes.filter(holds).map((p) => p.id)))) {
      const only = (p) => p.id === id,
        before = reached(boards, [], only);
      for (const x of reached(next, [], only)) if (x !== id && !before.has(x)) out.add(x);
    }
    return out;
  }
  /** The same, remembered for when their cords are pulled. A note isn't: it passes text on and keeps only its own.
   *  Also called when a Records card gets its first rows, so that a card which read them is known to when they're deleted again. more: ways there were, in a copy without internet (back.js). */
  function note(email, boards, real, more = []) {
    const had = new Set(all.all(email).map((r) => r.card)),
      notes = new Set(boards.flatMap((b) => b.layout.panes.filter((p) => p.app === 'note').map((p) => p.id)));
    for (const id of reachedByFeedback(boards, [...had], more)) if (!had.has(id) && !notes.has(id)) add.run(email, id);
    const hadRows = new Map(allRows.all(email).map((r) => [r.card, r.held])),
      really = reachedByReal(boards, reallyHeld(email), real, more);
    for (const id of reachedByRows(boards, [...hadRows.keys()], more))
      if (!notes.has(id) && (!hadRows.has(id) || (!hadRows.get(id) && really.has(id))))
        addRows.run(email, id, really.has(id) ? 1 : 0);
    for (const id of byYes(email, boards, more))
      if (!notes.has(id) && heldBy(email, id) !== BY_YES) addRows.run(email, id, BY_YES);
  }
  /** An agent's cord into this card was allowed. It counts when something of theirs really got there with it. */
  const allowed = (email, card) => {
    if (heldBy(email, card)) addRows.run(email, card, BY_YES);
  };
  /** A card was given an item from Invento by hand (packages.js), which its code can keep, or a value of it was pinned to Hetu's bar (pinned.js): it stays one of these. */
  const hold = (email, card) => addRows.run(email, card, 1);
  /** New cards that hold the same as some there are: [[id, the new one's id]]. Each is what the first one is, also before it has any cord. */
  function alike(email, boards, pairs) {
    const of = marksOf(email, boards);
    for (const [from, to] of pairs) markAs(email, to, of(from));
  }
  /** What a card is of these, to keep beside a copy of what it holds (library-keeps.js): of(id) answers { feedback?, rows? }. */
  function marksOf(email, boards) {
    const own = cards(email, boards),
      its = rows(email, boards),
      held = new Map(allRows.all(email).map((r) => [r.card, r.held]));
    return (id) => ({
      ...(own.has(id) ? { feedback: true } : {}),
      ...(its.has(id) ? { rows: held.get(id) ?? 0 } : {}),
    });
  }
  /** …and the same for a new card that gets the copy. */
  function markAs(email, card, marks) {
    if (marks.feedback) add.run(email, card);
    if (marks.rows !== undefined) addRows.run(email, card, marks.rows);
  }
  return { cards, rows, brings, byYes, allowed, note, hold, alike, marksOf, markAs };
}
