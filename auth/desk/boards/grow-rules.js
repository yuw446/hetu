// How many cards a board holds. It starts at USUAL, and grows by as many at a time when the person says so (growing.js): agents only ask
// (src/agents/access.js). `most` on the layout says how many it is by now; a board without it has the usual. No page in here, only the rules.
export const USUAL = 40,
  TOP = 160; // as many as one page runs (MOST in nest.js)
const CORDS = 3, // for each card there's room for
  BYTES = 48 * 1024; // of text, for each USUAL

/** The room a board needs for n cards: 40, 80, 120 or 160. */
export const roomFor = (n) => Math.min(TOP, Math.max(1, Math.ceil(n / USUAL)) * USUAL);
/** How many cards this layout may hold. Never fewer than it has, so no card is lost by being counted. */
export const mostOf = (layout) =>
  roomFor(Math.max(Number.isFinite(layout?.most) ? layout.most : 0, layout?.panes?.length || 0));
export const cordsOf = (layout) => CORDS * mostOf(layout);
export const bytesOf = (layout) => BYTES * (mostOf(layout) / USUAL);

/**
 * A page from before boards could grow (layout v68) saw only the first USUAL cards of a board. What it sends back is put together again with
 * the cards it never had, the cords at them, and the stacks they're in.
 */
export function keepGrown(sent, stored) {
  const unseen = (stored.panes || []).slice(USUAL);
  if (!unseen.length || !Array.isArray(sent.panes)) return sent;
  const hid = new Map(unseen.map((p) => [p.id, p])),
    had = new Map(stored.panes.map((p) => [p.id, p])),
    there = new Set(sent.panes.map((p) => p?.id));
  // It drops a stack that seems empty, and takes a card out of a stack it doesn't know.
  const back = new Set(unseen.filter((p) => !there.has(p.id)));
  for (const p of back) {
    const stack = had.get(p.folder);
    if (stack && !there.has(stack.id)) back.add(stack);
  }
  const at = (end) => String(end).split('.')[0];
  return {
    ...sent,
    most: stored.most,
    panes: [
      ...sent.panes.map((p) => {
        const { folder } = had.get(p?.id) || {};
        return folder && !p.folder && hid.has(folder) ? { ...p, folder } : p;
      }),
      ...back,
    ],
    cables: [
      ...(Array.isArray(sent.cables) ? sent.cables : []),
      ...(stored.cables || []).filter((c) => hid.has(at(c.from)) || hid.has(at(c.to))),
    ],
  };
}
