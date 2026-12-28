// A Job card in a chain (job-cards.js): the chain waits there, for days if need be, until Claude Code on the owner's computer is done. It's held as
// at an Ask me first card, so it takes no place among the cards that run, and a restart keeps it. Nobody can answer it with a yes.
import { makeJobCards } from './job-cards.js';

export function makeAiJob({
  db,
  desk,
  trail,
  halted,
  allowed,
  isOwner,
  now,
  q,
  chains,
  who,
  failed,
  keep,
  goOn,
  done,
}) {
  let cards = null; // what each one is for, which is made after this
  /** more: { made, talks, agent, told }, as in server.js. */
  function withJobs(more) {
    const may = (email) => allowed(email) && isOwner(email);
    cards = makeJobCards({ db, desk, trail, now, halted, may, ai: () => ({ jobOver }), ...more });
  }
  /** The owner's presses on a card. */
  const job = (...a) => cards?.act(...a) || { status: 404, error: 'Job cards aren’t set up here.' };
  async function toWork(chain, pane, why) {
    const { email } = chain,
      { id } = pane;
    await null; // go() is still at work on this board
    if (chain.ended || !chain.running.has(id)) return;
    const taken = chains.some((c) => c !== chain && c.email === email && c.held.get(id)?.job),
      no = !cards
        ? 'Job cards aren’t set up here.'
        : taken
          ? 'It’s still at the run before this one.'
          : cards.asked(email, id);
    if (no) {
      failed(email, id, no);
      return done(chain, id, { answer: '', problem: no, told: true });
    }
    chain.running.delete(id);
    chain.held.set(id, { at: now(), why, parts: [], text: '', job: true });
    failed(email, id, '');
    keep(chain);
    goOn(email, chain.board);
  }
  /** What came of it: the answer goes on to the next cards, or what went wrong does. */
  function jobOver(email, card, { answer = '', problem = '' }) {
    const e = who(email),
      chain = chains.find((c) => c.email === e && c.held.get(card)?.job);
    if (!chain) return;
    const h = chain.held.get(card);
    chain.held.delete(card);
    const row = q.start.run(e, card, h.at, h.why, '', '[]').lastInsertRowid;
    q.runBy.run('Claude Code', row);
    if (problem) failed(e, card, problem);
    else q.arrived.run(answer, now(), now(), e, card);
    done(chain, card, { row, answer, problem });
  }
  /** A chain ends, or a card in it is stopped: what its Job cards were at isn't wanted any more. */
  const jobsLeft = (chain, ids = [...chain.held.keys()]) => {
    for (const id of ids) if (chain.held.get(id)?.job) cards?.left(chain.email, id);
  };
  return { toWork, jobsLeft, jobCards: () => cards, withJobs, job };
}
