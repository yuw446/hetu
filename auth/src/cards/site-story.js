// The story of a website (site.js): every page that went online at its name, with the cards it was made of, a small picture, and what it changed.
//   - A page is kept at the press that puts it online, the newest KEEP of each website. The one from before there were stories is kept when it's first asked for.
//   - Only the owner gets to see them (routes/api/outlets.js), and no visitor's request reads them. An AI is told when, and which cards (agents/websites.js).
//   - Going back puts the very same page online again, by the same press and the same fresh check as publishing. It changes nothing on the board.
//   - They go when their owner deletes them, or GONE after the website was taken offline. The privacy notice says so (terms/privacy.md).
import zlib from 'node:zlib';

export const KEEP = 30,
  GONE = 30 * 24 * 3600_000;
const FAST = { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 5 } }; // its window takes in a whole page, so that code in both the page and its parts counts once
const pack = (v) => zlib.brotliCompressSync(JSON.stringify(v), FAST),
  unpack = (b) => JSON.parse(zlib.brotliDecompressSync(b).toString());

/** What a change is about, for a line in a list: { cards: [{ card, name, kind }], also: what else differs }. changes: from siteChanges, or null. */
export const briefOf = (changes) =>
  changes && {
    cards: changes.cards.map(({ card, name, kind }) => ({ ...(card ? { card } : {}), name, kind })),
    also: Object.keys(changes).filter((k) => k !== 'cards'),
  };

/** row(name): what's online there now, as desk_site has it, or undefined. pageHash(name, page): what a page at a name is known by.
 *  between(was, parts, name): what differs from the page `was` to one made of these parts, or null when that can't be told. */
export function makeStory({ db, row, between, wasOf, pageHash, now = Date.now }) {
  db.exec(
    `CREATE TABLE IF NOT EXISTS desk_site_story (site TEXT NOT NULL, n INTEGER NOT NULL, email TEXT NOT NULL, card TEXT NOT NULL, title TEXT NOT NULL, at INTEGER NOT NULL, how TEXT NOT NULL, back INTEGER NOT NULL DEFAULT 0, hash TEXT NOT NULL, brief TEXT NOT NULL, picture TEXT NOT NULL, kept BLOB NOT NULL, gone INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (site, n))`,
  );
  const q = {
    list: db.prepare(
      'SELECT n, card, title, at, how, back, hash, brief, gone FROM desk_site_story WHERE site = ? AND email = ? ORDER BY n DESC',
    ),
    one: db.prepare('SELECT * FROM desk_site_story WHERE site = ? AND email = ? AND n = ?'),
    before: db.prepare('SELECT * FROM desk_site_story WHERE site = ? AND email = ? AND n < ? ORDER BY n DESC LIMIT 1'),
    last: db.prepare('SELECT n, email FROM desk_site_story WHERE site = ? ORDER BY n DESC LIMIT 1'),
    ofCard: db.prepare(
      'SELECT site FROM desk_site_story WHERE card = ? AND email = ? ORDER BY at DESC, n DESC LIMIT 1',
    ),
    add: db.prepare(
      'INSERT INTO desk_site_story (site, n, email, card, title, at, how, back, hash, brief, picture, kept) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    ),
    back: db.prepare('UPDATE desk_site_story SET gone = 0 WHERE site = ?'),
    gone: db.prepare('UPDATE desk_site_story SET gone = ? WHERE site = ?'),
    most: db.prepare('DELETE FROM desk_site_story WHERE site = ? AND n <= ?'),
    nth: db.prepare('SELECT n FROM desk_site_story WHERE site = ? ORDER BY n DESC LIMIT 1 OFFSET ?'),
    drop: db.prepare('DELETE FROM desk_site_story WHERE site = ? AND email = ? AND n = ?'),
    others: db.prepare('DELETE FROM desk_site_story WHERE site = ? AND email <> ?'),
    old: db.prepare('DELETE FROM desk_site_story WHERE gone > 0 AND gone <= ?'),
  };
  const tidy = () => q.old.run(now() - GONE);
  const write = (name, r, { how, back = 0, brief = null }) => {
    q.others.run(name, r.email); // a name that was somebody else's before
    const n = (q.last.get(name)?.n ?? 0) + 1,
      kept = pack({ page: r.page, codes: r.codes, parts: r.parts });
    q.add.run(
      name,
      n,
      r.email,
      r.card,
      r.title,
      r.at,
      how,
      back,
      pageHash(name, r.page),
      JSON.stringify(brief),
      r.picture,
      kept,
    );
    q.back.run(name);
    const over = q.nth.get(name, KEEP);
    if (over) q.most.run(name, over.n);
  };
  /** The page that's online already, from before there were stories. */
  const begin = (name) => {
    const r = row(name);
    if (r && !q.last.get(name)) write(name, r, { how: 'began' });
  };
  const full = (r) => r && { ...r, ...unpack(r.kept) };

  return {
    tidy,
    begin,
    /** A page has just gone online: the row of desk_site as it is now. was: the one before it, or undefined. back: the number of the page it went back to. */
    add(name, was, back = 0) {
      const r = row(name),
        newest = q.last.get(name);
      if (was && was.page === r.page && newest) return; // only its second address is another one
      const brief = was ? briefOf(between(was, JSON.parse(r.parts || 'null') || wasOf(r, name), name)) : null;
      write(name, r, { how: back ? 'back' : was ? 'update' : 'online', back, brief });
    },
    offline: (name) => q.gone.run(now(), name),
    /** The website a card is or was online as, or ''. */
    siteOf: (email, card) => q.ofCard.get(card, email)?.site || '',
    list: (email, name) => {
      tidy();
      return q.list.all(name, email).map((r) => ({ ...r, brief: JSON.parse(r.brief) }));
    },
    one: (email, name, n) => full(q.one.get(name, email, n)),
    /** What one of them changed: { changes } beside the one kept before it, { changes: null } when that can't be told, and none for the first. */
    changes(email, name, n) {
      const r = full(q.one.get(name, email, n)),
        was = full(q.before.get(name, email, n));
      if (!r || !was) return {};
      if (r.page === was.page) return { changes: { cards: [] } };
      const parts = wasOf(r, name);
      return { changes: parts && between(was, parts, name) };
    },
    drop: (email, name, n) => q.drop.run(name, email, n).changes > 0,
  };
}
