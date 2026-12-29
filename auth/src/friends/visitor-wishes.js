// Requests that friends leave on a card while its owner shows it to them (shows.js), called wishes in the code and the saved data. One waits here, apart from the owner's own (agents/wishes.js),
// until the owner accepts or declines it on the desk (desk/friends/visitor-wishes.js).
//
// - No agent hears of one that waits: no tool reads this table, and none is told that something is in it. Only the owner's press brings it to an agent.
// - Then it's a message in the card's chat. The owner's own words, if they add any, are what fran_wrote has. What the friend wrote goes beside them as a visitor's (handed.js),
//   unchanged. Only Claude Code on the owner's own computer gets them (place in agents/talks.js, wish_take in agents/wishes.js), since only its chat can be held to this:
//   they count as text from outside, so what it then changes waits for a press (agents/heard.js), from the first run until the chat is emptied.
// - Nobody can flood it: so many a minute, an hour and a show for one friend, also when they come back, and so many waiting for each and in all.
// - The friend hears that it was accepted, and that it's done when the owner says so. That it was declined, they hear only when the owner had commented on it (request-talk.js).
// - One that's declined is deleted at once, one that nobody answers after WAITS, and those of a friend who's taken off or cut off right then. One that was accepted goes with the
//   chat's message, and what's here of it (who left it) when the show ends.
import crypto from 'node:crypto';
import { NO_TRAIL } from '../system/trail.js';
import { quotable, words } from '../boards/pointed.js';
import { VISITOR } from '../agents/handed.js';
import { makeRequestTalk } from './request-talk.js';

const MINUTE = 60_000,
  HOUR = 60 * MINUTE;
export const LIMITS = { every: MINUTE, anHour: 5, aShow: 10, each: 5, all: 30, waits: 30 * 24 * HOUR };
export const MAX_WISH = 300,
  MAX_OWN = 500;
/** What stands as the owner's own message when they add no words. */
export const TAKEN = 'Work on this visitor’s request.';
const bad = (status, error) => ({ status, error }),
  low = (s) => String(s ?? '').toLowerCase();

