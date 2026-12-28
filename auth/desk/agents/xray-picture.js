// How a card looks, for X-ray's map. A frozen card has a picture already. Any other is drawn once where it is on the board, by its own page if it's a custom one, as for freezing and quick views
// (cards/frozen.js), so nothing starts for it. A sensitive card, or one in a sensitive stack, has none, and so has one that isn't running, an app and a Browser card.
import { foldersAround, isFolder } from '../boards/folder.js';

const WIDEST = 4096; // dots a side: what a card's own code answers can unpack to far more

/** Whether a card's picture may be shown. sensitive(p): whether that card, or stack, is one. */
export const mayShow = (layout, p, sensitive) =>
  !isFolder(p) && !p.empty && ![p, ...foldersAround(layout, p)].some((x) => sensitive(x));

/** An <img> of the card p, ready to show, or null. desk: { frozen, paneEls, board(), isSensitive(p) }. */
export async function cardPicture(desk, p) {
  if (!p || !mayShow(desk.board().layout, p, desk.isSensitive)) return null;
  const src = await (await desk.frozen.come()).picture(p, desk.paneEls.get(p.id));
  if (!src) return null;
  const img = new Image();
  img.alt = '';
  img.draggable = false;
  img.src = src;
  await img.decode();
  return Math.max(img.naturalWidth, img.naturalHeight) <= WIDEST ? img : null;
}
