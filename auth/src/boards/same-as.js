// A copy of a card holds what the card holds, so whatever closes the one to agents closes the other: a private card or rows that reached it (spread.js,
// ../cards/private.js), and a camera (filmed.js).

/** hidden: ../cards/private.js. list(email): the boards. */
export function makeSameAs({ hidden, spread, filmed, list }) {
  const low = (email) => String(email).toLowerCase();
  /** New cards that hold the same as some there are ([[id, the new one's id]], copies.js) are as private as those, before they're on a board. */
  function alike(email, pairs) {
    const e = low(email),
      seen = filmed.now(e);
    hidden.alike(e, list(e), pairs);
    spread.alike(e, pairs);
    for (const [from, to] of pairs) if (seen.has(from)) filmed.add(e, to);
  }
  /** The same for a copy that's kept off the boards (library-keeps.js): marksOf(email)(pane) says what a card is of these, and markAs makes a new one that.
   *  by: the private cards that closed it, or the code it shows. */
  function marksOf(email) {
    const of = hidden.marksOf(low(email), list(email)),
      { by } = spread.now(email),
      seen = filmed.now(email);
    return (p) => {
      const roots = new Set([...(by.get(`card ${p.id}`) || []), ...((p.made && by.get(`made ${p.made}`)) || [])]);
      return {
        ...of(p.id),
        ...(roots.size ? { by: [...roots] } : {}),
        ...(seen.has(p.id) ? { filmed: true } : {}),
      };
    };
  }
  function markAs(email, card, marks) {
    hidden.markAs(low(email), String(card), marks);
    spread.mark(email, String(card), marks.by || []);
    if (marks.filmed) filmed.add(email, String(card));
  }
  return { alike, marksOf, markAs };
}
