// Someone asks Fran to come and look at a board, some cards or a part of a board: an AI through Hetu's MCP (view_ask, ../../src/boards.js), or a friend
// Fran is showing cards to, from their page (friends/shows.js). The question waits on the desk (desk/agents/come-look.js) until Fran presses Go or Not now.
//
// - Nothing moves by itself, and going there presses, runs and changes nothing. A tour (tour.js) is for walking Fran through things; this is one place, whenever Fran has time.
// - Who asks hears whether Fran went or said not now, not that Fran is there still, or where Fran looks. An AI also hears, while its question waits, whether the desk is open.
// - So that nobody can nag: EACH wait at once for one AI, ALL in all, and so many an hour. A no holds for that same place whoever asks, and for a while for everything
//   from the one who asked. A full list refuses the next one, and pushes none out.
// - An AI's questions are kept in the database for a day, since Fran may be away and Hetu may start anew. Its words go with the answer. A friend's are in memory only, one at a time, and end with what they're shown.
import crypto from 'node:crypto';
import { NO_TRAIL } from '../system/trail.js';
import { No, pointedAt, quotable, words } from './pointed.js';

const MINUTE = 60_000,
  HOUR = 60 * MINUTE;
export const LIMITS = {
  waits: 24 * HOUR,
  open: 12_000, // a page looks every 4 seconds (desk.js)
  each: 4,
  all: 10,
  friends: 5,
  anHour: 12,
  noPlace: HOUR,
  noFrom: 5 * MINUTE,
  friendEvery: MINUTE,
  friendHour: 10,
};
const KEPT = 7 * 24 * HOUR,
  MAX_WHY = 120,
  FRIEND_WHY = 80,
  FAR = 1e6;

/** What the AI hears of a question, by its state. */
const SAYS = {
  waiting:
    'Fran hasn’t answered yet. It waits on the desk for a day. Go on with your work, and don’t ask again for the same thing.',
  went: 'Fran pressed Go and was brought there.',
  'not now': 'Fran said not now. Go on without it, and don’t ask again unless Fran wants it.',
  gone: 'What you pointed at isn’t there any more, so the question went away.',
  over: 'Nobody answered within a day, or you took it back, so the question went away.',
};

/** A part of a board, as board_view gives it: { x, y, width, height }. */
function partOf(v) {
  if (v === undefined || v === null) return null;
  const n = [v.x, v.y, v.width, v.height];
  if (!n.every(Number.isFinite) || n.some((x) => Math.abs(x) > FAR) || v.width < 48 || v.height < 48)
    throw new No(
      'shows is a part of the board, { x, y, width, height }, as board_view gives it, at least 48 wide and high.',
    );
  const [x, y, w, h] = n.map(Math.round);
  return { x, y, w, h };
}

