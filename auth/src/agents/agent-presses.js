// The owner's presses in a chat: stop, again (for one that's left, stopped or failed), fresh (begin the conversation anew), sum (sum it up with the next message) or pick (which computer and model answers), and the answers to what waits there.
import { haltedFor } from './halt.js';
import { WAY } from './agent-duty.js';

const OFFERED = ['apply', 'cancel', 'undo', 'away', 'go', 'leave'];

/** All of it is agent.js's own. Answers act(email, { do, … }): { status }, or a promise of it when code has to be got first. */
export function makePresses(kit) {
  const { q, may, offers, shares, notes, saves, sums, passOn, picks, talks, trail, halted, now, No } = kit,
    { lower, of, cleared, moved, stop, waiting, agentFor, takes, look, showDay } = kit;
  function press(e, a) {
    if (!may(e)) throw new No('Not here.', 403);
    if (['start', 'drop'].includes(a?.do)) return shares.answer(e, a);
    if (a?.do === 'fresh') {
      if (of(e).some((r) => r.card === a.card)) throw new No('It’s at work just now. Stop it first.', 409);
      cleared(e, a.card);
      return {};
    }
    if (a?.do === 'sum') {
      if (of(e).some((r) => r.card === a.card)) throw new No('It’s at work just now. Stop it first.', 409);
      const no = sums.press(e, a.card, a.on !== false);
      if (no) throw new No(no, 409);
      return {};
    }
    if (a?.do === 'no-note') return (notes.drop(e, a.card) && moved(e), {});
    if (['send-on', 'take-back'].includes(a?.do)) return (passOn.press(e, a), moved(e), {});
    if (['let-read', 'no-read'].includes(a?.do)) return (saves.press(e, a), moved(e), {});
    if (a?.do === 'day') return showDay(e, a.card);
    if (a?.do === 'pick') {
      if (!talks.at(e, a.card)) throw new No('That card isn’t there any more.', 404);
      const no = picks.pick(e, a);
      if (no) throw new No(no, 409);
      look(e);
      moved(e);
      return {};
    }
    const r = of(e).find((x) => x.wish === a?.id);
    if (a?.do === 'stop') {
      if (r) {
        stop(r, 'stopped');
        trail.tell({ do: 'agent-stopped', who: e, card: r.card });
      } else if (waiting(e).some((m) => m.id === a.id)) q.put.run(e, a.id, 'stopped', '', 0, now());
      else throw new No('It’s over already.', 409);
      moved(e);
      return {};
    }
    if (a?.do !== 'again') throw new No('There’s no such press.', 404);
    if (r) throw new No('It’s at work on that already.', 409);
    const m = waiting(e).find((x) => x.id === a.id);
    if (!m) throw new No('That message doesn’t wait any more.', 404);
    if (halted(e)) throw new No(haltedFor(e), 409);
    const to = agentFor(e, m.card);
    if (!to || !takes(e)) throw new No(WAY.off, 409);
    if (WAY[to.needs]) throw new No(WAY[to.needs], 409);
    q.put.run(e, a.id, 'asked', '', 0, now());
    look(e);
    moved(e);
    return {};
  }
  return function act(email, a) {
    const e = lower(email);
    if (offers && may(e) && OFFERED.includes(a?.do)) return offers.answer(e, a);
    try {
      return { status: 200, ...press(e, a) };
    } catch (err) {
      if (err instanceof No) return { status: err.status, error: err.message };
      throw err;
    }
  };
}
