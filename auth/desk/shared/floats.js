// A small window that floats over the board and that they can put where they like: drag it anywhere on it, or use the arrow keys while it has the keyboard.
// Its place is kept on this device as the distance from the nearest corner of the board, so that it stays in that corner when the window, the side bar or
// the way the screen is held changes, and it's always wholly in view. It steps aside for what else floats there, and returns once that's gone.
// Near the board's sides, or near something it steps aside for, it's drawn to a place that keeps the usual space from it (magnet).
//
// Its style gives it `position: fixed; left: 0; top: 0` and `touch-action: none`; where it is goes by `translate`, so a glide paints nothing anew.
const EDGE = 16, // as --s-3: from the board's edges
  GAP = 8, // from what it steps aside for
  STEP = 16, // an arrow key's
  PULL = 24, // from how far a side draws it
  HOLD = 10, // and how close it's held there, however the hand shakes
  LIKE = 24; // of about one height: in a row, their middles are level then
const SLIP = { mouse: 4, touch: 10 }; // px a press may move and still be a press
const MOVED = 'hetu:moved'; // the window hears it when something that floats was put elsewhere (holdkeys.js says it too)
const LIT = 4000; // ms it stays clear after a finger
const ARROWS = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };

const hold = (n, from, to) => Math.max(from, Math.min(n, to));
/** This box, wholly in the room: { left, top, right, bottom }. In a room that's too small it keeps to the top left. */
export const inside = (b, room) => ({
  ...b,
  x: hold(b.x, room.left, Math.max(room.left, room.right - b.w)),
  y: hold(b.y, room.top, Math.max(room.top, room.bottom - b.h)),
});
/** Whether a box is in the middle from side to side, in a room whose middle counts (centred). */
const inMiddle = (b, room) => !!room.centred && Math.abs(b.x + b.w / 2 - (room.left + room.right) / 2) < 1;
/** Where a box is, told from the corner it's nearest to, or from the middle (mid). hangs: 'top' or 'bottom', for one that's always told from there, since it grows the other way. */
export function cornerOf(b, room, hangs = '') {
  const right = b.x + b.w / 2 > (room.left + room.right) / 2,
    bottom = hangs ? hangs === 'bottom' : b.y + b.h / 2 > (room.top + room.bottom) / 2;
  return {
    ...(inMiddle(b, room) ? { mid: true } : {}),
    right,
    bottom,
    dx: Math.round(right ? room.right - b.x - b.w : b.x - room.left),
    dy: Math.round(bottom ? room.bottom - b.y - b.h : b.y - room.top),
  };
}
/** And back: a box of this size there. */
export const boxFrom = (c, { w, h }, room) =>
  inside(
    {
      x: c.mid ? (room.left + room.right - w) / 2 : c.right ? room.right - c.dx - w : room.left + c.dx,
      y: c.bottom ? room.bottom - c.dy - h : room.top + c.dy,
      w,
      h,
    },
    room,
  );
const near = (a, b) => a.x < b.x + b.w + GAP && b.x < a.x + a.w + GAP && a.y < b.y + b.h + GAP && b.y < a.y + a.h + GAP;
/** The free spot nearest to where it would be. others: the boxes it mustn't lie on. With no room at all it stays. */
export function freeSpot(box, room, others) {
  const b = inside(box, room);
  if (!others.some((o) => near(b, o))) return b;
  const xs = [b.x, ...others.flatMap((o) => [o.x - b.w - GAP, o.x + o.w + GAP])],
    ys = [b.y, ...others.flatMap((o) => [o.y - b.h - GAP, o.y + o.h + GAP])],
    far = (s) => Math.hypot(s.x - b.x, s.y - b.y);
  let best = null;
  for (const x of xs)
    for (const y of ys) {
      const s = { ...b, x, y },
        fits = inside(s, room);
      if (fits.x !== x || fits.y !== y || others.some((o) => near(s, o))) continue;
      if (!best || far(s) < far(best)) best = s;
    }
  return best || b;
}
const meets = (a, size, b, other) => a < b + other && b < a + size;
/**
 * The places that draw a box, best first, for its x and its y: { x: [[..], ..], y: [[..], ..] }. In line with something of about its height comes before the
 * board's sides (and its middle, where that counts), since the buttons along those stand a little further in; then beside, over or under what it's near, and level with an edge of that.
 */