/** talks: talks.js. told(email): something changed for their open pages. agent(): agent.js, for the Claude Code in the chats, or null. */
export function makeVisitorWishes({
  db,
  desk,
  talks,
  agent = () => null,
  trail = NO_TRAIL,
  told = () => {},
  now = Date.now,
  limits = {},
}) {
  const L = { ...LIMITS, ...limits };
  // wish: the message in the card's chat, once it's accepted. The words are there from then on, and not here. told: whether the friend heard that it's done.
  db.exec(`CREATE TABLE IF NOT EXISTS desk_visitor_wishes (id TEXT PRIMARY KEY, email TEXT NOT NULL, show TEXT NOT NULL, who TEXT NOT NULL, board TEXT NOT NULL, card TEXT NOT NULL,
    words TEXT NOT NULL, wish TEXT NOT NULL DEFAULT '', told INTEGER NOT NULL DEFAULT 0, at INTEGER NOT NULL)`);
  const talk = makeRequestTalk({ db, now });
  const q = {
    add: db.prepare(
      'INSERT INTO desk_visitor_wishes (id, email, show, who, board, card, words, at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
    ),
    waits: db.prepare("SELECT * FROM desk_visitor_wishes WHERE email = ? AND wish = '' ORDER BY at, rowid"),
    taken: db.prepare("SELECT * FROM desk_visitor_wishes WHERE email = ? AND wish <> '' AND told = 0"),
    one: db.prepare("SELECT * FROM desk_visitor_wishes WHERE email = ? AND id = ? AND wish = ''"),
    by: db.prepare("SELECT * FROM desk_visitor_wishes WHERE email = ? AND wish = ? AND wish <> '' AND told = 0"),
    take: db.prepare("UPDATE desk_visitor_wishes SET wish = ?, words = '' WHERE id = ?"),
    told: db.prepare('UPDATE desk_visitor_wishes SET told = 1 WHERE id = ?'),
    drop: db.prepare('DELETE FROM desk_visitor_wishes WHERE id = ?'),
    old: db.prepare("DELETE FROM desk_visitor_wishes WHERE wish = '' AND at <= ?"),
    theirs: db.prepare("SELECT count(*) AS n FROM desk_visitor_wishes WHERE email = ? AND who = ? AND wish = ''"),
    ended: db.prepare("DELETE FROM desk_visitor_wishes WHERE show = ? AND wish <> ''"),
    off: db.prepare('DELETE FROM desk_visitor_wishes WHERE show = ? AND who = ?'),
    cut: db.prepare('DELETE FROM desk_visitor_wishes WHERE who = ?'),
    over: db.prepare("DELETE FROM desk_visitor_wishes WHERE wish <> '' AND wish NOT IN (SELECT id FROM desk_wishes)"),
  };
  db.exec("DELETE FROM desk_visitor_wishes WHERE wish <> ''");
  talk.settle(); // nobody watches any more after a restart
  const asked = new Map(), // `${show} ${who}` → when they left one, as long as it's shown
    pages = new Map(); // show → tell(who, what, talks): a word for that friend's open pages, or what's said about their requests. Answers how many got it

  /** A friend leaves one. at: { show, who, board, card }. tell: see pages. */
  function leave(email, { show, who, board, card }, said, tell) {
    const e = low(email),
      key = `${show} ${who}`,
      had = asked.get(key) || [],
      text = quotable(words(said, MAX_WISH));
    if (!text) return bad(400, 'Write your request.');
    if (had.length >= L.aShow) return bad(429, 'That’s as many requests as you can leave this time.');
    if (had.some((t) => t > now() - L.every)) return bad(429, 'You just left one. Wait a minute.');
    if (had.filter((t) => t > now() - HOUR).length >= L.anHour)
      return bad(429, 'You left many in the last hour. Try again later.');
    if (q.theirs.get(e, who).n >= L.each) return bad(429, 'Several of yours wait there already. Try again later.');
    if (q.waits.all(e).length >= L.all) return bad(429, 'Many requests wait there already. Try again later.');
    q.add.run(`v-${crypto.randomBytes(12).toString('hex')}`, e, show, who, board, card, text, now());
    asked.set(key, [...had, now()]);
    pages.set(show, tell);
    told(e);
    return { status: 200 };
  }
  /** What's said about the requests that a friend left on what's shown: [{ id, card, words, notes }]. Those without a comment aren't in it. */
  const talksOf = (email, show, who) =>
    q.waits
      .all(low(email))
      .filter((r) => r.show === show && r.who === who)
      .map(({ id, card, words }) => ({ id, card, words, notes: talk.of(id).map(({ id: _, ...n }) => n) }))
      .filter((r) => r.notes.length);
  const tellTalk = (r) => pages.get(r.show)?.(r.who, 'talks', talksOf(r.email, r.show, r.who));
  /** A friend answers a comment on a request of theirs. */
  function reply(email, { show, who }, id, said) {
    const r = q.one.get(low(email), String(id));
    if (!r || r.show !== show || r.who !== who) return bad(404, 'That request isn’t open any more.');
    const got = talk.add(r, false, said);
    if (got.status !== 200) return got;
    tellTalk(r);
    told(low(email));
    return got;
  }
  /** What's shown is over: what waits stays, as the owner may look at it later. Or one friend was taken off, and what they left goes. */
  function gone(show, who = null, email = '') {
    if (who !== null) {
      if (q.off.run(show, who).changes) told(low(email));
      talk.settle();
      return;
    }
    q.ended.run(show);
    pages.delete(show);
    for (const k of [...asked.keys()]) if (k.startsWith(`${show} `)) asked.delete(k);
  }

  /** Somebody was cut off from all of Hetu. */
  function forget(who) {
    q.cut.run(low(who));
    talk.settle();
  }

  // ---------- the desk ----------
  /** Those that wait on a card that's there, oldest first, with what was said about each. hears: whether its friend can get a comment. */
  function list(email) {
    const rows = q.waits.all(low(email));
    if (!rows.length) return [];
    const on = new Map(desk.look(low(email)).map((b) => [b.id, new Set(b.layout.panes.map((p) => p.id))]));
    return rows
      .filter((r) => on.get(r.board)?.has(r.card))
      .map(({ id, board, card, who, words, at, show }) => ({
        ...{ id, board, card, who, words, at },
        ...{ notes: talk.of(id), hears: pages.has(show) },
      }));
  }
  /** The messages whose visitor can still hear that it's done: their ids. */
  const canHear = (email) =>
    q.taken
      .all(low(email))
      .filter((r) => pages.has(r.show))
      .map((r) => r.wish);
  function take(e, r, own, seen) {
    const added = typeof own === 'string' ? own.trim() : '',
      said = talk.of(r.id),
      code = agent(),
      there = code?.standing(e)?.there;
    if (!there || there === 'off')
      return bad(409, 'Only Claude Code on your own computer gets these. Turn it on for your chats first.');
    if ((said.at(-1)?.id || '') !== String(seen ?? '')) return bad(409, 'There’s a new comment. Read it first.');
    if (added.length > MAX_OWN) return bad(400, `At most ${MAX_OWN} characters of your own.`);
    try {
      trail.act({ do: 'visitor-wish', said: 'yes', who: e, board: r.board, card: r.card, id: r.id });
    } catch (err) {
      if (err.unwritten) return bad(503, err.message);
      throw err;
    }
    const got = talks.handOver(e, {
      to: r.card,
      from: VISITOR,
      words: added || TAKEN,
      found: r.words,
      talk: said.map(({ mine, words }) => ({ mine, words })),
      part: VISITOR,
      who: r.who,
    });
    if (got.status === 403) return bad(403, 'This card is closed to AIs now, so the request can’t go to one.');
    if (got.status !== 200) return bad(got.status, got.error);
    // Before a run can begin: the message counts as text from outside, and so does the chat.
    const { heard } = code.offers;
    heard.mark(e, got.id, []);
    heard.mark(e, r.card, heard.far(e, r.card));
    q.take.run(got.id, r.id);
    talk.settle();
    if (said.length) tellTalk(r);
    pages.get(r.show)?.(r.who, 'taken');
    return { status: 200, card: r.card };
  }
  /** The owner comments on one that waits, which its friend sees. */
  function say(e, r, said) {
    if (!pages.has(r.show)) return bad(409, 'What you showed is over, so they can’t see a comment any more.');
    const got = talk.add(r, true, said);
    if (got.status !== 200) return got;
    trail.tell({ do: 'visitor-wish', said: 'comment', who: e, board: r.board, card: r.card, id: r.id });
    tellTalk(r);
    told(e);
    return { ...got, notes: talk.of(r.id) };
  }
  /** The owner's press: { id, do: 'take', words: what they add for the agent, seen: the last comment on their screen, or '' }, { id, do: 'say', words: a comment } or { id, do: 'leave' }, and for a message whose work is done { wish, do: 'grant' }. The first one counts. */
  function press(email, b) {
    const e = low(email);
    if (b?.do === 'grant') {
      const r = q.by.get(e, String(b.wish ?? ''));
      if (!r || !pages.get(r.show)?.(r.who, 'granted')) return bad(409, 'They aren’t watching any more.');
      q.told.run(r.id);
      told(e);
      return { status: 200 };
    }
    if (!['take', 'leave', 'say'].includes(b?.do)) return bad(400, 'That isn’t something to press.');
    const r = q.one.get(e, String(b.id ?? ''));
    if (!r) return bad(409, 'That request was answered already, or it’s no longer available.');
    if (b.do === 'say') return say(e, r, b.words);
    if (b.do === 'take') {
      const got = take(e, r, b.words, b.seen);
      if (got.status === 200) told(e);
      return got;
    }
    const talked = talk.of(r.id).length > 0;
    q.drop.run(r.id);
    talk.settle();
    if (talked) {
      tellTalk(r);
      pages.get(r.show)?.(r.who, 'declined');
    }
    trail.tell({ do: 'visitor-wish', said: 'no', who: e, board: r.board, card: r.card, id: r.id });
    told(e);
    return { status: 200 };
  }
  function tidy() {
    q.old.run(now() - L.waits);
    q.over.run();
    talk.settle();
    talks.handed.unnamed();
  }
  return { leave, reply, talksOf, gone, forget, list, canHear, press, tidy };
}
