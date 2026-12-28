// The boards that come with Hetu, such as Background music, 洛书, Neotype Lab and Light bar. Each is a board file in boards/ (boardfile.js), and Settings lists them.
//
// - Someone new finds the ones marked start on their desk, as tabs after their own (start, below). Any other the person adds in Settings.
//   From then on it's theirs to change, and Hetu never changes it.
//   Visitors who aren't signed in get those too (shown.js), so a board marked start is public code. A new or changed card on one that writes what it saved
//   as markup or runs it as code, or that starts other cards, needs a security review: a visitor may open a file with settings from someone else.
// - Closing one keeps it as it is (desk.close), until it's deleted in Settings. Settings brings it back. It can also put a new one in its place, closed or not.
// - A newer Hetu may come with a newer file. Someone who has the board hears that in Settings, and gets it only by starting fresh.
// - Someone who had such a board before it came with Hetu keeps that one: a board of that name with the same cards counts as it,
//   for the two marked before. Not for the others: their names are also those of boards on the owner's desk, which they were made from.
import crypto from 'node:crypto';
import fs from 'node:fs';

/** Their files, in the order Settings has them. about: a line on what it is. start: someone new gets it. before: see above. */
const FILES = [
  {
    key: 'music',
    about: 'Music that never ends, made by its cards: calm, city pop, lo-fi or bossa nova',
    before: true,
  },
  { key: 'luoshu', about: 'Hetu’s own look: colours, sizes and parts to try out', before: true },
  {
    key: 'neotype',
    about: 'Type on an old screen, made by its cards: change the words, letters, colours and channels',
    start: true,
  },
  {
    key: 'lightbar',
    about: 'Light bars that answer a hand: touch them, walk past, and watch the room light up',
    start: true,
  },
];
const read = ({ key, ...more }) => {
  const text = fs.readFileSync(new URL(`./${key}.hetu.json`, import.meta.url), 'utf8'),
    {
      boards: [b],
      code,
    } = JSON.parse(text);
  return {
    key,
    ...more,
    text,
    hash: crypto.hash('sha256', text),
    name: b.name,
    icon: b.icon,
    colour: b.colour,
    cards: code.map((a) => a.name),
  };
};
export const OURS = FILES.map(read);

