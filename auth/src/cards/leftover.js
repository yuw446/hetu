// Rows of Records cards that are on no board and can't come back themselves: their board was deleted, or they were deleted from its closed cards.
// They stay a month (records.js, tidy), and an empty Records card can take them over (desk/cards/records.js).
//
// - A card that's still among its board's closed ones isn't here. It comes back from there with its rows, and taking them would leave it empty.
// - Of a table marked as sensitive (../boards/locks.js) only the number of rows is told. Taking it needs the check, and the mark goes along.
// - A table that a private card's words went into has no mark of its own, but is closed to agents by its id (../boards/spread.js). Its words aren't told
//   either, and the new card is closed the same way.
const CARD = /^[a-z0-9][a-z0-9-]{0,39}$/;
const bad = (error, status = 400) => ({ status, error });

/** q, wipe, move, whole and live: records.js's own. onBoards(e): the ids of the cards on this person's boards, also the closed boards. */
export function makeLeftover({ q, wipe, move, desk, onBoards, live, whole, read, now }) {
  const who = (email) => String(email).toLowerCase();

  /** [{ card, rows, first, at, kind }], the last to go first. first: what its first rows say, or '' when kind says why not: 'locked', 'private', or 'fed' by a private card. at: since when it's on no board. */
  function closed(email) {
    const e = who(email),
      sets = q.sets.all(e);
    if (!sets.length) return { status: 200, closed: [] };
    const on = onBoards(e),
      kept = desk.closed.ids(e),
      kinds = desk.locks.kinds(e),
      fed = desk.spread.now(e).cards;
    return {
      status: 200,
      closed: sets
        .filter((s) => !on.has(s.card) && !kept.has(s.card))
        .map((s) => {
          const rows = q.live.all(e, s.card),
            first = live(JSON.parse(s.columns))[0],
            kind = kinds.get(s.card) || (fed.has(s.card) ? 'fed' : '');
          return {
            card: s.card,
            rows: rows.length,
            first: kind
              ? ''
              : rows
                  .slice(0, 3)
                  .map((r) => String(JSON.parse(r.vals)[first.id] ?? ''))
                  .filter(Boolean)
                  .join(', ')
                  .slice(0, 80),
            at: s.gone_at || now(),
            kind,
          };
        })
        .filter((s) => s.rows)
        .sort((a, b) => b.at - a.at),
    };
  }

  /** Put those rows in this card, which has to be empty. */
  function take(email, card, from) {
    const e = who(email),
      old = String(from);
    if (!CARD.test(card) || !q.set.get(e, old) || old === card) return bad('Those rows are gone for good.', 404);
    if (onBoards(e).has(old)) return bad('That card is on a board again.', 409);
    if (desk.closed.ids(e).has(old))
      return bad('That card is among its board’s closed cards. Bring it back from there, with its rows.', 409);
    if (q.live.get(e, card)) return bad('This card has rows of its own.', 409);
    const kind = desk.locks.kinds(e).get(old),
      alive = desk.locks.marked(e).has(old);
    if (kind) {
      const board = desk.list(e).find((b) => b.layout.panes.some((p) => p.id === card));
      if (!board) return bad('This card isn’t saved yet. Try again in a moment.', 409);
      const held = desk.locks.need(board.id);
      if (held) return held;
    }
    whole(() => {
      // Marked first, so its rows are never in a card that's open to agents. A mark the new card has already isn't made weaker.
      if (kind && desk.locks.kinds(e).get(card) !== 'private') desk.locks.set(e, [card], kind);
      if (alive) desk.locks.setLive(e, [card], true);
      desk.alike(e, [[old, card]]);
      for (const w of wipe) w.run(e, card);
      for (const m of move) m.run(card, e, old);
      q.gone.run(null, e, card);
      desk.mark(e);
    });
    return read(e, card);
  }
  return { closed, take };
}
