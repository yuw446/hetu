// The owner's computers lent to friends for pictures (loans.js), as far as the computers are concerned (clients.js): what each offers for
// it, and handing it a friend's job.
//
// It's an engine of its own, so an app from before this refuses it, and a computer whose lending is off offers nothing by that name. What a
// computer offers here isn't in any list a card chooses from: only loans.js and Settings ask.

export const LENT = 'picture-lent';
export const MOST_PICTURES = 3; // that a friend may add to one job
const TERM = /^[0-9a-f]{32}$/; // made anew at that computer each time lending is switched on there

/** The part of an offer that is only for lending. A term says which switching on it is, so that no loan from before comes back with a new one. */
export function lentIn(o) {
  const n = (v) => (Number.isInteger(v) && v >= 0 ? Math.min(v, 1000) : 0);
  return {
    term: TERM.test(o.term) ? o.term : '',
    joins: Math.max(1, Math.min(n(o.joins), MOST_PICTURES)),
    used: n(o.used),
    most: n(o.most),
  };
}

/** rows(email): that person's computers. The rest as in clients.js. */
export function makeClientLent({ rows, offersOf, connected, send }) {
  /** What this person's computers offer to lend: [{ computer, name, on: whether it's there now, offers: [{ id, name, term, joins, used, most }] }]. One with lending off has no offers. */
  const lending = (email) =>
    rows(email).map((r) => ({
      computer: r.id,
      name: r.name,
      on: connected(r.id),
      offers: offersOf(r)
        .filter((o) => o.engine === LENT && o.term)
        .map(({ id, name, term, joins, used, most, on }) => ({ id, name, term, joins, used, most, on })),
    }));
  /**
   * Have a friend's picture made. owner: whose computer it is. model and term: as on the loan. request: { loan, called, words, frame, pictures: JPEGs in
   * base64 }, and nothing else goes along. Resolves as ask() in clients.js, or throws: what the computer says of a failure is a word for the owner (loans.js), never for the friend.
   */
  async function lend(
    owner,
    computer,
    model,
    term,
    { loan, called, words, frame, pictures = [] },
    { signal, onTook, big } = {},
  ) {
    const row = rows(owner).find((r) => r.id === computer),
      offered = row && offersOf(row).find((o) => o.engine === LENT && o.id === model && o.term === term);
    if (!offered || !connected(computer)) throw new Error('away');
    return send(
      row,
      offered,
      { loan, term, called, words, frame, pictures },
      { signal, onTook, engine: LENT, guest: loan, big },
    );
  }
  return { lending, lend };
}