/** files: boardfile.js. */
export function makeOurs({ db, desk, made, files, ours = OURS, now = Date.now }) {
  // board: which of this person's boards it is, on the desk or closed. hash: the file it was made from, '' for one from before.
  db.exec(`CREATE TABLE IF NOT EXISTS desk_ours (email TEXT NOT NULL, key TEXT NOT NULL, board TEXT NOT NULL, hash TEXT NOT NULL, PRIMARY KEY (email, key));
    CREATE TABLE IF NOT EXISTS desk_ours_told (email TEXT PRIMARY KEY, at INTEGER NOT NULL)`);
  const q = {
    get: db.prepare('SELECT board, hash FROM desk_ours WHERE email = ? AND key = ?'),
    set: db.prepare('INSERT OR REPLACE INTO desk_ours (email, key, board, hash) VALUES (?, ?, ?, ?)'),
    told: db.prepare('INSERT OR IGNORE INTO desk_ours_told (email, at) VALUES (?, ?)'),
  };
  const who = (email) => String(email).toLowerCase();

  /** Where a person's own one is: { board, hash, on, closed }, on being the board on the desk and closed the one that's kept, or null. */
  function own(e, x, boards = desk.look(e)) {
    const r = q.get.get(e, x.key),
      on = r && boards.find((b) => b.id === r.board),
      closed = r && !on && desk.away.get(e, r.board);
    if (on || closed) return { ...r, on: on || null, closed: closed || null };
    const named = x.before ? boards.filter((b) => b.name === x.name) : [];
    if (!named.length) return null;
    const names = new Map(made.list(e).map((a) => [a.id, a.name]));
    const had = named.find((b) => {
      const here = new Set(b.layout.panes.map((p) => p.app === 'made' && names.get(p.made)));
      return x.cards.filter((n) => here.has(n)).length * 2 > x.cards.length;
    });
    if (!had) return null;
    q.set.run(e, x.key, had.id, '');
    return { board: had.id, hash: '', on: had, closed: null };
  }
  /** Which boards on the desk are Hetu's: { id: key }. */
  const mine = (email) => {
    const e = who(email),
      boards = desk.look(e);
    return Object.fromEntries(ours.map((x) => [own(e, x, boards)?.on?.id, x.key]).filter(([id]) => id));
  };
  /** For Settings. newer: Hetu has another version than the one this was made from. */
  const list = (email) => {
    const e = who(email),
      boards = desk.look(e);
    return ours.map((x) => {
      const o = own(e, x, boards);
      return {
        key: x.key,
        name: x.name,
        icon: x.icon,
        colour: x.colour,
        about: x.about,
        ...(o?.on ? { board: o.on.id } : {}),
        ...(o?.closed ? { closedAt: o.closed.closedAt } : {}),
        ...(o?.hash && o.hash !== x.hash ? { newer: true } : {}),
      };
    });
  };

  /** Close one of them. Null when this board isn't. first: this person never closed one before, so they're told where it is. */
  function close(email, id) {
    const e = who(email),
      key = mine(e)[id];
    if (!key) return null;
    const r = desk.close(e, id);
    return r.status === 200 ? { status: 200, closed: key, first: q.told.run(e, now()).changes > 0, ours: mine(e) } : r;
  }

  let turn = Promise.resolve(); // one at a time: two presses at once put one there
  /** Put one on the desk: the closed one as it was left, or a new one when there's none. fresh: a new one in place of the one there is, which is deleted. */
  function open(email, key, { fresh = false } = {}) {
    const go = turn.then(() => put(who(email), key, fresh));
    turn = go.catch(() => {});
    return go;
  }
  async function put(e, key, fresh) {
    const x = ours.find((o) => o.key === key);
    if (!x) return { status: 404, error: 'Hetu has no board like that.' };
    const o = own(e, x),
      done = (board, isNew = false) => ({
        status: 200,
        board,
        ours: mine(e),
        made: made.list(e),
        ...(isNew ? { fresh: true, ...(o?.on ? { gone: o.on.id } : {}) } : {}),
      });
    if (o?.on && !fresh) return done(o.on);
    if (o?.closed && !fresh) {
      const r = desk.openAgain(e, o.board);
      return r.status === 200 ? done(r.board) : r;
    }
    if (o?.closed) {
      const no = desk.mayForget(e, o.board);
      if (no) return no;
    }
    const r = await files.ours(e, x.text);
    if (r.status !== 200) return r;
    // The new one is there by now, so nothing is lost if it couldn't be made. One on the desk gives it its place, unless a sensitive card keeps it.
    let board = r.boards.find((b) => b.id === r.board);
    if (o?.on) {
      const gone = desk.remove(e, o.board);
      if (gone.status !== 200) {
        desk.remove(e, r.board);
        return gone;
      }
      const moved = desk.put(e, r.board, { ...board, position: o.on.position });
      if (moved.board) board = moved.board;
    } else if (o) desk.forget(e, o.board);
    q.set.run(e, x.key, r.board, x.hash);
    return done(board, true);
  }
  /** For someone who opens their desk for the first time: put the ones for them on it. Answers the ids of those boards. One that can't be added is left out: it's in Settings. */
  async function start(email) {
    const ids = [];
    for (const x of ours.filter((o) => o.start)) {
      const r = await open(email, x.key).catch((e) => ({ error: e.message }));
      if (r.board) ids.push(r.board.id);
      else console.error(`The board ${x.name} couldn’t be given to someone new: ${r.error}`);
    }
    return ids;
  }
  /** Delete a closed one for good. */
  function forget(email, key) {
    const e = who(email),
      x = ours.find((o) => o.key === key),
      o = x && own(e, x);
    if (!o?.closed) return { status: 404, error: 'That board isn’t closed any more.' };
    return desk.forget(e, o.board) || { status: 200, ours: list(e) };
  }
  return { mine, list, close, open, start, forget };
}
