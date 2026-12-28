// The quick menu: a ring of cards round the spot you double-click on the board. With a mouse, moving toward
// one lights it up, and it's made once the pointer reaches the circle's edge there; turning back makes nothing. With a finger, tap
// twice, slide to the edge and lift. A click or a tap on a card makes it too. A press beside the cards or Escape closes it. The
// sums come first and need no page, so tests can run them.

/** From the middle: how far the cards are, the disc's edge, where a pointer has reached it, how far out is past it all, and how far is still the middle. */
export const FAR = 78,
  DISC = 114,
  EDGE = 110,
  PAST = 190,
  STILL = 20;
/** The most cards it holds, beside More. */
export const MOST = 7;
/** Whether a double-click, or a finger's two taps, on the empty board opens it. Off until this person turns it on in Settings; A opens it either way. */
export const quickOn = (settings) => settings.quickMenu === true;
const WAIT = 150; // ms before reaching the edge counts: a hand still moving from the double-click makes nothing unseen
const ROOM = 6; // between the ring and the edge of the window, so a pointer can get to the ring's edge

/** Where n things sit round the middle: the first at the top, then clockwise. */
export const slots = (n) =>
  Array.from({ length: n }, (_, i) => {
    const a = (i * 2 * Math.PI) / n;
    return { x: FAR * Math.sin(a), y: -FAR * Math.cos(a) };
  });
/** The cards in order, with More put in at the bottom. */
export const withMore = (cards, more) => cards.toSpliced(Math.floor((cards.length + 1) / 2), 0, more);
/** Where a pointer going from a, inside the edge, to b, outside it, crosses the edge; null when it doesn't. A quick hand may be far past it by the next event. */
export function crossed(a, b) {
  if (Math.hypot(a.x, a.y) >= EDGE || Math.hypot(b.x, b.y) < EDGE) return null;
  const dx = b.x - a.x,
    dy = b.y - a.y,
    long = dx * dx + dy * dy,
    along = a.x * dx + a.y * dy;
  const t = (Math.sqrt(along * along + long * (EDGE * EDGE - a.x * a.x - a.y * a.y)) - along) / long;
  return { x: a.x + t * dx, y: a.y + t * dy };
}
/** How far on the way to the edge a pointer is, from 0 in the middle to 1. */
export const reach = (at) => Math.max(0, Math.min(1, (Math.hypot(at.x, at.y) - STILL) / (EDGE - STILL)));
/** The one a pointer is heading for, or -1 while it's still near the middle. */
export function aimed(at, places) {
  if (Math.hypot(at.x, at.y) < STILL) return -1;
  const off = places.map((p) => Math.hypot(p.x - at.x, p.y - at.y));
  return off.indexOf(Math.min(...off));
}
/** The one a finger lifts on, or -1: it too has to get to the edge, give or take what it slips back while lifting. */
export const landed = (at, places) => {
  const r = Math.hypot(at.x, at.y);
  return r < EDGE - 12 || r > PAST ? -1 : aimed(at, places);
};
/** The middle of the ring: the spot itself, or as near to it as leaves the whole ring in view. */
export function middle(spot, box) {
  const keep = (v, from, to) =>
    to - from < 2 * (DISC + ROOM) ? (from + to) / 2 : Math.max(from + DISC + ROOM, Math.min(to - DISC - ROOM, v));
  return { x: keep(spot.x, box.left, box.right), y: keep(spot.y, box.top, box.bottom) };
}

let shut = null;
export const isRingOpen = () => !!shut;
export const closeRing = () => shut?.();

/**
 * Opens it. items: [{ name, icon, accent, choose() }]. spot: where, on the page; box: the part of the page it may cover.
 * finger: the id of the pointer that's still down from the second tap. byKey: opened from the keyboard, so the first is focused.
 */
