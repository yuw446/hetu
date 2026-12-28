// Boards an agent made: which one, by the name its program gives itself, and when. A deleted board keeps its line for a day, since it
// still counts as made, and longer while its versions can bring it back (make in desk.js).
import { makeUnopened } from './unopened.js';

export function makeMakers(db, now) {
  db.exec(
    'CREATE TABLE IF NOT EXISTS desk_makers (email TEXT NOT NULL, board TEXT NOT NULL, name TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (email, board))',
  );
  const unopened = makeUnopened(db, now),
    all = db.prepare(
      'SELECT m.board, m.name, m.at, m.opened FROM desk_makers m JOIN desk_boards b ON b.email = m.email AND b.id = m.board WHERE m.email = ?',
    );
  /** The boards of this person that an agent made: { id: { name, at, unopened } }. */
  const makers = (email) =>
    Object.fromEntries(
      all
        .all(String(email).toLowerCase())
        .map((r) => [r.board, { name: r.name, at: r.at, ...(r.opened ? {} : { unopened: true }) }]),
    );
  return { makers, unopened };
}
