// The left side of the window for websites (site.js): the page as it is online, and as it will be. For a board, a small map of the cards that go.
/** The most characters of a card's picture. It goes along with the press, and nginx stops anything over 64 KB (deploy/nginx-hetu.conf). */
export const MOST = 48_000;
const TRIES = [
  [768, 0.85],
  [768, 0.6],
  [576, 0.6],
  [384, 0.6],
  [256, 0.5],
]; // how wide, and how good: the best that fits

/** A card's picture as it is now, small enough to keep beside the page, or '' without one. */
export function pictureOf(canvas) {
  if (!canvas?.width || !canvas.height) return '';
  const c = document.createElement('canvas');
  for (const [wide, q] of TRIES) {
    const k = Math.min(1, wide / Math.max(canvas.width, canvas.height));
    c.width = Math.max(1, Math.round(canvas.width * k));
    c.height = Math.max(1, Math.round(canvas.height * k));
    c.getContext('2d').drawImage(canvas, 0, 0, c.width, c.height);
    const src = c.toDataURL('image/jpeg', q);
    if (src.length <= MOST) return src;
  }
  return '';
}
const figure = (el, name, note, src, none) =>
  el(
    'figure',
    {},
    el('figcaption', {}, el('b', {}, name), note ? el('span', {}, note) : null),
    src ? el('img', { src, alt: name }) : el('p', { class: 'site-blank' }, none),
  );

/** online: { src, note } of the page that's there, or null. next: the picture as it would be. same: nothing would change. */
export function sitePictures({ el }, { online, next, same, alone }) {
  const none = alone
    ? 'The card goes out as it looks on your board.'
    : 'This card shows no picture just now. Run it on the board to see it here.';
  if (!online) return [figure(el, 'What visitors see', '', next, none)];
  const now = figure(
    el,
    'Online now',
    online.note,
    online.src || (same ? next : ''),
    'No picture of it was kept. Your next update keeps one.',
  );
  return same ? [now] : [now, figure(el, 'After the update', '', next, none)];
}

/** The cards that go, where they'll stand. cards: [{ name, at: [x, y, w, h] }]. all: how many the board has. */
export function siteMap({ el }, cards, all) {
  const left = Math.min(...cards.map((c) => c.at[0])),
    top = Math.min(...cards.map((c) => c.at[1])),
    wide = Math.max(...cards.map((c) => c.at[0] + c.at[2])) - left,
    high = Math.max(...cards.map((c) => c.at[1] + c.at[3])) - top,
    of = (n, whole) => `${(100 * n) / whole}%`;
  return el(
    'figure',
    { class: 'site-map' },
    el('figcaption', {}, el('b', {}, 'The board visitors get'), el('span', {}, `${cards.length} of ${all} cards`)),
    cards.length
      ? el(
          'div',
          { class: 'site-ground', 'aria-hidden': 'true' },
          el(
            'div',
            { style: { 'aspect-ratio': `${wide} / ${high}`, width: `min(100%, 15rem * ${wide / high})` } },
            ...cards.map(({ name, at: [x, y, w, h] }) =>
              el(
                'i',
                {
                  style: { left: of(x - left, wide), top: of(y - top, high), width: of(w, wide), height: of(h, high) },
                },
                name,
              ),
            ),
          ),
        )
      : el('p', { class: 'site-blank' }, 'No card is ticked yet.'),
  );
}

/** What a page of the story looked like (site-story.js): its picture, or where the cards of a board stood. seen: { picture, places }. */
export const pageLook = ({ el }, { picture, places }) =>
  el(
    'div',
    { class: 'site-looks' },
    picture
      ? el('img', { src: picture, alt: 'The page as it was' })
      : places?.length
        ? siteMap({ el }, places, places.length)
        : el('p', { class: 'site-blank' }, 'No picture of this page was kept.'),
  );
/** The two buttons under them: the preview, and the pages that were there before, for a website that's online. */
export const siteWays = ({ el }, preview, open) =>
  el(
    'div',
    { class: 'site-ways' },
    preview,
    open ? el('button', { type: 'button', class: 'plain site-play', onclick: open }, 'Version history') : null,
  );
