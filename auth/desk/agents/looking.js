// A card of the open board as it looks now, for an agent that asked to see it (board_picture with live; the rules are the server's, src/agents/card-looks.js).
// It's drawn with the camera of a card's chat (cards/frozen.js), and nothing is shown or kept.
import { asJpeg } from './shrinking.js';
import { WIDEST } from '../cards/frozen.js';

/** src: a data: address. A custom card's page made it, and a small file can unpack to far more, so its size is looked at before it's drawn. */
async function opened(src) {
  const img = new Image();
  await new Promise((done, fail) => {
    img.onload = done;
    img.onerror = fail;
    img.src = src;
  });
  return Math.max(img.naturalWidth, img.naturalHeight) <= WIDEST ? createImageBitmap(img) : null;
}

/** A question on the card that waits for a yes. A Loop card's own row of buttons is marked like one, and isn't. */
const asks = (n) =>
  n.matches('.asking') ||
  [...n.querySelectorAll('[data-asks]:not(.card-bar)')].some(
    (x) => x.checkVisibility({ visibilityProperty: true }) && x.offsetHeight && x.querySelector('button'),
  );

/**
 * find(id): a card of the open board, { pane, node: what draws it, if anything does, version: its board's }, or nothing. saved(): keeps what was changed here, so the
 * server's rules know of a card that was just made private; false when it couldn't. frozen(): the camera. typing: typing.js.
 * Answers look(id, side): { picture, lost, version } or { why }.
 */
export function makeLooking({ find, saved, frozen, typing }) {
  /** Why this card may not be shown just now, or ''. Asked before it's drawn, and after. */
  const not = (n) =>
    typing.in(n) ? 'typing' : n.querySelector('[data-saves="no"]') ? 'unsaved' : asks(n) ? 'asks' : '';
  return async function look(id, side) {
    if (!find(id)) return { why: 'elsewhere' };
    if (!(await saved())) return { why: 'cannot' };
    const { pane: p, node: n, version } = find(id) || {},
      body = n?.querySelector(':scope > .pane-body');
    if (!p) return { why: 'elsewhere' };
    if (p.collapsed || !body?.offsetWidth || !body.checkVisibility({ visibilityProperty: true }))
      return { why: 'hidden' };
    if (not(n)) return { why: not(n) };
    const lost = [],
      src = await (await frozen()).take(p, n, (x) => lost.push(...x), typing.left);
    if (not(n)) return { why: not(n) };
    if (!(await saved()) || find(id)?.version !== version) return { why: 'changed' };
    if (!src.startsWith('data:image/')) return { why: 'cannot' }; // nothing, or the drawing that Safari gives in place of a picture
    const whole = await opened(src),
      picture = whole && asJpeg(whole, side);
    return picture ? { picture, lost: [...new Set(lost)], version } : { why: 'cannot' };
  };
}
