// What the owner called things when they last shared (desk/friends/friends-window.js): their own name, and what a board is called for friends where that isn't the board's name. The window fills it in the next time.
// Kept only when something is really shared, for its owner alone. Nothing of it goes anywhere until they press the button with it in sight.
const HOUR = 3_600_000;
const NAME = ''; // in a board's place: the owner's own name

const line = (s, n) =>
  String(s ?? '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, n)
    .trim();

export function makeLastTime({ db, desk, now = Date.now }) {
  db.exec(
    'CREATE TABLE IF NOT EXISTS desk_share_names (email TEXT NOT NULL, board TEXT NOT NULL, said TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (email, board))',
  );
  const q = {
      get: db.prepare('SELECT said FROM desk_share_names WHERE email = ? AND board = ?'),
      boards: db.prepare("SELECT board FROM desk_share_names WHERE email = ? AND board <> ''"),
      set: db.prepare(
        'INSERT INTO desk_share_names (email, board, said, at) VALUES (?, ?, ?, ?) ON CONFLICT(email, board) DO UPDATE SET said = excluded.said, at = excluded.at',
      ),
      drop: db.prepare('DELETE FROM desk_share_names WHERE email = ? AND board = ?'),
      owners: db.prepare("SELECT DISTINCT email FROM desk_share_names WHERE board <> ''"),
      forget: db.prepare('DELETE FROM desk_share_names WHERE email = ?'),
    },
    low = (e) => String(e).toLowerCase(),
    nameOf = (e, board) => line(desk.list(e).find((b) => b.id === board)?.name, 60);
  const keep = (e, board, said) => (said ? q.set.run(e, board, said, now()) : q.drop.run(e, board));
  /** What boards that are gone were called goes too. */
  function drop(e) {
    const there = new Set(desk.list(e).map((b) => b.id));
    for (const x of q.boards.all(e)) if (!there.has(x.board)) q.drop.run(e, x.board);
  }
  let looked = 0;
  return {
    /** What the window starts with: { by, title }. A board goes by its own name until its owner called it something else. */
    names(email, board) {
      const e = low(email);
      return { by: q.get.get(e, NAME)?.said || '', title: q.get.get(e, board)?.said || nameOf(e, board) };
    },
    /** It was shared like this. A title that's just the board's name isn't kept, so that a new name of the board counts. */
    shared(email, { board, by, title }) {
      const e = low(email),
        t = line(title, 60);
      keep(e, NAME, line(by, 40));
      keep(e, board, t === nameOf(e, board) ? '' : t);
      drop(e);
    },
    /** Looks once an hour for boards that are gone. */
    tick() {
      if (now() - looked < HOUR) return;
      looked = now();
      for (const { email } of q.owners.all()) drop(email);
    },
    forget: (email) => void q.forget.run(low(email)),
  };
}
