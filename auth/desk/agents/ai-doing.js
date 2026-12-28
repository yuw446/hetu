// How the steps on the open board are doing, out of what the server said of each last: for the tags over the cards, and for what's wrong on the board.
import { forBar } from './job.js';

/** cards: id → what the server says of it. lackOf(c): what its computer lacks. turns(): { behind, heldBy }, for each card how many runs go before it
 *  and which card holds the first of them. */
export function makeDoing({ cards, pane, placeOf, lackOf, turns }) {
  /** How each step on the board is doing, as due.js takes it. */
  const doing = () => {
    const { behind, heldBy } = turns();
    return new Map(
      [...cards.values()].map((c) => {
        const p = pane(c.card);
        return [
          c.card,
          {
            state: c.state,
            line: c.state === 'running' ? placeOf(c.card) : '',
            off: lackOf(c)?.short || '',
            behind: behind[c.card] || 0,
            held: heldBy[c.card] || '',
            going: !!c.loop?.going,
            kept: !!p?.pinned && !!c.answer,
            ...forBar(c),
          },
        ];
      }),
    );
  };
  /** What why.js takes to tell what's wrong on the board. */
  const states = () =>
    [...cards.values()]
      .filter((c) => pane(c.card))
      .map((c) => ({
        id: c.card,
        state: c.state,
        waitsFor: c.waitsFor,
        waitsApp: c.waitsApp,
        waitsNeeds: c.waitsNeeds,
        problem: c.problem,
        fix: c.fix || '',
        since: c.since || null,
        at: c.problemAt || null,
        image: pane(c.card).app === 'paint',
      }));
  return { doing, states };
}