export function linesFor(b, room, others) {
  const rows = [],
    x = [],
    y = [];
  for (const o of others) {
    if (Math.abs(o.h - b.h) <= LIKE) rows.push(o.y + (o.h - b.h) / 2);
    if (meets(b.y, b.h, o.y, o.h)) x.push(o.x - b.w - GAP, o.x + o.w + GAP);
    else if (meets(b.y - GAP - PULL, b.h + 2 * (GAP + PULL), o.y, o.h)) x.push(o.x, o.x + o.w - b.w);
    if (meets(b.x, b.w, o.x, o.w)) y.push(o.y - b.h - GAP, o.y + o.h + GAP);
    else if (meets(b.x - GAP - PULL, b.w + 2 * (GAP + PULL), o.x, o.w)) y.push(o.y, o.y + o.h - b.h);
  }
  const within = (from, to) => (n) => n >= from && n <= to,
    wide = within(room.left, room.right - b.w),
    high = within(room.top, room.bottom - b.h);
  return {
    x: [
      [room.left, room.right - b.w, ...(room.centred ? [(room.left + room.right - b.w) / 2] : [])].filter(wide),
      x.filter(wide),
    ],
    y: [rows.filter(high), [room.top, room.bottom - b.h].filter(high), y.filter(high)],
  };
}
const nearest = (n, tiers) => {
  for (const lines of tiers) {
    const [best] = lines.filter((l) => Math.abs(l - n) < PULL).sort((a, c) => Math.abs(a - n) - Math.abs(c - n));
    if (best !== undefined) return best;
  }
  return n;
};
const by = (a, b, px) => Math.abs(a.x - b.x) < px && Math.abs(a.y - b.y) < px;
/** Where a box goes when it's let go of here: to its own place (own) if that's near, on the lines near it, or where it is. */
export function magnet(b, room, others, own = null) {
  if (own && by(b, own, PULL)) return { ...b, x: own.x, y: own.y };
  const lines = linesFor(b, room, others);
  return { ...b, x: nearest(b.x, lines.x), y: nearest(b.y, lines.y) };
}
/** While it's carried: held on a line close by, and from there it comes away evenly, so nothing jumps under the hand. */
export function drawn(b, room, others, own = null) {
  const to = magnet(b, room, others, own),
    ease = (n, line) => {
      const off = n - line,
        far = Math.abs(off);
      return n === line ? n : line + Math.sign(off) * (Math.max(0, far - HOLD) * (PULL / (PULL - HOLD)));
    };
  return { ...b, x: to.x === b.x ? b.x : ease(b.x, to.x), y: to.y === b.y ? b.y : ease(b.y, to.y) };
}
/** Let go of: on its lines and on nothing else. What moved aside is drawn from there once more, so it ends in line too. beside: what it's drawn to as well, but that makes way for it. */
export function landing(b, room, others, beside = []) {
  const all = [...others, ...beside],
    free = freeSpot(magnet(b, room, all), room, others),
    level = magnet(free, room, all);
  return others.some((o) => near(level, o)) ? free : level;
}
/** An arrow key's step, which stops at a line it would pass. */
export function stepped(b, [dx, dy], room, others) {
  const to = inside({ ...b, x: b.x + dx * STEP, y: b.y + dy * STEP }, room),
    lines = linesFor(b, room, others),
    stop = (from, n, tiers) =>
      tiers
        .flat()
        .filter((l) => (l - from) * (l - n) < 0 && Math.abs(l - from) >= 1)
        .reduce((a, l) => (Math.abs(l - from) < Math.abs(a - from) ? l : a), n);
  return { ...to, x: stop(b.x, to.x, lines.x), y: stop(b.y, to.y, lines.y) };
}
const isPlace = (c) =>
  [c?.dx, c?.dy].every(Number.isFinite) && [c.right, c.bottom].every((x) => typeof x === 'boolean');

