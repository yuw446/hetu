// Which cards a camera, a shared screen, a recording of one or a Browser card has reached, however far along the cords. How they look isn't shown to an agent
// (../agents/card-looks.js): that would let it see the room, or a page that's signed in to.
//
// It's kept, as the reach of a private card is (spread.js): a custom card can hold a frame after its cord was pulled, and so can one whose
// camera card is gone. A card is open again once everything it saved was deleted (cleared), unless something still leads to it.
import { reached } from '../cards/private.js';

const FILMS = new Set(['camera', 'screen', 'capture', 'browser']);
/** Whether a card is itself one of those. */
export const films = (p) => FILMS.has(p.app);

/** boards(email): every board, the closed ones too. */
export function makeFilmed({ db, boards }) {
  db.exec(
    'CREATE TABLE IF NOT EXISTS desk_filmed (email TEXT NOT NULL, card TEXT NOT NULL, PRIMARY KEY (email, card))',
  );
  const q = {
      all: db.prepare('SELECT card FROM desk_filmed WHERE email = ?'),
      add: db.prepare('INSERT OR IGNORE INTO desk_filmed (email, card) VALUES (?, ?)'),
      drop: db.prepare('DELETE FROM desk_filmed WHERE email = ? AND card = ?'),
    },
    low = (email) => String(email).toLowerCase();
  /** The ids of those cards, with the ones that are new kept. more: ways there were besides those on the boards (../cards/private.js, flowsOf). */
  function now(email, more) {
    const e = low(email),
      had = new Set(q.all.all(e).map((r) => r.card)),
      all = boards(e);
    if (!had.size && !all.some((b) => b.layout.panes.some(films))) return had;
    const out = reached(all, had, films, false, more);
    for (const id of out) if (!had.has(id)) q.add.run(e, id);
    return out;
  }
  /** A copy from a computer is on the boards now (back.js). ways: what led where there. One that starts at a card that isn't here may have started at a camera. */
  function came(email, ways) {
    const e = low(email),
      there = new Set(boards(e).flatMap((b) => b.layout.panes.map((p) => p.id)));
    for (const [from, to] of ways) if (!there.has(from) && there.has(to)) q.add.run(e, to);
    now(e, ways);
  }
  /** A new card that holds the same as one of these (copies.js, the library) is one too. */
  const add = (email, card) => void q.add.run(low(email), card);
  /** All that this card saved was deleted. */
  const cleared = (email, card) => void q.drop.run(low(email), card);
  return { now, came, add, cleared };
}
