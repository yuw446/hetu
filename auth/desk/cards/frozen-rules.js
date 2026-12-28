// Frozen cards: one they don't use any more but keeps. It stays on the board as a picture of how it was, and nothing in it runs, here or on the
// server. No page in here, only the rules, for desk.js, layers.js and src/.
//
// frozen on a card is when it was frozen, in ms. Its cords stay plugged in, on the board and in what's saved, and carry nothing: what comes after it is
// as if they weren't there. What asks what is plugged in, or what a card may reach, goes on reading the cords there are, so a yes they gave stays
// as strict as it was.

/** What a press gets while a card is frozen (src/agents/ai.js says it). */
export const FROZEN = 'This card is frozen. Unfreeze it on the board first.';
/** A time a card may have been frozen at. */
export const isFrozen = (at) => Number.isFinite(at) && at >= 1 && at < 8.64e15;

/** A layout as it runs on the server: nothing on a frozen card is on, and its cords are left out. Not for saving. The same layout when none is frozen. */
export function awake(layout) {
  const still = new Set(layout.panes.filter((p) => p.frozen).map((p) => p.id));
  if (!still.size) return layout;
  return {
    ...layout,
    panes: layout.panes.map((p) => {
      if (!p.frozen || !p.on) return p;
      const { on, ...rest } = p;
      return rest;
    }),
    cables: layout.cables.filter((c) => !still.has(c.from) && !still.has(c.to)),
  };
}
/** The cards that get something from these now and would get nothing once they're frozen, by id. flows: the board as things flow on it (layers.js). */
export function hangOn(flows, ids) {
  const off = new Set(ids),
    on = new Set(flows.panes.filter((p) => !p.frozen).map((p) => p.id));
  return [...new Set(flows.cables.filter((c) => off.has(c.from) && !off.has(c.to) && on.has(c.to)).map((c) => c.to))];
}
