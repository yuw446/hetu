// A picture made smaller for an agent that asked to see it (board_picture; the server's part is src/cards/shrinks.js, which can't open one).
// It's drawn anew here, out of sight, as a JPEG, so nothing goes along but the picture. Nothing is shown and nothing is kept.
// A card as it looks now comes the same way (looking.js).
import { api } from '../shared/api.js';

const OURS = /^\/desk\/(files\/[0-9a-f]{16}\/[^/?#]+|api\/ai\/drawn\/[0-9a-f]{32})$/,
  MOST = 60 * 1024 * 1024, // bytes
  ENOUGH = 1_000_000; // characters

/** How large a picture of w by h is once its longer side is at most side. */
export const fitted = (w, h, side) => {
  const by = Math.min(1, side / Math.max(w, h));
  return [w, h].map((n) => Math.max(1, Math.round(n * by)));
};
async function smaller(src, side) {
  if (!OURS.test(src)) return null;
  const r = await fetch(src);
  if (!r.ok || Number(r.headers.get('content-length')) > MOST) return null;
  return asJpeg(await createImageBitmap(await r.blob()), side);
}
/** whole: an ImageBitmap, closed here. Its longer side at most side, as a data: address, or null when it's too much. */
export function asJpeg(whole, side) {
  const [width, height] = fitted(whole.width, whole.height, side),
    canvas = Object.assign(document.createElement('canvas'), { width, height }),
    g = canvas.getContext('2d');
  g.fillStyle = '#fff'; // under what's see-through, which a JPEG has none of
  g.fillRect(0, 0, width, height);
  g.imageSmoothingQuality = 'high';
  g.drawImage(whole, 0, 0, width, height);
  whole.close();
  for (const q of [0.88, 0.7, 0.5]) {
    const url = canvas.toDataURL('image/jpeg', q);
    if (url.length <= ENOUGH) return url;
  }
  return null;
}

let busy = '';
/** job: { id, src, side } from the server, or { id, card, side }, or nothing. draw(card, side): a card of the open board, as { picture, lost } or { why }. */
export async function shrink(job, draw) {
  if (!job || busy === job.id) return;
  busy = job.id;
  const said = job.card
    ? await Promise.resolve(draw?.(job.card, job.side)).catch(() => null)
    : { picture: await smaller(job.src, job.side).catch(() => null) };
  await api('/desk/api/tryouts', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ shrink: job.id, ...(said || { why: 'cannot' }) }),
  }).catch(() => {});
}
