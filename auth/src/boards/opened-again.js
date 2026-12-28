// When each custom card last became open to AIs again, so that no yes for its content history (agents/histories.js) covers what it saved while it was closed.
//
// - Shut is a card that's closed to AIs, for whatever reason, one on a board that friends may see, in a show or shared until that's ended, since what they do ends up in what it saves, and one that came from someone else.
// - It's looked at after every change that can close or open a card (note, from boards/desk.js, boards/locks.js, friends/shows.js and friends/stays.js), and once more before each use. When a change is
//   missed the time is that of the next look, so it's too late rather than too early.
// - What was opened before this was kept isn't known. since() says from when on it is.

/** shut(email): a function of a card and its board, true while no AI may read its older content. */
export function makeOpenedAgain({ db, desk, shut, now = Date.now }) {
  db.exec(`CREATE TABLE IF NOT EXISTS desk_reopened (email TEXT NOT NULL, card TEXT NOT NULL, shut INTEGER NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (email, card));
    CREATE TABLE IF NOT EXISTS desk_reopened_since (one INTEGER PRIMARY KEY CHECK (one = 1), at INTEGER NOT NULL)`);
  const q = {
      all: db.prepare('SELECT card, shut FROM desk_reopened WHERE email = ?'),
      one: db.prepare('SELECT shut, at FROM desk_reopened WHERE email = ? AND card = ?'),
      close: db.prepare(
        'INSERT INTO desk_reopened (email, card, shut, at) VALUES (?, ?, 1, 0) ON CONFLICT (email, card) DO UPDATE SET shut = 1',
      ),
      open: db.prepare('UPDATE desk_reopened SET shut = 0, at = ? WHERE email = ? AND card = ?'),
      since: db.prepare('SELECT at FROM desk_reopened_since'),
      begin: db.prepare('INSERT OR IGNORE INTO desk_reopened_since VALUES (1, ?)'),
      people: db.prepare('SELECT DISTINCT email FROM desk_boards'),
    },
    unsure = new Set(); // whose cards couldn't be looked at: until that works again, nothing older is given
  function look(e) {
    const had = new Map(q.all.all(e).map((r) => [r.card, !!r.shut])),
      is = shut(e);
    for (const b of desk.look(e))
      for (const p of b.layout.panes) {
        if (p.app !== 'made') continue;
        const no = is(p, b);
        if (no && !had.get(p.id)) q.close.run(e, p.id);
        else if (!no && had.get(p.id)) q.open.run(now(), e, p.id);
      }
  }
  /** Something changed that can close or open a card. It never stops that change. */
  function note(email) {
    const e = String(email).toLowerCase();
    try {
      look(e);
      if (unsure.delete(e)) for (const r of q.all.all(e)) if (!r.shut) q.open.run(now(), e, r.card);
    } catch (err) {
      unsure.add(e);
      console.error('when a card opened:', String(err?.message || err));
    }
  }
  /** From when on a card's older content may be read: 0 when it wasn't closed since this is kept, Infinity while it is. Look (note) first. */
  function from(email, card) {
    const e = String(email).toLowerCase();
    if (unsure.has(e)) return Infinity;
    const r = q.one.get(e, card);
    return !r ? 0 : r.shut ? Infinity : r.at;
  }
  /** Once, as this begins: which cards are closed now. */
  function begin() {
    if (q.since.get()) return;
    for (const { email } of q.people.all()) note(email);
    q.begin.run(now());
  }
  return { note, from, begin, since: () => q.since.get()?.at ?? now() };
}
