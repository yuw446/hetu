// Boards an agent made that this person hasn't opened yet: they have a mark on their tabs (desk/boards/unopened.js). It goes with the account, so
// a board opened on one device is new on none.

/** After the table desk_makers is there (desk.js). */
export function makeUnopened(db, now) {
  if (!db.prepare("SELECT 1 FROM pragma_table_info('desk_makers') WHERE name = 'opened'").get()) {
    db.exec('ALTER TABLE desk_makers ADD COLUMN opened INTEGER');
    db.exec('UPDATE desk_makers SET opened = at'); // from before this was kept: nobody knows, and a mark on nearly every board says nothing
  }
  const open = db.prepare('UPDATE desk_makers SET opened = ? WHERE email = ? AND board = ? AND opened IS NULL');
  const left = db.prepare(
    'SELECT m.board FROM desk_makers m JOIN desk_boards b ON b.email = m.email AND b.id = m.board WHERE m.email = ? AND m.opened IS NULL',
  );
  const who = (email) => String(email).toLowerCase();
  return {
    /** This person opened a board. */
    opened: (email, board) => void open.run(now(), who(email), board),
    /** The ids of those they haven't opened. */
    unopened: (email) => left.all(who(email)).map((r) => r.board),
  };
}
