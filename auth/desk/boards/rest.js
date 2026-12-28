/* What's saved, and when a run may start. A card that fills the window is stretched and the camera is at zero meanwhile, but the board is
 * saved all the same, as it is underneath: a run goes by the saved board, and could otherwise ask an AI that was just switched away from. */

/** Do this with the board as it is under a card that fills the window: that card in its own place and size, and the camera where it was.
 *  large: { id, rect, cam }, or null when nothing fills it. Nothing is drawn, so does() may not wait for anything. */
export function atRest(layout, large, does) {
  if (!large) return does();
  const p = layout.panes.find((x) => x.id === large.id),
    size = p && { x: p.x, y: p.y, w: p.w, h: p.h },
    { camera } = layout;
  if (p) Object.assign(p, large.rect);
  layout.camera = large.cam;
  try {
    return does();
  } finally {
    if (p) Object.assign(p, size);
    layout.camera = camera;
  }
}

/** Save the boards a run goes by, before it starts. mine(): their ids. dirty, refused: the sets of boards with a change not saved yet, and of
 *  those whose last save the server turned down. flush(): save once, answering whether it got through. Answers '' or why the run can't start. */
export async function savedFirst({ mine, dirty, refused, flush }) {
  for (const id of mine()) if (refused.has(id)) dirty.add(id); // tried once more
  const late = () => mine().some((id) => dirty.has(id));
  for (let i = 0; i < 3 && late(); i++) if (!(await flush())) break; // again when it changed while it was sent
  return late() || mine().some((id) => refused.has(id))
    ? 'Not started: your last change to this board isn’t saved, so the old one would have run. Try again in a moment.'
    : '';
}

/** The same for prompts. cards: the views of the cards, each with saving (a save is due), save() → whether it worked, and sent, its last save. */
export async function wordsFirst(cards) {
  const kept = await Promise.all(
    cards.map(async (v) => (v.saving ? v.save() : !v.sent || (await v.sent).ok || v.save())),
  );
  return kept.includes(false)
    ? 'Not started: what you wrote last isn’t saved, so the old words would have been used. Try again in a moment.'
    : '';
}

/** Do this when the page is left or put away. */
export function onLeaving(fn) {
  window.addEventListener('pagehide', () => fn());
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) fn();
  });
}