/** Quiet until it's wanted: `lit` is on it while a mouse is over it, and for a while after a finger. Not by :hover, which a tap leaves on in Safari. */
export function lights(root) {
  let wait = 0;
  const lit = (on, ms = 0) => {
    clearTimeout(wait);
    root.classList.toggle('lit', on);
    if (ms) wait = setTimeout(() => root.classList.remove('lit'), ms);
  };
  root.addEventListener('pointerenter', (e) => {
    if (e.pointerType !== 'touch') lit(true);
  });
  root.addEventListener('pointerleave', (e) => {
    if (e.pointerType !== 'touch') lit(false);
  });
  for (const type of ['pointerdown', 'pointerup', 'pointercancel'])
    root.addEventListener(type, (e) => {
      if (e.pointerType === 'touch') lit(true, type === 'pointerdown' ? 0 : LIT);
    });
}

// Where each of these windows will be, for the others: one that glides isn't there yet.
const goals = new WeakMap();
const boxOf = (n) => {
  const r = n.getBoundingClientRect(),
    to = goals.get(n)?.();
  return { x: to ? to.x : r.left, y: to ? to.y : r.top, w: r.width, h: r.height };
};
const boxesOf = (nodes) => nodes.map(boxOf).filter((b) => b.w && b.h);

/**
 * root: the window, on the page. stages: the elements the board may be in, of which one is shown. key: what its place is kept under. home({ w, h }): where it is until they move it, as cornerOf tells it.
 * Without home its styles say where that is, and do again once they put it back there; `moved` is on it while they don't. handle: what it's carried by. keys: what has the keyboard when
 * the arrows move it. hangs(): as cornerOf takes it. centred: it's drawn to the board's middle too, and stays there at any width. Windows with the same key are always in the same place.
 * avoid: a selector of what it steps aside for, and is drawn to. beside: of what it's drawn to but that steps aside for it: of two such windows only one may avoid the other. moved(box, room): it's there now.
 * Answers { place(glide): put it where it goes, after its size changed, at(): { box, room } }.
 */
