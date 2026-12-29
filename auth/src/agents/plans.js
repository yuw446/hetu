// A plan that the Claude Code in a card's Work chat leaves there when the work can't be done from that card: it needs cards that no cord joins to
// it, or several at once. The owner reads it, and one press takes it to the chat of the board, where the work goes on.
//
// - Nothing begins before that press, whatever the owner lets through by itself.
// - What goes along is the owner's own message, word for word (handOver in talks.js), and the plan beside it, as an AI's words that the owner said
//   yes to (part 'plan' in handed.js). The run there hears that the yes is to that plan and to nothing more: each change it then suggests asks as always.
// - It can also be for another board, when Fran named that one or a card on it in the message (elsewhere.js), and then from a board's chat too.
// - A plan never changes. Another one from the same chat takes its place under an id of its own, so a press only ever means the one that was read.
// - What was read for it goes along: the cards, so that closing one takes the plan back, and whether text from outside Hetu was among it, so that
//   Auto allow does nothing in the board's chat either (heard.js). A chat that read a stranger's card leaves no plan.
// - It goes with its message, its card, its computer, after a week, and when everything is stopped.
import crypto from 'node:crypto';
import { CONN } from './agent.js';
import { chatOf } from './board-chat.js';
import { shown, whole } from './board-lines.js';
import { MAX_FOUND } from './handed.js';
import { makeNamed } from './named.js';

const DAY = 86_400_000;
const GONE = { status: 409, error: 'That plan doesn’t wait any more.' };

