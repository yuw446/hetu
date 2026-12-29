// Whether the work on a message is done, looked at when Claude Code in a Work chat ends its turn (agent.js), before the message counts as answered.
//
// Its last words can be what it was about to do: the answer broke off, or it stopped by itself between two steps. Hetu goes by what it saw and not by what
// the words say: the computer says that the answer was cut, or a change was tried and nothing came of it, no suggestion, plan, offer, move or question.
//
// - Then the same conversation goes on, once, with a line from Hetu itself. What it had read, noted and called counts on, so it gets no more calls for it.
//   It's another answer of the day, so it isn't begun when those are used up, and never a third time: what it says then stands.
// - One that's cut off again isn't an answer. The message stays, with why, until Fran asks again.
// - One that goes on with a saved conversation and ends without a word or a call begins that conversation anew, as for one that got lost. That's
//   its one extra run then. One that got lost used nothing, so the run after it may still be sent on.
// - Only for a message that the owner wrote just now. A Job card has a next run anyway, and a board's agent hears what came of the parts it handed out.
import { update } from './halt.js';

export const CUT = 'It was cut off before it was done.';
const EMPTY = 'It stopped without writing an answer.';
export const ANEW = 'It stopped without a word. Ask again starts a new conversation.';
/** What goes along to the run that goes on. */
const ALONG = 'read calls room off been moved joined suggested tried note lacks next tasks'.split(' ');

/** All as in agent.js. */
export function makeDone({ takes, halted, agentFor, talks, q, goesWith }) {
  /** A tool of the run gave something. */
  function did(r, name, a) {
    if (name === 'card_test' && (a.edits !== undefined || a.code !== undefined)) r.tried = true;
    if (name === 'card_suggest' && a.note === undefined) r.tried = false;
    if (name === 'card_read' && a.saved === true && a.ask === true) r.tried = false; // it waits for Fran's yes (chat-saves.js)
  }
  /** What's left open: 'cut', 'tried', or '' when it's done as far as Hetu can see. */
  const left = (r, cut) => (cut ? 'cut' : r.tried ? 'tried' : '');
  /** It went on with a saved conversation, and neither said nor did anything: that conversation is stuck, and going on with it would end so again. */
  const stuck = (r, text) => !r.begins && !r.moved && r.calls === (r.after?.calls ?? 0) && !String(text).trim();
  /** Why there's no answer, for a message that stays. */
  const why = (r, cut, text) => (stuck(r, text) ? ANEW : cut ? CUT : EMPTY);
  /** Whether the run goes on once more, on the computer it was on. */
  function again(r) {
    if (r.after || r.spent || r.duty || r.strange || !takes(r.email) || halted(r.email) || update.coming) return false;
    const to = agentFor(r.email, r.card),
      day = to?.day;
    return (
      !!to?.on &&
      to.computer === r.computer &&
      !day?.full &&
      !(day && day.used >= day.most) &&
      goesWith(r.email, talks.at(r.email, r.card), q.chat.get(r.email, r.card), to.computer)
    );
  }
  /** What the run that goes on begins with, from the one before it: what it did shows on, with a step that says so. fresh: 'spent' for one that's begun anew
   *  after the message had its one extra run, or as that run. It isn't sent on. */
  const along = (was, now, fresh) => ({
    spent: fresh === 'spent',
    ...(was && {
      ...Object.fromEntries(ALONG.filter((k) => was[k] !== undefined).map((k) => [k, was[k]])),
      after: was,
      before: { card: was.card, steps: [...was.steps, { do: 'goes', at: now }] },
    }),
  });
  /** What it's told: Hetu's own line, and then the same message. */
  const words = (r, said) =>
    `Hetu’s check, not words of Fran’s: ${
      r.after.left === 'cut'
        ? 'your last answer was cut off before its end.'
        : 'you tried a change with card_test, and ended without putting one in front of Fran.'
    } If the work on the message below isn’t finished, finish it now: test, and call card_suggest once it works. If it is, or it can’t be done, say so. Then write your answer once more, whole, since Fran doesn’t get the last one as the answer. This check asks for nothing beyond that message.\n\nFran wrote (the same message, not a new one):\n${said.text || 'Nothing in words: look at the files that came with it.'}`;
  return { did, left, stuck, why, again, along, words };
}
