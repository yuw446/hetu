// A message in a chat is kept once, however often the page sends it. The page gives each message a key of its own (desk/agents/talk-out.js) and sends
// it again with the same one when no answer came: the first may have arrived all the same. A key only says which message it is, and opens nothing:
// with another chat, other words or other files it's refused.
//
// A key stays when its message is taken off, so that a late second try doesn't bring it back. After KEEPS it goes.
import crypto from 'node:crypto';

const KEY = /^[0-9a-z-]{16,64}$/,
  KEEPS = 30 * 24 * 60 * 60 * 1000;

export function makeSentOnce({ db, now = Date.now }) {
  db.exec(`CREATE TABLE IF NOT EXISTS desk_talk_sent (
      email TEXT NOT NULL, key TEXT NOT NULL, wish TEXT NOT NULL, what TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (email, key));`);
  const q = {
    has: db.prepare('SELECT what FROM desk_talk_sent WHERE email = ? AND key = ?'),
    put: db.prepare('INSERT OR IGNORE INTO desk_talk_sent (email, key, wish, what, at) VALUES (?, ?, ?, ?, ?)'),
    all: db.prepare('SELECT wish, key FROM desk_talk_sent WHERE email = ?'),
    old: db.prepare('DELETE FROM desk_talk_sent WHERE at < ?'),
  };
  const lower = (email) => String(email).toLowerCase();
  /** What a message says, as a mark: its chat, words and files. */
  const mark = (b) =>
    crypto
      .createHash('sha256')
      .update(JSON.stringify([b.card ?? '', b.words ?? '', b.files ?? []]))
      .digest('hex');
  return {
    fits: (key) => typeof key === 'string' && KEY.test(key),
    /** Whether this very message was kept already. False too when it's another one under that key: see other(). */
    has: (email, b) => q.has.get(lower(email), b.key)?.what === mark(b),
    other: (email, b) => (q.has.get(lower(email), b.key)?.what ?? mark(b)) !== mark(b),
    /** In the same turn as the message was written. b: as the page sent it, m: that message. */
    put(email, b, m) {
      q.old.run(now() - KEEPS);
      if (m) q.put.run(lower(email), b.key, m.id, mark(b), now());
    },
    /** For the page, which goes by them to know that a message has arrived: message → key, also of those that were taken off since. */
    keys: (email) => Object.fromEntries(q.all.all(lower(email)).map((r) => [r.wish, r.key])),
  };
}
