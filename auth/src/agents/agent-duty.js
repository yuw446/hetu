// A Job card's run in a card's Work chat (job-cards.js): how agent.js begins one, and ends it. It begins at once or not at all, so that its message never waits
// where another AI could take it up.
import { update } from './halt.js';
/** What Claude Code on the computer lacks, in words. */
export const WAY = {
  off: 'Claude Code is switched off for Hetu on your computer.',
  limit: 'Today’s runs on your computer are used up.',
  missing: 'Claude Code isn’t installed on your computer.',
  signin: 'Claude Code isn’t signed in on your computer.',
  old: 'Claude Code on your computer is too old for this.',
  account: 'Claude Code on your computer isn’t signed in with your account for work.',
};
export function makeDuty({
  L,
  clients,
  q,
  lower,
  takes,
  agentFor,
  thereOf,
  halted,
  of,
  busy,
  inLine,
  talks,
  wishes,
  start,
  stop,
}) {
  /** Take off a message of such a run that came to nothing. */
  const takeBack = (e, id) => wishes.act(e, 'DELETE', { id });
  /** a: { card, from, goal, found, only, at, over }, as start() takes them. For a part of work that a board's agent handed out (shares.js) also part, note and looked as in handOver, wish: the message it's from, and share: what the run hears, named: what it may read of other boards. Answers why it didn't begin, or ''. */
  function work(email, a) {
    const e = lower(email),
      to = takes(e) ? agentFor(e, a.card) : null;
    if (halted(e)) return 'halted';
    if (update.coming) return 'line';
    if (!to?.on) return thereOf(to);
    if (of(e).length >= L.atOnce || of(e).some((r) => inLine(e, r, a))) return 'line';
    if (busy(e, { id: '', card: a.card })) return 'turn';
    const got = talks.handOver(e, {
      to: a.card,
      from: a.from,
      words: a.goal,
      found: a.found,
      wish: a.wish,
      looked: a.looked,
      part: a.part,
      note: a.note,
      named: a.named,
    });
    if (got.status !== 200) return 'chat';
    const on = () => of(e).some((r) => r.wish === got.id);
    // clients.run answers at once, so a run that isn't there after start() was refused. Its own end still comes a moment later, and doesn't count:
    // what this answers is all that the Job card hears of it.
    let refused = false;
    const over = (x) => refused || a.over(x);
    try {
      start(e, { id: got.id, card: a.card }, to, { duty: { only: a.only, at: a.at, over, share: a.share || null } });
    } finally {
      refused = !on();
      if (refused) {
        takeBack(e, got.id);
        a.at('');
      }
    }
    return refused ? 'line' : '';
  }
  /** End the run that's on this message. */
  function endRun(email, wish) {
    const r = of(lower(email)).find((x) => x.wish === wish);
    if (r) stop(r, 'stopped');
  }
  /** A run ended: tell the Job card, and leave nothing of it that waits. */
  function over(r, ended, said) {
    if (ended !== 'done') takeBack(r.email, r.wish);
    const how = ended === 'lost' ? 'away' : ended;
    r.duty.over({
      how,
      [how === 'done' ? 'words' : 'why']: said,
      suggested: !!r.suggested,
      looked: r.heard?.() || [],
      wary: r.wary,
      far: r.readFrom,
    });
  }
  /** The owner pressed for the number of answers a day: the computer that answers this chat shows its own window with it. */
  function showDay(e, card) {
    const to = agentFor(e, String(card));
    if (to?.day?.opens && clients.showDay(to.computer)) return {};
    return { status: 409, error: 'That computer can’t be reached just now.' };
  }
  const days = new Map(); // person → how the day stood there when a computer last said what it offers
  /** Whether that changed, for an open chat: the limit is reached or gone, or its number is another, on any computer, since each chat can have its own. */
  function dayMoved(e) {
    const spent = clients.agents(e).filter((x) => x.needs === 'limit'),
      now = spent.length ? JSON.stringify(spent.map((x) => [x.id, x.day ?? null])) : '',
      was = days.get(e) ?? '';
    days.set(e, now);
    return now !== was;
  }
  return { work, endRun, takeBack, over, showDay, dayMoved };
}
