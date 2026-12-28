// What a Work chat hears of the cords that its change to a card would make stop fitting (mayStop in ../custom/saved-check.js).

/** r: the run. at: its card, as { p, b }. got: what artifact_update answered, asked with fits_on: the chat's board. Answers what goes along to the agent.
 *  It holds names from the cards at the other end. So when one of those came from someone else, the chat counts as having read a stranger's words, and what it changes waits for a press (heard.js). */
export function fitTold(r, at, { stops_fitting: all, about_fit }, made) {
  if (!about_fit) return {};
  const ends = new Set(all.flatMap(({ cord }) => [cord.from, cord.to])),
    panes = at.b.layout.panes.filter((p) => ends.has(p.id));
  // A card that isn't on the board any more, or came meanwhile, can't be judged.
  if (panes.length < ends.size || panes.some((p) => made.foreign(r.email, { p, b: at.b }))) r.strange = true;
  return { ...(all.length ? { stops_fitting: all } : {}), about_fit };
}
