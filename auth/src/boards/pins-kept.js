// The boards a person pinned to the top of the bar, on every device of theirs: a list of board ids in the order they stand (desk/boards/shelf.js).
// It's a setting and not in the boards, so a board that's shared or exported takes no pin along.
import { MOST_PINS, pinnedTo } from '../../desk/boards/shelf-rules.js';

const isId = (x) => typeof x === 'string' && /^[A-Za-z0-9_-]{1,40}$/.test(x);

/** there(email): the ids of this person's boards. */
export function makePinsKept(db, now, there) {
  if (!db.prepare("SELECT 1 FROM pragma_table_info('desk_settings') WHERE name = 'pinned_boards'").get())
    db.exec('ALTER TABLE desk_settings ADD COLUMN pinned_boards TEXT');
  const read = db.prepare('SELECT pinned_boards FROM desk_settings WHERE email = ?'),
    write = db.prepare(
      'INSERT INTO desk_settings (email, pinned_boards, updated_at) VALUES (?, ?, ?) ON CONFLICT(email) DO UPDATE SET pinned_boards = excluded.pinned_boards, updated_at = excluded.updated_at',
    );
  const list = (email) => JSON.parse(read.get(String(email).toLowerCase())?.pinned_boards || '[]');
  /** What the settings say of it: { pins }, or {} when none is pinned. */
  const of = (email) => {
    const pins = list(email);
    return pins.length ? { pins } : {};
  };
  /**
   * Pin a board, move it among the pinned ones, or take it out: { board, on, before }. before: the id of the one it goes before; left out, one that's
   * new goes last and one that's there stays. Only the one change is sent, so a device that hasn't heard of the others' leaves them be.
   * Boards that are gone leave the list. Answers '' when it's done, or why it isn't: 'bad' or 'full'.
   */
  function set(email, change) {
    const { board, on, before } = change || {};
    if (!isId(board) || typeof on !== 'boolean' || (before != null && !isId(before))) return 'bad';
    const e = String(email).toLowerCase(),
      ids = new Set(there(e)),
      had = list(e).filter((id) => id === board || ids.has(id)),
      next = pinnedTo(had, change); // the board itself may be new, and not saved yet
    if (next.length > MOST_PINS && next.length > had.length) return 'full';
    write.run(e, next.length ? JSON.stringify(next) : null, now());
    return '';
  }
  return { of, list, set };
}