export function makeFloat({
  root,
  stages,
  key,
  home = null,
  handle = root,
  keys = handle,
  hangs = () => '',
  centred = false,
  avoid = '',
  beside = '',
  moved = () => {},
}) {
  let kept = null,
    at = null,
    drag = null,
    dragged = false,
    homing = 0; // until when it glides back to where its styles have it
  const read = () => {
    try {
      const c = JSON.parse(localStorage.getItem(key));
      kept = isPlace(c) ? c : null;
    } catch {}
  };
  read();
  goals.set(root, () => (home || kept || performance.now() < homing ? at : null));
  // The buttons along the top stand closer to it than EDGE: where there are any, it goes as high as they are.
  const roomNow = (others = boxes()) => {
    const r = (stages.find((n) => n.offsetWidth) || stages[0]).getBoundingClientRect(),
      top = Math.min(r.top + EDGE, ...others.map((o) => o.y).filter((y) => y >= r.top));
    return { left: r.left + EDGE, top, right: r.right - EDGE, bottom: r.bottom - EDGE, centred };
  };
  const size = () => ({ w: root.offsetWidth, h: root.offsetHeight });
  const all = (what) => (what ? [...document.querySelectorAll(what)].filter((n) => n !== root) : []);
  const theirs = () => all(avoid);
  const boxes = () => boxesOf(theirs());
  const FREE = { left: '0', top: '0', right: 'auto', bottom: 'auto', transform: 'none' }; // over what its styles say
  const tell = () => dispatchEvent(new CustomEvent(MOVED, { detail: key }));
  function put(box, room, glide) {
    const other = !at || ['x', 'y', 'w', 'h'].some((k) => at[k] !== box[k]);
    root.classList.toggle('glides', glide);
    at = box;
    if (!home) {
      Object.assign(root.style, FREE);
      root.classList.add('moved');
    }
    root.style.translate = `${Math.round(box.x)}px ${Math.round(box.y)}px`;
    moved(box, room);
    if (other && !drag) tell();
  }
  /** Where its styles have it, without a home of its own to tell. It's left there. */
  function own() {
    root.classList.remove('glides', 'moved');
    for (const k of Object.keys(FREE)) root.style[k] = '';
    root.style.translate = 'none';
    const r = root.getBoundingClientRect();
    return { x: r.left, y: r.top, w: r.width, h: r.height };
  }
  function goHome() {
    const from = at,
      to = own();
    kept = null;
    try {
      localStorage.removeItem(key);
    } catch {}
    root.style.translate = `${from.x - to.x}px ${from.y - to.y}px`;
    void root.offsetWidth;
    root.classList.add('glides');
    root.style.translate = '0px 0px';
    at = to;
    homing = performance.now() + 1000;
    tell();
  }
  function place(glide = false) {
    if (root.hidden || drag?.far || (!home && !kept)) return;
    const s = size(),
      room = roomNow();
    if (!s.w || room.right <= room.left) return; // the board is put away
    put(freeSpot(boxFrom(kept || home(s), s, room), room, boxes()), room, glide && !!at);
  }
  function keep(box) {
    const room = roomNow(),
      free = freeSpot(box, room, boxes());
    kept = cornerOf(free, room, hangs());
    try {
      localStorage.setItem(key, JSON.stringify(kept));
    } catch {}
    put(free, room, true);
  }

  root.addEventListener('pointerdown', (e) => {
    if (drag) return;
    dragged = false;
    if (e.button || !handle.contains(e.target)) return;
    drag = { id: e.pointerId, x: e.clientX, y: e.clientY, from: kept || home ? at : null, far: false };
  });
  // On the window until it's a drag: a fast mouse has left something this small before that.
  const move = (e) => {
    if (e.pointerId !== drag?.id) return;
    const dx = e.clientX - drag.x,
      dy = e.clientY - drag.y;
    if (!drag.far) {
      if ((home && !drag.from) || Math.hypot(dx, dy) < (SLIP[e.pointerType] || SLIP.mouse)) return;
      drag.far = dragged = true;
      if (!home) {
        drag.own = own();
        drag.from ||= at = drag.own;
      }
      drag.others = boxes();
      drag.beside = boxesOf(all(beside));
      root.setPointerCapture(e.pointerId);
      root.classList.add('carried');
    }
    const room = roomNow(drag.others);
    drag.box = inside({ ...drag.from, x: drag.from.x + dx, y: drag.from.y + dy }, room);
    put(drawn(drag.box, room, [...drag.others, ...drag.beside], drag.own), room, false);
  };
  const end = (e) => {
    if (e.pointerId !== drag?.id) return;
    const was = drag;
    drag = null;
    root.classList.remove('carried');
    if (!was.far) return;
    if (e.type === 'pointercancel') {
      if (home || kept) place(true);
      else goHome();
    } else if (was.own && by(was.box, was.own, PULL)) goHome();
    else keep(landing({ ...was.box, ...size() }, roomNow(), boxes(), boxesOf(all(beside))));
  };
  window.addEventListener('pointermove', move);
  window.addEventListener('pointerup', end);
  window.addEventListener('pointercancel', end);
  // The press that ends a drag isn't one on the button under it.
  root.addEventListener(
    'click',
    (e) => {
      if (!dragged || !e.detail) return;
      dragged = false;
      e.preventDefault();
      e.stopPropagation();
    },
    true,
  );
  root.addEventListener('keydown', (e) => {
    const step = ARROWS[e.key];
    if (!step || drag || !keys.contains(e.target) || e.ctrlKey || e.metaKey || e.altKey) return;
    if (!home && !kept) at = own();
    if (!at) return;
    e.preventDefault();
    e.stopPropagation(); // on the board they mean something else
    keep(stepped(at, step, roomNow(), boxesOf([...theirs(), ...all(beside)])));
  });

  // The board, itself and what it steps aside for: each may come, go or change size.
  const sizes = new ResizeObserver((changes) => {
    watch();
    place(!changes.some((c) => c.target === root)); // its own new size is there at once, and so is its place
  });
  const watched = new Set();
  function watch() {
    for (const n of watched)
      if (!n.isConnected) {
        sizes.unobserve(n);
        watched.delete(n);
      }
    for (const n of [...stages, root, ...theirs()])
      if (!watched.has(n)) {
        watched.add(n);
        sizes.observe(n);
      }
  }
  watch();
  // Something it steps aside for was put elsewhere, which is no change of size, or another window with its key was.
  addEventListener(MOVED, (e) => {
    if (e.detail === key && !drag) {
      const had = kept;
      read();
      if (had && !kept && !home) {
        own();
        at = null;
      }
    }
    place(true);
  });
  new MutationObserver(watch).observe(document.body, { childList: true });
  return { place, at: () => at && { box: at, room: roomNow() } };
}
