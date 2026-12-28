// What friends wrote in someone's notes during a live show (writing.js), as far as it lasts longer than the show: who wrote in which note, and what their words may do then.
//   - A friend is an id in the versions of a note, and their address is only here, once. So it can be taken away later without a version being written anew.
//   - A note that a friend wrote in counts as text from outside from then on (agents/uses.js), whoever changes it after.
//   - Nothing begins to work with a friend's words by itself. Whatever would is asked about here (stop), and waits until its owner presses that very card. It holds for every kind of card,
//     along every cord, a trigger's too, and through other cards and boards. A press on a card before it doesn't count, nor does an agent's.
//   - Going back to before their words lets go of all that waited for them.
import crypto from 'node:crypto';
import { feeders } from '../../desk/agents/uses.js';
import { calledIn } from '../../desk/cards/dress.js';
import { joined } from '../../desk/boards/nest.js';

const low = (s) => String(s ?? '').toLowerCase(),
  MOST = 30; // notes and cards told of at once

/** editNote(email, id, act, body): the notes service. told(email): the open pages hear of it. */
export function makeVisitors({ db, desk, editNote = null, told = () => {}, now = Date.now }) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS desk_friends (id TEXT PRIMARY KEY, email TEXT NOT NULL, address TEXT NOT NULL, UNIQUE (email, address));
    -- first and last: the version before their words, and the newest of theirs. seen: its owner has answered for the line on the card. at: when they last wrote, 0 once it was gone back from. kept: when they last wrote before what this line is about, for going back from only that.
    CREATE TABLE IF NOT EXISTS desk_friend_notes (email TEXT NOT NULL, piece TEXT NOT NULL, friend TEXT NOT NULL, first INTEGER NOT NULL, last INTEGER NOT NULL,
      at INTEGER NOT NULL, seen INTEGER NOT NULL DEFAULT 0, kept INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (email, piece, friend));
    CREATE TABLE IF NOT EXISTS desk_friend_yes (email TEXT NOT NULL, card TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (email, card));`);
  const q = {
    friend: db.prepare('SELECT id FROM desk_friends WHERE email = ? AND address = ?'),
    add: db.prepare('INSERT INTO desk_friends (id, email, address) VALUES (?, ?, ?)'),
    who: db.prepare('SELECT address FROM desk_friends WHERE id = ? AND email = ?'),
    marked: db.prepare('SELECT 1 FROM desk_friend_notes WHERE email = ? AND piece = ? LIMIT 1'),
    one: db.prepare('SELECT * FROM desk_friend_notes WHERE email = ? AND piece = ? AND friend = ?'),
    put: db.prepare(
      'INSERT OR REPLACE INTO desk_friend_notes (email, piece, friend, first, last, at, seen, kept) VALUES (?, ?, ?, ?, ?, ?, 0, ?)',
    ),
    let: db.prepare(
      'DELETE FROM desk_friends WHERE email = ? AND address = ? AND id NOT IN (SELECT friend FROM desk_friend_notes)',
    ),
    since: db.prepare('SELECT DISTINCT piece FROM desk_friend_notes WHERE email = ? AND at > ?'),
    unseen: db.prepare('SELECT * FROM desk_friend_notes WHERE email = ? AND seen = 0 ORDER BY at DESC LIMIT ?'),
    onNote: db.prepare('SELECT * FROM desk_friend_notes WHERE email = ? AND piece = ? AND seen = 0 ORDER BY at DESC'),
    see: db.prepare('UPDATE desk_friend_notes SET seen = 1 WHERE email = ? AND piece = ?'),
    undo: db.prepare(
      'UPDATE desk_friend_notes SET at = kept WHERE email = ? AND piece = ? AND seen = 0 AND first >= ?',
    ),
    yes: db.prepare('SELECT at FROM desk_friend_yes WHERE email = ? AND card = ?'),
    say: db.prepare('INSERT OR REPLACE INTO desk_friend_yes (email, card, at) VALUES (?, ?, ?)'),
  };
  const stopped = new Map(); // email → the cards that wait for a press: card → the note's card. In memory: whatever tries again after a restart is stopped again
  const waits = (e) => {
    if (!stopped.has(e)) stopped.set(e, new Map());
    return stopped.get(e);
  };
  function idOf(email, address) {
    const e = low(email),
      a = low(address),
      had = q.friend.get(e, a);
    if (had) return had.id;
    const id = crypto.randomBytes(6).toString('hex');
    q.add.run(id, e, a);
    return id;
  }
  /** They're not on any board with this owner any more: their address goes, unless words of theirs are in a note, whose versions say who wrote them. */
  const letGo = (email, address) => void q.let.run(low(email), low(address));
  /** Whom an id in a version stands for, for its owner alone. */
  const nameOf = (email, id) => q.who.get(String(id), low(email))?.address || 'A visitor';
  /** A friend's words were saved: on top of version from, as version to. */
  function wrote(email, piece, address, from, to) {
    const e = low(email),
      id = idOf(e, address),
      had = q.one.get(e, piece, id);
    q.put.run(e, piece, id, had && !had.seen ? had.first : from, to, now(), had ? (had.seen ? had.at : had.kept) : 0);
    told(e);
  }
  const marked = (email, piece) => !!piece && !!q.marked.get(low(email), piece);

  /** The card of a note through which a friend's words, that its owner hasn't answered for at this card, reach it. */
  function unread(e, card) {
    const due = new Set(q.since.all(e, q.yes.get(e, card)?.at ?? 0).map((r) => r.piece));
    if (!due.size) return null;
    return (
      feeders(joined(desk.look(e)), card)
        .map((x) => x.pane)
        .find((p) => p.app === 'note' && due.has(p.piece)) ?? null
    );
  }
  /** Whether this card has to wait now: why, or ''. pressed: its owner pressed this very card, which answers for it. */
  function stop(email, card, pressed = false) {
    const e = low(email),
      note = unread(e, card);
    if (!note) {
      stopped.get(e)?.delete(card);
      return '';
    }
    if (pressed) {
      answer(e, card);
      return '';
    }
    const all = waits(e),
      fresh = !all.has(card);
    all.set(card, note.id);
    if (fresh) told(e);
    return `A friend wrote in “${calledIn(note) || 'a note'}”. Read it, then let this card go on.`;
  }
  /** Its owner pressed the card. */
  function answer(email, card) {
    const e = low(email);
    q.say.run(e, card, now());
    if (stopped.get(e)?.delete(card)) told(e);
  }
  /** Its owner has seen the line on the note's card. back: they went back to version back, so words from there on are gone. */
  function saw(email, piece, back = 0) {
    const e = low(email);
    if (back) q.undo.run(e, piece, back);
    q.see.run(e, piece);
    if (back) for (const card of [...(stopped.get(e)?.keys() ?? [])]) if (!unread(e, card)) stopped.get(e).delete(card);
    told(e);
  }
  /** Go back to the version before their words. sure: also when someone else wrote after them. What was there stays a version. */
  async function back(email, piece, sure) {
    const x = onNote(email, piece);
    if (!x || !editNote) return { status: 404, error: 'There’s nothing to go back from any more.' };
    const r = await editNote(low(email), piece, 'restore', { version: x.first, ...(sure ? {} : { only: x.last }) });
    if (r.status === 409)
      return {
        status: 409,
        since: true,
        error:
          'The note was changed after them too, and going back takes that out as well. It stays in the note’s versions.',
      };
    if (r.status !== 200) return { status: r.status, error: r.error || 'That didn’t work. Try again in a moment.' };
    saw(email, piece, x.first);
    return { status: 200, note: r.note, wrote: state(email) };
  }
  /** What waits on a note: { who: addresses, first, last, at }, or null. */
  function onNote(email, piece) {
    const e = low(email),
      rows = q.onNote.all(e, piece);
    return rows.length
      ? {
          who: rows.map((r) => nameOf(e, r.friend)),
          first: Math.min(...rows.map((r) => r.first)),
          last: Math.max(...rows.map((r) => r.last)),
          at: rows[0].at,
        }
      : null;
  }
  /** For the owner's pages: { notes: { piece: as onNote }, stopped: { card: the note's card } }, or null when there's nothing. */
  function state(email) {
    const e = low(email),
      notes = Object.fromEntries([...new Set(q.unseen.all(e, MOST).map((r) => r.piece))].map((p) => [p, onNote(e, p)])),
      cards = Object.fromEntries([...(stopped.get(e) ?? [])].slice(0, MOST));
    return Object.keys(notes).length || Object.keys(cards).length ? { notes, stopped: cards } : null;
  }
  return { idOf, letGo, nameOf, wrote, marked, stop, answer, saw, back, onNote, state };
}
