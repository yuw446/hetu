// A press on a Website card (cards/website.js), for the page of a custom card in its chain. On the website every card of the chain lies over the whole page, unseen
// but for the last one, and one that shows something there, such as an arrow or a label, gets the press itself and may keep it from going on (src/site/page.js).
// On the board the cards are apart, so the desk asks each what it would have at that place. It's put into every custom card's page (made-frame.js), so nothing
// here needs another file.
const NEVER = '.card-bar, .card-more, .card-off, .card-said'; // the website leaves these out of every card

/** Where that place of the website is in this page. box: what fills the website, the card's look or its whole page. at, press: across and down the picture, past
 *  0 and 1 for what's beside it. ratio: the picture's, shown whole in the middle. Null beside the box. */
export function placeIn(box, { at, press, ratio }) {
  const w = Math.min(box.width, box.height * ratio),
    h = w / ratio,
    x = box.left + (box.width - w) / 2 + at * w,
    y = box.top + (box.height - h) / 2 + press * h;
  return x >= box.left && x < box.right && y >= box.top && y < box.bottom ? { x, y } : null;
}

/** wire: the port to the desk. It hears { visit: { n, at, press, ratio, last, go } } and answers { visited: { n, … } }: without go, { on, z }: whether something of
 *  this card is there, and how high it lies. With go it's pressed: { on, passes, link }: whether the press goes on to the page, and the address it would open there. */
export function makeVisit(wire) {
  const root = document.documentElement;
  /** What would be there on the website. All but the last card are hidden there, and only what its styles make visible again shows. */
  function there(place, last) {
    const box = (
        document.querySelector('.card-look') ||
        document.querySelector('main') ||
        root
      ).getBoundingClientRect(),
      spot = box.width && box.height && placeIn(box, place);
    if (!spot) return null;
    const still = '*, ::before, ::after { transition: none !important; }', // or what's hidden for this look would fade
      style = document.createElement('style');
    style.textContent = `${still} ${NEVER} { visibility: hidden !important; pointer-events: none !important; } ${last ? '' : ':root { visibility: hidden !important; }'}`;
    root.append(style);
    try {
      const el = document.elementFromPoint(spot.x, spot.y);
      return el && el !== root && el !== document.body && !el.closest(NEVER) ? { el, ...spot } : null;
    } finally {
      style.textContent = still;
      getComputedStyle(root).visibility; // it's as it was before transitions count again
      style.remove();
    }
  }
  /** How high its styles put it on the website, by the z-index of its :host. */
  function height() {
    let z = 0;
    for (const { cssRules } of document.styleSheets)
      for (const r of cssRules) if (r.selectorText === ':host') z = parseInt(r.style.zIndex, 10) || z;
    return z;
  }
  function press({ el, x, y }) {
    if (el.closest(':disabled')) return { on: true, passes: false };
    let passes = false,
      link = '';
    const e = new MouseEvent('click', {
        bubbles: true,
        cancelable: true,
        composed: true,
        view: window,
        detail: 1,
        clientX: x,
        clientY: y,
      }),
      a = el.closest('a[href]');
    // A link would take this card's own page away. The desk says where it leads instead.
    const stay = (x) => {
        if (x === e && a) x.preventDefault();
      },
      out = (x) => {
        if (x === e) passes = true;
      };
    if (a && !a.getAttribute('href').startsWith('#')) link = a.href;
    addEventListener('click', stay, true);
    root.addEventListener('click', out);
    try {
      el.dispatchEvent(e);
    } finally {
      removeEventListener('click', stay, true);
      root.removeEventListener('click', out);
    }
    return { on: true, passes, link };
  }
  wire.addEventListener('message', ({ data }) => {
    const v = data?.visit;
    if (!v) return;
    let found = null,
      says = { on: false };
    try {
      found = there(v, v.last);
      if (found) says = v.go ? press(found) : { on: true, z: height() };
    } finally {
      wire.postMessage({ visited: { n: v.n, ...says } });
    }
  });
}
