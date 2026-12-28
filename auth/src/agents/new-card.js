// A card that Hetu puts on a board for a wish (wish-start.js), while it's still empty: the code it begins with, and where the wish was left. Claude Code
// in its chat then hears that it's new, and may read the rest of that board (neighbours.js). That ends for good, whichever comes first: once Fran uses
// the first code it suggests or saves some, once the card is on another board, or once it's closed to agents.
//
// What it read there can be written into the code it suggests, and a site that's allowed later would get it. So which cards it read is kept with the
// card, and said beside "Use it" and where the card asks for a site or a key (desk/agents/read-for.js).

/** What it shows until then. Hetu's own words only: what Fran wished for isn't in it. */
export const EMPTY = `<div class="card-root card-empty">
  <p>Nothing is made here yet. The chat on this card shows how it’s going.</p>
</div>`;
/** The same for one that's in a cord already, passed by (../custom/in-cord.js). The words stand beside the line that shows the way through. */
export const EMPTY_IN_CORD = `<div class="card-root card-empty">
  <p style="margin-left: 72px; text-align: start">Nothing is made here yet, so what comes in goes straight on. The chat on this card shows how it’s going.</p>
</div>`;
export const isEmpty = (code) => code === EMPTY || code === EMPTY_IN_CORD;

export function makeNewCards(db) {
  // made: its artifact. place: where it was wished for, { x, y } and the cord if it was on one. looked: the cards that were read for it. over: no wider reading any more.
  db.exec(
    `CREATE TABLE IF NOT EXISTS desk_new_cards (email TEXT NOT NULL, card TEXT NOT NULL, board TEXT NOT NULL, made TEXT NOT NULL, place TEXT NOT NULL,
      looked TEXT NOT NULL DEFAULT '[]', over INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (email, card))`,
  );
  const q = {
      put: db.prepare('INSERT OR REPLACE INTO desk_new_cards (email, card, board, made, place) VALUES (?, ?, ?, ?, ?)'),
      known: db.prepare(
        'INSERT OR IGNORE INTO desk_new_cards (email, card, board, made, place, over) VALUES (?, ?, ?, ?, ?, 1)',
      ),
      get: db.prepare('SELECT * FROM desk_new_cards WHERE email = ? AND card = ?'),
      of: db.prepare('SELECT looked FROM desk_new_cards WHERE email = ? AND made = ?'),
      looked: db.prepare('UPDATE desk_new_cards SET looked = ? WHERE email = ? AND card = ?'),
      over: db.prepare('UPDATE desk_new_cards SET over = 1 WHERE email = ? AND card = ?'),
      all: db.prepare('SELECT card FROM desk_new_cards WHERE email = ?'),
      drop: db.prepare('DELETE FROM desk_new_cards WHERE email = ? AND card = ?'),
    },
    lower = (email) => String(email).toLowerCase();
  return {
    put: (email, card, { board, made, place }) => q.put.run(lower(email), card, board, made, JSON.stringify(place)),
    drop: (email, card) => q.drop.run(lower(email), card),
    /** Its place while the board may still be read for it, or null. now: { board, closed, own: its artifact as it is }. Going back to the first code makes a later version, so that opens nothing again. */
    of(email, card, { board, closed, own }) {
      const r = q.get.get(lower(email), card);
      if (!r || r.over) return null;
      if (!closed && r.board === board && own?.id === r.made && own.version === 1 && isEmpty(own.code))
        return JSON.parse(r.place);
      q.over.run(lower(email), card);
      return null;
    },
    /** The cord it was wished for on, or null. Whether that's still there is for the board to say. */
    cordOf: (email, card) => JSON.parse(q.get.get(lower(email), card)?.place ?? '{}').cord ?? null,
    /** These cards were read for it. */
    looked(email, card, ids) {
      const r = q.get.get(lower(email), card),
        had = r ? JSON.parse(r.looked) : [],
        all = [...new Set([...had, ...ids])].filter((id) => id !== card);
      if (r && all.length > had.length) q.looked.run(JSON.stringify(all), lower(email), card);
    },
    /** The same for a card that isn't new, whose work came from the board's own chat, where any card of the board may be read (agent.js). */
    lookedFrom(email, card, { board, made, ids }) {
      q.known.run(lower(email), card, board, made, '{}');
      this.looked(email, card, ids);
    },
    /** Which cards were read before this artifact's code was written: { read: [ids] }, or nothing. */
    readFor(email, made) {
      const ids = JSON.parse(q.of.get(lower(email), made)?.looked ?? '[]');
      return ids.length ? { read: ids } : {};
    },
    /** Those on no board any more go. */
    clear(email, stays) {
      for (const { card } of q.all.all(lower(email))) if (!stays.has(card)) q.drop.run(lower(email), card);
    },
  };
}
