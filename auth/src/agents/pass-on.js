// What Hetu itself lacks, passed on from a Work chat (agent.js): when the owner asks there for something that no code, setting or cord can do, like an outlet
// on one of Hetu's own cards, the agent says so with card_suggest and lacks, and it becomes a ticket on the Feedback card (../cards/feedback.js).
//
// - The owner's own message stands first in the ticket, looked up by Hetu, and the agent's account after it, said to be the agent's. It starts no work.
// - One for each message, only for a run that the owner's own message began, and only once that run has answered. It counts among the tickets agents may send in a day.
// - It goes by itself, and the line under the answer shows it, with Take back while it's new. It waits there for the owner's press instead when text from outside
//   Hetu or a stranger's card was read in that chat (heard.js), which could have asked for it, or when the day's tickets are used up.
// - A card that's closed to AIs is never named in it, and nothing goes along once one that was read for it is closed, or gone.
import { CHAT, KINDS } from '../cards/feedback.js';
import { calledOf } from '../custom/made.js';
import { chatOf } from './board-chat.js';
import { line, withoutKeys } from './xray.js';

export const MAX_TITLE = 100,
  MAX_MISSING = 600;
const MESSAGE = 2500, // of the owner's message, so that the ticket stays within what one may have
  CHIP = /\[\[(card|board):([\w-]{1,64})\]\]/g;

