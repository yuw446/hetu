// When what a card's AI won't get of what's plugged in may have changed (src/agents/ai-takes.js), so that the cards ask the server again.

const INTO = ['style', 'image', 'tools'];
/** What it goes by on a board: who answers or makes on each card, and the cords that bring pictures, a style or tools. */
const goesBy = (layout) =>
  JSON.stringify([
    (layout?.panes || []).filter((p) => ['ai', 'paint'].includes(p.app)).map((p) => [p.id, p.who, p.model]),
    (layout?.cables || []).filter((c) => INTO.includes(c.in)).map((c) => [c.from, c.to, c.in]),
  ]);
/** Whether that's another now than when the board was last saved. */
export const takesAnew = (was, now) => goesBy(was) !== goesBy(now);
