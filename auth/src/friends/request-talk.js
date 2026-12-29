// What the owner and a friend say to each other about a request that waits (visitor-wishes.js), before the owner accepts or declines it. It starts nothing, and no agent hears of it.
//
// - The owner begins: a friend can only answer. Only that friend sees it, and only while what was shown is on.
// - It's kept with its request and goes when that's answered, or gone. Accepted, the talk goes along as an account of what the two said (visitorWrote in agents/handed.js): what the
//   owner says to a friend is never an instruction to the agent.
// - All of it stays short enough to go along whole.
import crypto from 'node:crypto';
import { quotable, words } from '../boards/pointed.js';

export const TALK = { note: 300, notes: 20, theirs: 1400, mine: 1500, every: 3000 };
const bad = (status, error) => ({ status, error }),
  sum = (list) => list.reduce((n, x) => n + x.words.length + 2, 0);

export function makeRequestTalk({ db, now = Date.now }) {
  // mine: 1 for the owner's.
  db.exec(`CREATE TABLE IF NOT EXISTS desk_visitor_notes (id TEXT PRIMARY KEY, request TEXT NOT NULL, mine INTEGER NOT NULL, words TEXT NOT NULL, at INTEGER NOT NULL);
    CREATE INDEX IF NOT EXISTS desk_visitor_notes_of ON desk_visitor_notes (request);`);
  const q = {
    add: db.prepare('INSERT INTO desk_visitor_notes (id, request, mine, words, at) VALUES (?, ?, ?, ?, ?)'),
    of: db.prepare('SELECT id, mine, words, at FROM desk_visitor_notes WHERE request = ? ORDER BY at, rowid'),
    settle: db.prepare(
      "DELETE FROM desk_visitor_notes WHERE request NOT IN (SELECT id FROM desk_visitor_wishes WHERE wish = '')",
    ),
  };
  /** All that was said about one, oldest first: [{ id, mine, words, at }]. */
  const of = (id) => q.of.all(id).map((n) => ({ ...n, mine: !!n.mine }));
  /** r: the request. mine: whether it's the owner who says it. Answers { status }, or what's wrong. */
  function add(r, mine, said) {
    const had = of(r.id),
      theirs = had.filter((n) => n.mine === mine),
      clean = words(said, TALK.note + 1),
      text = mine ? clean : quotable(clean);
    if (!text) return bad(400, 'Write something first.');
    if (text.length > TALK.note) return bad(400, `At most ${TALK.note} characters.`);
    if (!mine && !had.some((n) => n.mine)) return bad(403, 'You can answer once there’s a comment.');
    if (!mine && theirs.length && theirs.at(-1).at > now() - TALK.every)
      return bad(429, 'You just sent one. Wait a moment.');
    const most = mine ? TALK.mine : TALK.theirs - r.words.length;
    if (had.length >= TALK.notes || sum(theirs) + text.length > most)
      return bad(409, 'There’s no room for more comments on this request.');
    q.add.run(`n-${crypto.randomBytes(8).toString('hex')}`, r.id, mine ? 1 : 0, text, now());
    return { status: 200 };
  }
  return { of, add, settle: () => q.settle.run() };
}
