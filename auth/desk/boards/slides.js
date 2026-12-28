// Cards that glide to their places. The card stands at its new place at once, and only its picture slides there from where it was seen: the browser
// moves that on the graphics card, without laying out and painting the board again in each frame, and goes on with it while the page is busy.
//
// So the page says where a card will be (offsetLeft), and this says how far from it the card is seen now. Cords follow what's seen (cords/boxes.js).

const going = new Map(); // a card → its slide: { by: { x, y }, run, last: when it's surely over }

/** How far from its place a card is seen now. */
export function slidOff(node) {
  const s = going.get(node),
    t = s && s.run.effect.getComputedTiming().progress; // with its easing; null once it's over
  if (!s || t === null) return { x: 0, y: 0 };
  return { x: s.by.x * (1 - t), y: s.by.y * (1 - t) };
}
/** Whether any card is still on its way. A slide begins with the frame after the one that asked for it, so it can end later than its time says; but in a tab that's out of sight it stands still, and nothing may wait for that. */
export const sliding = () =>
  [...going.values()].some((s) => s.run.playState === 'running' && performance.now() < s.last);
/** Where a card's own style puts it, or null before it has a place. */
const placeOf = ({ style }) => {
  const x = parseFloat(style.left),
    y = parseFloat(style.top);
  return Number.isFinite(x) && Number.isFinite(y) ? { x, y } : null;
};
/** Ends a card's slide: it's seen at its place. */
export function endSlide(node) {
  going.get(node)?.run.cancel();
  going.delete(node);
}
export const endSlides = () => [...going.keys()].forEach(endSlide);
/** How a card goes to its place when one or a few move: as --settle in bar.css, which its size goes by. */
export const SETTLE = { ms: 240, easing: 'cubic-bezier(0.2, 0.9, 0.3, 1.12)' };
/** Put cards in their places with put(), and let those that got another one glide there from where they're seen. Folded away before and after, a card is only put there. */
export function slideTo(nodes, put, { ms, easing }) {
  const away = (n) => n.classList.contains('tucked'),
    was = [...new Set(nodes)].map((n) => [n, placeOf(n), away(n)]);
  put();
  for (const [n, from, hid] of was) {
    const to = placeOf(n);
    if (!from || !to || (from.x === to.x && from.y === to.y)) continue;
    const off = slidOff(n),
      by = { x: from.x + off.x - to.x, y: from.y + off.y - to.y };
    endSlide(n);
    if (hid && away(n)) continue;
    const run = n.animate([{ translate: `${by.x}px ${by.y}px` }, { translate: '0px 0px' }], { duration: ms, easing });
    going.set(n, { by, run, last: performance.now() + ms + 500 });
    run.finished.then(
      () => going.get(n)?.run === run && going.delete(n),
      () => {}, // another took its place
    );
  }
}