export function openRing({ el, icon, items, spot, box, finger = null, byKey = false }) {
  closeRing();
  const c = middle(spot, box),
    places = slots(items.length),
    before = document.activeElement,
    opened = performance.now();
  const from = (e) => ({ x: e.clientX - c.x, y: e.clientY - c.y });
  const buttons = items.map((it, i) =>
    el(
      'button',
      {
        type: 'button',
        class: 'ring-item',
        role: 'menuitem',
        tabindex: '-1',
        style: { '--accent': it.accent, '--x': `${places[i].x}px`, '--y': `${places[i].y}px` },
        onclick: () => choose(i),
      },
      el('span', { class: 'ring-icon' }, icon(it.icon)),
      el('span', { class: 'ring-name' }, it.name),
    ),
  );
  const root = el(
    'div',
    { class: 'ring', role: 'menu', 'aria-label': 'Make a card here', tabindex: '-1', hidden: true },
    el(
      'div',
      { class: 'ring-disc', style: { left: `${c.x}px`, top: `${c.y}px`, '--slice': `${360 / items.length}deg` } },
      buttons,
    ),
  );
  const disc = root.firstChild;
  /** Light up one, and show how near the pointer is to making it (desk.css). */
  function aim(i, near = 0) {
    buttons.forEach((b, j) => b.classList.toggle('aimed', i === j));
    disc.style.setProperty('--near', i < 0 ? 0 : near.toFixed(3));
    if (i >= 0) {
      disc.style.setProperty('--turn', `${(i * 360) / items.length}deg`);
      disc.style.setProperty('--lit', items[i].accent);
    }
  }
  let last = { x: spot.x - c.x, y: spot.y - c.y };

  /** How far the pointer is from where the ring was opened: near the window's edge that's not the middle. */
  const gone = (at) => Math.hypot(at.x + c.x - spot.x, at.y + c.y - spot.y);
  // Opened close to its edge, the ring waits until the pointer has moved in it: a small slip outward makes nothing.
  let ready = Math.hypot(last.x, last.y) < FAR - STILL;

  function choose(i) {
    aim(i, 1);
    disc.classList.add('made');
    close(false);
    items[i].choose();
  }
  function close(refocus = true) {
    if (shut !== close) return;
    shut = null;
    clearTimeout(settled);
    for (const [type, f] of heard) removeEventListener(type, f, true);
    const had = root.contains(document.activeElement);
    root.inert = true;
    root.hidden = true; // it fades (desk.css), and takes no more presses meanwhile
    setTimeout(() => root.remove(), 250);
    if (refocus && had && before?.isConnected) before.focus({ preventScroll: true });
  }
  function move(e) {
    if (finger !== null ? e.pointerId !== finger : e.pointerType !== 'mouse') return;
    const now = from(e),
      was = last,
      r = Math.hypot(now.x, now.y);
    last = now;
    if (r < FAR - STILL || (r < EDGE && gone(now) > FAR - STILL)) ready = true;
    aim(r > PAST || gone(now) < STILL ? -1 : aimed(now, places), reach(now));
    if (finger !== null || !ready || performance.now() - opened < WAIT) return; // a finger may change its mind until it lifts
    const out = crossed(was, now);
    if (out) choose(aimed(out, places));
  }
  function up(e) {
    if (e.pointerId !== finger) return;
    finger = null;
    const at = from(e),
      hit = e.type === 'pointerup' && gone(at) > STILL ? landed(at, places) : -1;
    if (hit >= 0) choose(hit);
    else aim(-1); // lifted before the edge: it stays, to be tapped
  }
  function key(e) {
    e.stopPropagation();
    const by = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1, Tab: e.shiftKey ? -1 : 1 }[e.key],
      i = buttons.indexOf(document.activeElement);
    if (by) {
      e.preventDefault();
      buttons[i < 0 ? (by > 0 ? 0 : buttons.length - 1) : (i + by + buttons.length) % buttons.length].focus();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      close();
    }
  }
  const away = () => close(false);
  const heard = [
    ['pointermove', move],
    ['pointerup', up],
    ['pointercancel', up],
    ['wheel', away],
    ['resize', away],
    [
      'blur',
      (e) => {
        if (e.target === window) away();
      },
    ],
    [
      'contextmenu',
      (e) => {
        e.preventDefault();
        if (finger === null) close();
      },
    ],
  ];
  // The hand was only passing, and is out already: it closes, and nothing is made.
  const settled = setTimeout(() => {
    if (finger === null && ready && Math.hypot(last.x, last.y) >= EDGE) close();
  }, WAIT);

  shut = close;
  root.addEventListener('keydown', key);
  root.addEventListener('pointerdown', (e) => {
    if (!e.target.closest('.ring-item')) {
      e.preventDefault();
      close();
    }
  });
  for (const [type, f] of heard) addEventListener(type, f, true);
  document.body.append(root);
  root.hidden = false;
  (byKey ? buttons[0] : root).focus({ preventScroll: true });
  return root;
}
