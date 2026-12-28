// What came in a file from someone else (boardfile.js): the ids of its boards and cards. Kept for good, so that no agent reads
// a stranger's words as this person's own, wherever the card goes and whatever runs by now.
//
// A board that this person's own AI sent (sent.js) is marked the same way and treated the same: which connection sent it is only for the words
// a person sees. That comes from the connection Hetu took the file from, and never from the file.

/** The boards that were sent and added before this was kept. Hetu still knows which they were for a week, and a board and its cards were marked one after another. */
function older(db) {
  if (!db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'desk_sent_boards'").get()) return;
  const after = db.prepare('SELECT rowid AS n, id FROM desk_given WHERE email = ? AND rowid >= ? ORDER BY rowid'),
    first = db.prepare('SELECT rowid AS n FROM desk_given WHERE email = ? AND id = ?'),
    mark = db.prepare('UPDATE desk_given SET conn = ? WHERE rowid = ?');
  for (const s of db.prepare("SELECT email, conn, board, cards FROM desk_sent_boards WHERE state = 'added'").all()) {
    const at = first.get(s.email, s.board);
    if (!at) continue;
    let cards = 0,
      next = at.n;
    for (const r of after.all(s.email, at.n)) {
      const card = !r.id.startsWith('b-');
      if (r.n !== next++ || (card ? cards++ >= s.cards : cards)) break;
      mark.run(s.conn, r.n);
    }
  }
}

/** look(email): the boards, only to read. */
export function makeStrangers({ db, look }) {
  db.exec('CREATE TABLE IF NOT EXISTS desk_given (email TEXT NOT NULL, id TEXT NOT NULL, PRIMARY KEY (email, id))');
  if (
    !db
      .prepare('PRAGMA table_info(desk_given)')
      .all()
      .some((c) => c.name === 'conn')
  ) {
    db.exec("ALTER TABLE desk_given ADD COLUMN conn TEXT NOT NULL DEFAULT ''"); // the connection of the AI that sent it
    older(db);
  }
  const q = {
    add: db.prepare('INSERT OR IGNORE INTO desk_given (email, id, conn) VALUES (?, ?, ?)'),
    all: db.prepare('SELECT id, conn FROM desk_given WHERE email = ?'),
  };
  /** conn: the connection of this person's own AI that sent them, when one did. */
  const markGiven = (email, ids, conn = '') => {
    for (const id of ids) q.add.run(String(email).toLowerCase(), id, conn);
  };
  /**
   * Tells which boards and cards are a stranger's: { board(b), card(p, b), conn(p, b) }. artifacts: the ids of the custom artifacts that are.
   * conn: the connection of the AI that sent that card, or '' when that isn't known for sure.
   */
  function given(email, artifacts = new Set()) {
    const ids = new Map(q.all.all(String(email).toLowerCase()).map((r) => [r.id, r.conn]));
    // Folding a chain names its board after its first card, which may be one of these.
    const board = (b) =>
      ids.has(b.id) || (/^Chain: /.test(b.name) && b.layout.panes.some((p) => ids.has(p.id) || artifacts.has(p.made)));
    const theirs = new Set(
      ids.size || artifacts.size
        ? look(email)
            .filter(board)
            .map((b) => b.id)
        : [],
    );
    return {
      board,
      card: (p, b) => ids.has(p.id) || ids.has(b.id) || artifacts.has(p.made) || theirs.has(p.board),
      conn: (p, b) => ids.get(p.id) ?? (artifacts.has(p.made) || theirs.has(p.board) ? '' : ids.get(b.id) || ''),
    };
  }
  return { markGiven, given };
}