/** talks, made, trail, clients, halted: as in board-offers.js, and heard: its heard.js. waits: how long one stands. told(email): something changed for an open page. */
export function makePlans({ db, talks, made, trail, clients, halted, heard, waits, told, now }) {
  // state: waits, then gone (the owner took it to the board) or left. One row for a chat. wish: the owner's message it's for. looked: the cards that were read for it.
  db.exec(`CREATE TABLE IF NOT EXISTS desk_plans (email TEXT NOT NULL, card TEXT NOT NULL, id TEXT NOT NULL, board TEXT NOT NULL, wish TEXT NOT NULL, computer TEXT NOT NULL,
      plan TEXT NOT NULL, looked TEXT NOT NULL, state TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (email, card));`);
  // to_board: the board whose chat it goes to. Empty: the card's own.
  if (!db.prepare("SELECT 1 FROM pragma_table_info('desk_plans') WHERE name = 'to_board'").get())
    db.exec("ALTER TABLE desk_plans ADD COLUMN to_board TEXT NOT NULL DEFAULT ''");
  // named: what the run there may read of other boards than its own, which the owner sees under the plan: [{ what, id }] (elsewhere.js).
  if (!db.prepare("SELECT 1 FROM pragma_table_info('desk_plans') WHERE name = 'named'").get())
    db.exec("ALTER TABLE desk_plans ADD COLUMN named TEXT NOT NULL DEFAULT '[]'");
  const { open, say } = makeNamed({ talks, made });
  const q = {
    put: db.prepare(
      "INSERT OR REPLACE INTO desk_plans (email, card, id, board, wish, computer, plan, looked, to_board, named, state, at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'waits', ?)",
    ),
    all: db.prepare("SELECT * FROM desk_plans WHERE email = ? AND state != 'left' ORDER BY at"),
    byId: db.prepare('SELECT * FROM desk_plans WHERE email = ? AND id = ?'),
    turn: db.prepare('UPDATE desk_plans SET state = ?, at = ? WHERE email = ? AND id = ? AND state = ?'),
    drop: db.prepare('DELETE FROM desk_plans WHERE email = ? AND id = ?'),
    old: db.prepare('DELETE FROM desk_plans WHERE at < ?'),
  };
  const lower = (email) => String(email).toLowerCase(),
    looked = (r) => JSON.parse(r.looked),
    toOf = (r) => r.to_board || r.board,
    asked = (e, r) => talks.said(e, r.card).find((m) => m.id === r.wish && m.text !== undefined);
  /** Whether it can still be pressed. Else it's gone for good. */
  function stands(e, r) {
    const at = talks.at(e, r.card);
    if (
      at &&
      !at.closed &&
      at.b.id === r.board &&
      asked(e, r) &&
      now() - r.at <= waits &&
      clients.has(e, r.computer) &&
      !halted.at(e) &&
      talks.at(e, chatOf(toOf(r)))?.closed === false &&
      !talks.closedAny(e, [r.card, ...looked(r)])
    )
      return true;
    q.drop.run(e, r.id);
    return false;
  }
  /** A run r, in the chat of the card at { p, b }, leaves a plan for the board to. read: the cards it has read. named: what of other boards goes along. Says what's wrong, or ''. */
  function leave(r, at, plan, read, to = at.b, named = []) {
    if (at.board && !at.spot && to.id === at.b.id)
      return 'You’re in the chat of the board already. Say the plan in your answer, and end there.';
    if (r.duty) return 'Nobody is there to say yes to a plan just now. Say it in your answer.';
    if (r.strange)
      return 'This chat read a card from someone else, so no plan can go on from here. Say it in your answer.';
    const words = typeof plan === 'string' ? whole(plan.trim()) : '';
    if (!shown(words, 9)) return 'plan is needed: the reason, and what changes in each card.';
    if (words.length > MAX_FOUND)
      return `plan can be ${MAX_FOUND.toLocaleString('en-US')} characters at most, and this is ${words.length.toLocaleString('en-US')}.`;
    if (talks.at(r.email, chatOf(to.id))?.closed !== false)
      return 'That board has no chat of its own. Say the plan in your answer.';
    const id = crypto.randomBytes(12).toString('hex');
    trail.act({ do: 'agent-plan', who: r.email, conn: CONN, card: at.p.id, board: to.id, id });
    const kept = [...new Set(read)].filter((x) => talks.at(r.email, x)).slice(0, 40);
    q.put.run(
      r.email,
      at.p.id,
      id,
      at.b.id,
      r.wish,
      r.computer,
      words,
      JSON.stringify(kept),
      to.id,
      JSON.stringify(named),
      now(),
    );
    told(r.email);
    return '';
  }
  /** For the desk: those that wait, { id, card, plan, to: the board, if it's another, may: what it may read elsewhere }, and for a day those that went on, { id, card, went }. */
  const list = (email) => {
    const e = lower(email);
    return q.all.all(e).flatMap((r) => {
      if (r.state === 'gone')
        return now() - r.at <= DAY && talks.at(e, r.card)?.b.id === r.board && asked(e, r)
          ? [{ id: r.id, card: r.card, went: chatOf(toOf(r)) }]
          : [];
      const may = say(e, JSON.parse(r.named), toOf(r));
      return stands(e, r)
        ? [
            {
              id: r.id,
              card: r.card,
              plan: r.plan,
              ...(toOf(r) === r.board ? {} : { to: toOf(r) }),
              ...(may.length ? { may } : {}),
            },
          ]
        : [];
    });
  };
  /** The owner's press: { do: 'go', id } takes it to the board's chat, { do: 'leave', id } leaves it. The first answer counts. Answers { status, chat }. */
  function answer(email, a) {
    const e = lower(email),
      r = q.byId.get(e, String(a?.id ?? ''));
    if (r?.state !== 'waits' || !stands(e, r)) {
      told(e);
      return GONE;
    }
    const about = { who: e, conn: CONN, card: r.card, board: toOf(r), id: r.id };
    if (a.do === 'leave') {
      q.turn.run('left', now(), e, r.id, 'waits');
      trail.tell({ do: 'agent-plan-left', ...about });
      told(e);
      return { status: 200 };
    }
    try {
      trail.act({ do: 'agent-plan-went', ...about });
    } catch (err) {
      if (err.unwritten) return { status: 503, error: err.message };
      throw err;
    }
    const to = chatOf(toOf(r)),
      from = [...heard.far(e, r.card), ...(r.to_board && r.to_board !== r.board ? [r.board] : [])],
      wary = heard.has(e, r.card) || from.length > 0, // a plan for another board brings words of this one there
      got = talks.handOver(e, {
        to,
        from: r.card,
        words: asked(e, r).text,
        found: r.plan,
        looked: looked(r),
        wish: r.wish,
        part: 'plan',
        named: open(e, JSON.parse(r.named), toOf(r)),
      });
    if (got.status !== 200) return { status: got.status, error: got.error };
    if (wary) heard.mark(e, got.id, from);
    q.turn.run('gone', now(), e, r.id, 'waits');
    told(e);
    return { status: 200, chat: to };
  }
  /** Everything was stopped: none waits any more. */
  function drop(email) {
    const e = lower(email);
    for (const r of q.all.all(e)) if (r.state === 'waits') q.drop.run(e, r.id);
  }
  return { leave, list, answer, drop, tidy: () => q.old.run(now() - 2 * waits) };
}