/** Without keys and without what can't be seen, on one line. */
const clean = (v) =>
  withoutKeys(typeof v === 'string' ? v : '')
    .replace(/[\p{Cc}\p{Cf}\u2028\u2029]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();

/** talks, made, No: as in agent.js. feedback: feedback.js. outside(r): whether text from outside Hetu is in that run's chat. */
export function makePassOn({ db, talks, made, feedback, No, outside = () => false, now = Date.now }) {
  // wish: the message it's from. ticket: its id, or '' while it waits for a press, and why: 'outside' or 'full'. looked: the cards that were read for it.
  db.exec(`CREATE TABLE IF NOT EXISTS desk_passed_on (email TEXT NOT NULL, wish TEXT NOT NULL, card TEXT NOT NULL, kind TEXT NOT NULL, title TEXT NOT NULL,
      text TEXT NOT NULL, ticket TEXT NOT NULL DEFAULT '', why TEXT NOT NULL DEFAULT '', looked TEXT NOT NULL DEFAULT '[]', at INTEGER NOT NULL, PRIMARY KEY (email, wish));`);
  const q = {
    get: db.prepare('SELECT * FROM desk_passed_on WHERE email = ? AND wish = ?'),
    all: db.prepare('SELECT * FROM desk_passed_on WHERE email = ? ORDER BY at'),
    put: db.prepare(
      'INSERT OR REPLACE INTO desk_passed_on (email, wish, card, kind, title, text, ticket, why, looked, at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    ),
    sent: db.prepare("UPDATE desk_passed_on SET ticket = ?, why = '' WHERE email = ? AND wish = ?"),
    drop: db.prepare('DELETE FROM desk_passed_on WHERE email = ? AND wish = ?'),
  };
  const lower = (email) => String(email).toLowerCase();
  /** Words for a ticket: cards by their names, and a closed one only as that. */
  const named = (e, text) =>
    text.replace(CHIP, (_, what, its) => {
      const id = what === 'board' ? chatOf(its) : its,
        at = talks.at(e, id);
      if (!at || at.closed || talks.closedAny(e, [id])) return 'a card that’s closed';
      const { p } = at,
        name = p && !at.board && (p.name || p.title || (p.made && made.get(e, p.made)?.name) || calledOf(p.app));
      return `“${line(name || at.b.name, 80)}”`;
    });
  const stateOf = (x) => (x.ticket ? feedback.stateOf(x.ticket) : x.why);
  /** One that waits goes when a card behind it is closed. A ticket that was sent stays what it is. */
  const stands = (e, x) => !!stateOf(x) && (!!x.ticket || !talks.closedAny(e, JSON.parse(x.looked)));

  // ---------- what a run says ----------
  /** card_suggest with lacks. It goes once the run has answered. */
  function take(r, a) {
    const it = a.lacks;
    if (!feedback) throw new No('Nothing can be passed on here. Say in your answer what Hetu lacks.');
    if (!it || typeof it !== 'object' || Array.isArray(it)) throw new No('lacks is { title, missing, kind }.');
    if (Object.keys(a).length > 1) throw new No('Pass it on in a call of its own, with only lacks.');
    if (r.duty)
      throw new No('Fran didn’t write this message just now, so nothing is passed on. Say it in your answer.');
    if (r.lacks || q.get.get(r.email, r.wish))
      throw new No('One thing for each message is passed on, and this one has it. Say the rest in your answer.');
    const title = clean(it.title),
      missing = clean(it.missing),
      kind = it.kind ?? 'idea';
    if (!title || !missing) throw new No('title and missing are both needed.');
    if (title.length > MAX_TITLE) throw new No(`title has ${MAX_TITLE} characters at most.`);
    if (missing.length > MAX_MISSING) throw new No(`missing has ${MAX_MISSING} characters at most.`);
    if (!KINDS.includes(kind)) throw new No(`kind is one of: ${KINDS.join(', ')}.`);
    const { p, board } = talks.at(r.email, r.card),
      about = board
        ? 'a board'
        : p.app === 'made'
          ? 'a custom card'
          : `one of Hetu’s own cards, “${calledOf(p.app).replace(/^./, (c) => c.toUpperCase())}”`;
    r.lacks = { title, missing, kind, about };
    const waits = r.strange || outside(r);
    return {
      passed_on: true,
      next: `Once you’ve answered, ${waits ? 'Fran finds it under the answer and can send it' : 'it goes to Hetu’s feedback, and Fran sees that under the answer'}. Now write your answer: say that Hetu can’t do this yet, and what does nearly the same today, if anything does.`,
    };
  }
  /** The run is over. ended: how, as agent.js has it. */
  function leave(r, ended) {
    const it = r.lacks,
      e = r.email;
    if (!it || ended !== 'done') return;
    const m = talks.said(e, r.card).find((x) => x.text !== undefined && x.id === r.wish),
      looked = [...r.told].filter((id) => id !== r.card);
    if (!m || talks.closedAny(e, [r.card, ...looked])) return;
    const wrote = named(e, withoutKeys(m.text)).trim(),
      title = named(e, it.title),
      text = [
        title,
        `Fran wrote in the Work chat of ${it.about}:\n${wrote.length > MESSAGE ? `${wrote.slice(0, MESSAGE).replace(/[\uD800-\uDBFF]$/, '')}…` : wrote || '(only files)'}`,
        `What’s missing, as Claude Code there put it:\n${named(e, it.missing)}`,
      ].join('\n\n');
    const waits = r.strange || made.foreign(e, talks.at(e, r.card)) || outside(r),
      sent = waits ? null : feedback.send(e, { kind: it.kind, text }, CHAT, { agent: true });
    if (sent && !sent.ticket && !sent.full) return console.error('passing on:', sent.error);
    q.put.run(
      ...[e, r.wish, r.card, it.kind, title, text],
      ...[sent?.ticket?.id ?? '', waits ? 'outside' : sent.full ? 'full' : '', JSON.stringify(looked), now()],
    );
  }

  // ---------- the owner's presses ----------
  /** do: 'send-on' sends one that waits, 'take-back' takes out one that nobody chose yet, or one that waits. id: the message. */
  function press(email, a) {
    const e = lower(email),
      x = q.get.get(e, String(a.id ?? ''));
    if (!x || !stands(e, x)) throw new No('That isn’t there any more.', 404);
    if (a.do === 'take-back') {
      if (x.ticket && stateOf(x) !== 'new')
        throw new No('It was chosen or finished already. It’s on the Feedback card.', 409);
      if (x.ticket) feedback.remove(e, x.ticket);
      q.drop.run(e, x.wish);
      return;
    }
    if (x.ticket) throw new No('It’s sent already.', 409);
    const sent = feedback.send(e, { kind: x.kind, text: x.text }, CHAT);
    if (!sent.ticket) throw new No(sent.error, sent.status);
    q.sent.run(sent.ticket.id, e, x.wish);
  }

  // ---------- for the desk ----------
  /** What stands under the answers: { message: { title, state } }, state being a ticket's, or 'outside' or 'full' for one that waits, which has its whole text too. */
  const list = (email) =>
    Object.fromEntries(
      (feedback ? q.all.all(lower(email)) : [])
        .filter((x) => stands(lower(email), x))
        .map((x) => [x.wish, { title: x.title, state: stateOf(x), ...(x.ticket ? {} : { text: x.text }) }]),
    );
  /** What an open page compares, since a ticket is moved along elsewhere. */
  const mark = (e) =>
    feedback
      ? q.all
          .all(e)
          .map((x) => stateOf(x) || 'gone')
          .join('.')
      : '';
  /** Forget those whose message or ticket is gone. The ticket of a message that was only taken off stays. */
  function settle(e) {
    let n = 0;
    for (const x of feedback ? q.all.all(e) : []) {
      const there = talks.at(e, x.card) && talks.said(e, x.card).some((m) => m.text !== undefined && m.id === x.wish);
      if (there && stands(e, x)) continue;
      q.drop.run(e, x.wish);
      n++;
    }
    return n > 0;
  }
  return { take, leave, press, list, mark, settle };
}
