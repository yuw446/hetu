import { roundOf, reaches, onward } from '../../desk/cords/patch.js';
// Stopping a card, a chain, or everything on a board.

export function makeAiStop(ai) {
  const { q, chains, who, layoutOf, failed, keep, end, queued, go, cutOff, jobsLeft } = ai;
  /** Keep where a loop was when it stopped, and say so on its card. */
  function stopped(chain, id, st, said) {
    st.held = false;
    q.saveLoop.run(chain.email, id, JSON.stringify(st));
    failed(
      chain.email,
      id,
      `${said === 'Stopped.' || said === 'Stopped' ? '' : `${said} `}Stopped in round ${st.round} of ${st.of}.`,
    );
  }
  /** Stop a loop by hand, with the cards of its round. */
  function halt(chain, id, layout) {
    const steps = roundOf(layout, id),
      at = [...steps].map((x) => chain.running.get(x)).filter(Boolean);
    stopped(chain, id, chain.loops.get(id), 'Stopped');
    chain.loops.delete(id);
    chain.waiting.delete(id);
    chain.running.delete(id);
    chain.trouble = 'Stopped.';
    chain.halted = new Set([...(chain.halted || []), ...steps]);
    jobsLeft(chain, steps);
    for (const x of steps) {
      chain.waiting.delete(x);
      chain.held.delete(x);
      chain.away.delete(x);
    }
    for (const r of at) r.stop();
  }
  /** End every chain on a board, or only those that are at, or have been or may still come to, one of these cards: what runs, what waits, for its
   *  turn, for a computer or for a yes, and the runs queued behind them. Answers how many cards were at work or waiting. */
  function stopAll(email, board, cards = null) {
    const e = who(email),
      on = cards && new Set(cards),
      layout = layoutOf(e, board),
      along = layout ? onward(layout).filter((x) => x.in !== 'prompt') : [];
    const now = (c) => [c.running, c.waiting, c.held, c.away, c.loops].flatMap((m) => [...m.keys()]),
      hit = new Set();
    const goes = (c) =>
      !on ||
      on.has(c.from) ||
      Object.keys(c.out).some((id) => on.has(id)) ||
      now(c).some((id) => on.has(id) || [...on].some((x) => reaches(along, id, x)));
    const all = chains.filter((c) => c.email === e && c.board === board && goes(c));
    for (const c of all) for (const id of now(c)) hit.add(id);
    // The newest first, so that none of those queued starts as the one before it ends.
    for (const c of all.reverse()) end(c);
    go(e, board);
    return { status: 200, stopped: hit.size };
  }
  /** Stop a card, with whatever is queued to come to it, or every chain on a board. */
  function stop(email, board, card = null) {
    if (!card) return stopAll(email, board);
    const e = who(email),
      layout = layoutOf(e, board);
    for (const c of chains.filter((x) => x.email === e && x.board === board)) {
      if (
        queued(c) &&
        [...c.waiting.keys()].some(
          (id) =>
            id === card ||
            (layout &&
              reaches(
                onward(layout).filter((x) => x.in !== 'prompt'),
                id,
                card,
              )),
        )
      ) {
        end(c);
        continue;
      }
      if (layout && c.loops.has(card)) {
        halt(c, card, layout);
        keep(c);
        continue;
      }
      c.waiting.delete(card);
      jobsLeft(c, [card]);
      c.held.delete(card);
      c.away.delete(card);
      c.running.get(card)?.stop();
      cutOff(c, card);
      keep(c);
    }
    go(e, board);
    return { status: 200 };
  }

  return { stopped, stopAll, stop };
}
