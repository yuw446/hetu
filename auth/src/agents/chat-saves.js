// What a custom card had in it before, for the Claude Code in that card's Work chat (card_read with saved). It has no connection to say yes to, so its question stands
// under its answer in the chat, and the yes is for that chat (CHAT in histories.js).
//
// - Only in a run that a message started which Fran typed in this very chat, and only for this card. Not for a Job card, a part that was handed out, a board's chat, or once
//   the work moved: nobody said yes to those.
// - The press sends an ordinary message of Fran's with fixed words, as next-step.js does, so the work goes on in a run of its own.
// - The question stands under the last answer only. A later message, from anyone, ends it.
import { CHAT } from './histories.js';
import { ABOUT, CAN_ASK, listOf } from './saves-told.js';
import { line } from './clean.js';

const HOUR = 3600_000;

/** histories: all-histories.js, or null. saw(r): that run read something from outside. No: the error whose words the AI gets. */
export function makeChatSaves({ db, histories, talks, saw, No, now = Date.now }) {
  // wish: the message whose answer it stands under. up_to: the time it names. state: waits, or no.
  db.exec(
    'CREATE TABLE IF NOT EXISTS desk_histories_chat (email TEXT NOT NULL, card TEXT NOT NULL, wish TEXT NOT NULL, up_to INTEGER NOT NULL, why TEXT NOT NULL, state TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (email, card))',
  );
  const q = {
    put: db.prepare("INSERT OR REPLACE INTO desk_histories_chat VALUES (?, ?, ?, ?, ?, 'waits', ?)"),
    one: db.prepare('SELECT * FROM desk_histories_chat WHERE email = ? AND card = ?'),
    all: db.prepare("SELECT * FROM desk_histories_chat WHERE email = ? AND state = 'waits'"),
    no: db.prepare("UPDATE desk_histories_chat SET state = 'no', at = ? WHERE email = ? AND card = ?"),
    drop: db.prepare('DELETE FROM desk_histories_chat WHERE email = ? AND card = ?'),
  };
  /** Whether Fran's own message in this card's chat started the run, and it's still there. */
  const typed = (r, at) =>
    !at.board && !r.duty && !r.moved && !r.been.length && !r.strange && !talks.handed.of(r.email, r.wish);

  /** card_read with saved. */
  function read(r, at, a) {
    const e = r.email,
      card = r.card;
    if (!histories) throw new No('Older content can’t be read here.');
    if (a.card !== undefined && a.card !== card)
      throw new No('You can only read what your own card had in it before. Fran can ask in the chat of the other one.');
    if (!typed(r, at))
      throw new No(
        'A card’s older content is only read in a run that Fran’s own message in that card’s chat started. Say in your answer what you’d look for, and Fran can ask there.',
      );
    const s = histories.stands(e, CHAT, card);
    if (s.no) throw new No(s.no);
    if (a.ask === true) return ask(r, s, a.why);
    if (!s.may) throw new No(CAN_ASK);
    if (a.version === undefined)
      return { card, ...listOf(s), next: 'card_read with saved: true and version: N gives one.' };
    if (!Number.isInteger(a.version)) throw new No('version is a number from the list.');
    if (r.room <= 0) throw new No('That’s as much of cards as one run may read. Go on with what you have.');
    saw(r); // before it gets a word of it
    const got = histories.read(e, CHAT, card, a.version, a.part ?? 1);
    if (got.no) throw new No(got.no);
    r.room -= got.out.text.length;
    return { ...got.out, about: ABOUT };
  }
  function ask(r, s, why) {
    const had = q.one.get(r.email, r.card);
    if (s.may && !s.newer.length) throw new No('You may read all there is already. Call without ask.');
    if (had?.state === 'no' && had.at > now() - HOUR)
      throw new No('Fran said no to this less than an hour ago. Don’t ask again unless Fran brings it up.');
    const upTo = now();
    if (!histories.question(r.email, CHAT, r.card, upTo))
      throw new No('There’s nothing to ask about for this card just now. Go on without it.');
    q.put.run(r.email, r.card, r.wish, upTo, line(String(why ?? '').replace(/["“”]/g, ' '), 200), now());
    return {
      asked: true,
      next: 'Hetu puts the question under your answer, with a button. Nothing was read. Now write the answer: what you’d look for there, without asking the question yourself.',
    };
  }
  /** For the desk: { card: { id: the answer it stands under, asks, does, why, up_to } }, where that answer is the last thing said. */
  function list(email) {
    const e = String(email).toLowerCase(),
      out = {};
    if (!histories) return out;
    for (const x of q.all.all(e)) {
      const last = talks.said(e, x.card).at(-1);
      if (!last || last.text !== undefined || last.wish !== x.wish) continue;
      const is = histories.question(e, CHAT, x.card, x.up_to, 'Claude Code');
      if (is) out[x.card] = { id: last.id, asks: is.asks, does: is.does, why: x.why, up_to: x.up_to };
    }
    return out;
  }
  /** The owner's press under it. a: { do: 'let-read' or 'no-read', card, id }. */
  function press(email, a) {
    const e = String(email).toLowerCase(),
      card = String(a.card ?? ''),
      x = list(e)[card];
    if (!x || x.id !== a.id) throw new No('That question doesn’t wait any more.', 409);
    if (a.do === 'no-read') return void q.no.run(now(), e, card);
    const r = histories.set(e, card, { conn: CHAT, on: true, up_to: x.up_to }, { waited: true });
    if (r.status !== 200) throw new No(r.error, r.status);
    q.drop.run(e, card);
  }
  return { read, list, press };
}