/** stands(email, conn): whether that AI may still ask. nameOf(email, conn): what the desk calls it. told(email): something changed for their open pages. */
export function makeLooks({
  db,
  desk,
  trail = NO_TRAIL,
  told = () => {},
  stands = () => true,
  nameOf = () => 'An AI',
  now = Date.now,
  limits = {},
}) {
  const L = { ...LIMITS, ...limits };
  db.exec(`CREATE TABLE IF NOT EXISTS desk_looks (id TEXT PRIMARY KEY, email TEXT NOT NULL, conn TEXT NOT NULL, place TEXT NOT NULL, why TEXT NOT NULL,
    state TEXT NOT NULL, at INTEGER NOT NULL, ended INTEGER NOT NULL)`);
  const q = {
    add: db.prepare("INSERT INTO desk_looks VALUES (?, ?, ?, ?, ?, 'waiting', ?, 0)"),
    waits: db.prepare("SELECT * FROM desk_looks WHERE email = ? AND state = 'waiting' ORDER BY at"),
    one: db.prepare('SELECT * FROM desk_looks WHERE id = ? AND email = ?'),
    end: db.prepare("UPDATE desk_looks SET state = ?, ended = ?, why = '' WHERE id = ? AND state = 'waiting'"),
    lately: db.prepare('SELECT count(*) n FROM desk_looks WHERE email = ? AND conn = ? AND at > ?'),
    nos: db.prepare("SELECT conn, place, ended FROM desk_looks WHERE email = ? AND state = 'not now' AND ended > ?"),
    old: db.prepare('DELETE FROM desk_looks WHERE at <= ?'),
  };
  const low = (email) => String(email).toLowerCase(),
    seen = new Map(), // email → when a page of theirs last looked
    friends = new Map(); // id → { id, email, show, who, by, place, why, at, answer(state) }
  /** Whether a place is there still. Their boards are read once for as many as are asked about, and only when there's one. */
  const thereFor = (e) => {
    let boards;
    return ({ board, cards }) => {
      const b = (boards ??= desk.look(e)).find((x) => x.id === board);
      return !!b && cards.every((id) => b.layout.panes.some((p) => p.id === id));
    };
  };
  const close = (state, r) => q.end.run(state, now(), r.id);

  /** Those of AIs that still wait, oldest first. One that's too old, or whose place or AI is gone, isn't asked any more. */
  function open(e, there = thereFor(e)) {
    return q.waits.all(e).flatMap((r) => {
      const place = JSON.parse(r.place),
        why = r.at <= now() - L.waits || !stands(e, r.conn) ? 'over' : there(place) ? '' : 'gone';
      if (!why) return [{ ...r, place }];
      close(why, r);
      return [];
    });
  }
  const friendsOf = (e, there = thereFor(e)) => {
    for (const f of [...friends.values()])
      if (f.email === e && !there(f.place)) {
        friends.delete(f.id);
        f.answer('gone');
      }
    return [...friends.values()].filter((f) => f.email === e);
  };

  // ---------- an AI ----------
  const answer = (e, id, state) => ({
    ask: id,
    state,
    next:
      state === 'waiting' && now() - (seen.get(e) ?? -Infinity) > L.open
        ? 'Fran’s desk isn’t open just now. The question waits there for a day and shows once it’s open, so go on with your work.'
        : SAYS[state],
  });
  function ask(e, a, conn) {
    q.old.run(now() - KEPT);
    const { board, cards } = pointedAt(desk, e, a),
      shows = partOf(a.shows),
      why = quotable(words(a.why, MAX_WHY));
    if (shows && cards.length) throw new No('Give cards or shows, not both.');
    if (shows && !words(a.board, 80)) throw new No('shows needs its board too.');
    if (!why) throw new No('why is needed: what there is to see, in a few words, so Fran can decide whether to go.');
    const place = { board, cards, ...(shows ? { shows } : {}) },
      kept = JSON.stringify(place),
      all = open(e),
      own = all.filter((r) => r.conn === conn),
      had = own.find((r) => JSON.stringify(r.place) === kept);
    if (had) return { ...answer(e, had.id, 'waiting'), board: { id: board }, card: cards[0] };
    const nos = q.nos.all(e, now() - Math.max(L.noPlace, L.noFrom));
    if (
      nos.some(
        (r) => (r.place === kept && r.ended > now() - L.noPlace) || (r.conn === conn && r.ended > now() - L.noFrom),
      )
    )
      throw new No('Fran just said not now. Go on without it, and don’t ask again unless Fran wants it.');
    if (own.length >= L.each || all.length >= L.all)
      throw new No('Fran has enough of these waiting already. Say in the chat what there is to see, with its link.');
    if (q.lately.get(e, conn, now() - HOUR).n >= L.anHour)
      throw new No('You asked Fran to look at many things in the last hour. Say it in the chat, with its link.');
    const id = `l-${crypto.randomBytes(12).toString('hex')}`;
    q.add.run(id, e, conn, kept, why, now());
    told(e);
    return { ...answer(e, id, 'waiting'), board: { id: board }, card: cards[0] };
  }
  /** view_ask, as this person. Answers { status, ...result } or { status, message }. */
  function tool(email, args, conn = '') {
    const e = low(email),
      a = args && typeof args === 'object' ? args : {};
    try {
      if (a.ask === undefined || a.ask === null || a.ask === '') return { status: 200, ...ask(e, a, conn) };
      open(e);
      const r = q.one.get(String(a.ask), e);
      if (!r || r.conn !== conn) throw new No('There’s no question of yours by that id.');
      if (a.take_back !== true || r.state !== 'waiting') return { status: 200, ...answer(e, r.id, r.state) };
      close('over', r);
      told(e);
      return { status: 200, ask: r.id, state: 'over', next: 'It’s taken back, and Fran isn’t asked any more.' };
    } catch (err) {
      if (err instanceof No) return { status: 400, message: err.message };
      throw err;
    }
  }

  // ---------- a friend ----------
  const friendNos = new Map(), // `${show} ${who}` → until when they can't ask
    friendAsked = new Map(); // the same → when they asked, in the last hour
  /** A friend points at a card they're shown. at: { show, who, board, card }. heard(state): tells their page how it went. Answers { status, error }. */
  function fromFriend(email, { show, who, board, card }, why, heard = () => {}) {
    const e = low(email),
      key = `${show} ${who}`,
      mine = [...friends.values()].find((f) => `${f.show} ${f.who}` === key),
      asked = (friendAsked.get(key) || []).filter((x) => x > now() - HOUR),
      no = (error) => ({ status: 429, error });
    if ((friendNos.get(key) || 0) > now()) return no('Not now. Try again in a few minutes.');
    if (now() - (asked.at(-1) ?? -Infinity) < L.friendEvery) return no('You just asked. Wait a minute.');
    if (asked.length >= L.friendHour) return no('You asked many times in the last hour. Try again later.');
    if (!mine && friendsOf(e).length >= L.friends) return no('Others are asking too. Try again in a moment.');
    friendAsked.set(key, [...asked, now()]);
    // In place of the one that waits, it keeps its id, so that the desk only changes the words and doesn't ring again.
    const id = mine?.id ?? `l-${crypto.randomBytes(12).toString('hex')}`;
    friends.set(id, {
      ...{ id, email: e, show, who, at: mine?.at ?? now(), answer: heard },
      place: { board, cards: [card] },
      why: quotable(words(why, FRIEND_WHY)),
    });
    told(e);
    return { status: 200 };
  }
  /** What friends asked is over: of that show, or only of one friend. How often one asked is kept as long as the show, for when they come back. */
  function friendGone(show, who = null) {
    for (const f of [...friends.values()]) if (f.show === show && (who === null || f.who === who)) friends.delete(f.id);
    if (who !== null) return;
    for (const m of [friendNos, friendAsked]) for (const k of [...m.keys()]) if (k.startsWith(`${show} `)) m.delete(k);
  }

  // ---------- the desk ----------
  /** A page looks for changes. Answers what waits, oldest first. quiet: a page nobody looks at. */
  function heard(email, quiet = false) {
    const e = low(email);
    if (!quiet) seen.set(e, now());
    const there = thereFor(e);
    return [
      ...open(e, there).map((r) => ({ id: r.id, by: nameOf(e, r.conn), ...r.place, why: r.why, at: r.at })),
      ...friendsOf(e, there).map((f) => ({ id: f.id, by: f.who, friend: true, ...f.place, why: f.why, at: f.at })),
    ].sort((a, b) => a.at - b.at);
  }
  /** Fran pressed Go or Not now: { id, what }. The first press counts, whichever page it's on. */
  function press(email, b) {
    const e = low(email),
      state = { go: 'went', no: 'not now' }[b?.what],
      id = String(b?.id ?? ''),
      f = friends.get(id);
    if (!state) return { status: 400, error: 'That isn’t something to press.' };
    if (f?.email === e) {
      friends.delete(id);
      if (state === 'not now') friendNos.set(`${f.show} ${f.who}`, now() + L.noFrom);
      f.answer(state);
      told(e);
      return { status: 200 };
    }
    const r = open(e).find((x) => x.id === id);
    if (!r) return { status: 409, error: 'That question has passed.' };
    close(state, r);
    trail.tell({
      do: 'answer',
      about: ['look'],
      by: 'person',
      who: e,
      said: state === 'went' ? 'yes' : 'no',
      asked: r.at,
      answered: now(),
      ...(r.conn ? { conn: r.conn } : {}),
    });
    told(e);
    return { status: 200 };
  }
  /** That AI was paused or disconnected. */
  function stopFor(email, conn) {
    for (const r of q.waits.all(low(email))) if (r.conn === conn) close('over', r);
  }
  return { tool, fromFriend, friendGone, heard, press, stopFor };
}
