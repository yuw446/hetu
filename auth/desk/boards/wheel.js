// The wheel on the board zooms it, about the pointer. On a Mac two fingers on the trackpad move the board, as they do everywhere there; elsewhere
// they zoom like a wheel. Settings has each of these and a third, that it only moves the board, kept on this device. Browsers don't say
// whether it was a mouse or a trackpad, so it's told by the numbers, and a mouse that glides by its own software looks like a trackpad.
const KEPT = 'hetu-desk:wheel';
export const WHEELS = { zoom: 'Zooms', move: 'Moves the board', auto: 'Zooms, trackpad moves' };
const CALM = 250; // ms without a turn, after which the next one begins another run. A run stays what it began as
const LINE = 33; // pixels in a line, for browsers that count a mouse's wheel in lines
const LEAST = 0.06,
  MOST = 0.25; // how much one notch zooms, slow and fast: 6% to 28%
const EACH = 0.002,
  SOFT = 0.1; // what doesn't come in notches zooms by the pixel, and at most this much a turn
const EASE = 50; // ms: how soon a notch's zoom has mostly happened

/** What it does for someone who never chose. An iPad says it's a Mac too, but a Mac has no touch screen. */
export const usual = ({ platform = '', maxTouchPoints = 0 } = globalThis.navigator ?? {}) =>
  /^Mac/.test(platform) && !maxTouchPoints ? 'auto' : 'zoom';

/**
 * Whether a mouse made this turn of the wheel: true, false, or null when the numbers fit both. density: the screen's pixels in one of the page's.
 * Firefox counts a mouse in lines. Elsewhere a mouse says multiples of 120, which go with its pixels in no fixed way, while a trackpad's are three to a pixel. In
 * Safari on a Mac a mouse's are three to a pixel too, but its pixels are a hair (0.006%) more than whole.
 */
export function byMouse(e, density = 1) {
  if (e.deltaMode) return true;
  if (e.deltaX && e.deltaY) return false;
  const way = e.deltaY ? 'Y' : 'X',
    pixels = Math.abs(e[`delta${way}`]),
    says = Math.abs(e[`wheelDelta${way}`] ?? 0);
  if (!pixels || !says) return null;
  // The page may be zoomed, which makes its pixels bigger and leaves the other number alone.
  const off = Math.min(...[density, density / 2].map((k) => Math.abs((pixels * k * 3) / says - 1)));
  if (off < 2e-5) return says % 120 ? false : null;
  // Chrome has counted the 120 in the screen's own pixels at times.
  if (
    [1, density, 1 / density].some(
      (k) => Math.abs((says * k) / 120 - Math.round((says * k) / 120)) < 1e-3 && says * k > 60,
    )
  )
    return true;
  return off < 1e-3 && says % 12 === 0;
}

/** Whether what overflows so can be scrolled. A long text field always can, but Firefox calls its overflow visible, where Chrome and Safari say auto. */
const slides = (n, overflow) =>
  overflow === 'auto' || overflow === 'scroll' || (overflow === 'visible' && n.localName === 'textarea');

/** Whether something between here and the edge scrolls by this turn, so that it's the card's and not the board's. */
export function scrollsIn(node, edge, { x, y }) {
  for (let n = node; n instanceof Element && n !== edge; n = n.parentElement) {
    if (!(y && n.scrollHeight > n.clientHeight + 1) && !(x && n.scrollWidth > n.clientWidth + 1)) continue;
    const s = getComputedStyle(n);
    if (
      (y && n.scrollHeight > n.clientHeight + 1 && slides(n, s.overflowY)) ||
      (x && n.scrollWidth > n.clientWidth + 1 && slides(n, s.overflowX))
    )
      return true;
  }
  return false;
}

/** stage: the board's element. can(): whether it moves now. zoom(factor, x, y): zoom it about that point of the stage. move(dx, dy). */
export function makeWheel({ stage, can, zoom, move, calm = matchMedia('(prefers-reduced-motion: reduce)') }) {
  let mode = (() => {
    try {
      const m = localStorage.getItem(KEPT);
      return Object.hasOwn(WHEELS, m) ? m : usual();
    } catch {
      return usual();
    }
  })();
  let last = -Infinity,
    run = '',
    mouse = false,
    seen = false; // run: what this run does, 'zoom', 'move' or 'card'. seen: what the last sure turn was made by
  let left = 0,
    at = null,
    then = 0,
    frame = 0, // the zoom still to come, and where
    bare = 0;

  function step(now) {
    const part = left * (1 - Math.exp(-Math.max(0, now - then) / EASE)),
      by = Math.abs(left - part) < 0.002 ? left : part;
    then = now;
    left -= by;
    frame = 0;
    if (!can()) {
      left = 0;
      return;
    }
    zoom(Math.exp(by), at.x, at.y);
    if (left) frame = requestAnimationFrame(step);
  }
  /** The board goes on under the pointer, so for this run the cards' frames are covered (card.css): one that came there would take the rest of it. */
  function cover() {
    stage.classList.add('turning');
    clearTimeout(bare);
    bare = setTimeout(() => stage.classList.remove('turning'), CALM);
  }
  /** Stop where it is: the hand does something else. */
  function stop() {
    left = 0;
    cancelAnimationFrame(frame);
    frame = 0;
    last = -Infinity;
  }
  function glide(by, point) {
    at = point;
    if (calm.matches) return zoom(Math.exp(by), at.x, at.y);
    if (left * by < 0) left = 0; // the other way: at once
    left += by;
    if (!frame) {
      then = performance.now();
      frame = requestAnimationFrame(step);
    }
  }
  /**
   * One turn, about a point of the stage. scrolls({ x, y }): whether a card there scrolls by it. Answers whether the board took it. e.deltaMode is read before the rest, since
   * Firefox then counts a mouse in lines.
   */
  function turn(e, point, scrolls = () => false) {
    const unit = e.deltaMode ? LINE : 1;
    let x = e.deltaX * unit,
      y = e.deltaY * unit;
    if (e.timeStamp - last > CALM) {
      const sure = byMouse(e, globalThis.devicePixelRatio);
      seen = mouse = sure ?? seen;
      run = scrolls({ x: e.shiftKey ? x || y : x, y: e.shiftKey ? 0 : y })
        ? 'card'
        : mode === 'move' || (mode === 'auto' && !mouse) || Math.abs(x) > Math.abs(y) || e.shiftKey
          ? 'move'
          : 'zoom'; // sideways there's nothing to zoom
    }
    last = e.timeStamp;
    if (run === 'card') return false;
    cover();
    if (e.shiftKey && !x) [x, y] = [y, 0];
    if (run === 'move') {
      move(-x, -y);
      return true;
    }
    if (!y) return true;
    const by = mouse ? Math.min(MOST, Math.max(LEAST, Math.abs(y) * 0.0018)) : Math.min(SOFT, Math.abs(y) * EACH);
    glide(-Math.sign(y) * by, point);
    return true;
  }
  return {
    turn,
    stop,
    get mode() {
      return mode;
    },
    set(m) {
      mode = m;
      stop();
      try {
        localStorage.setItem(KEPT, m);
      } catch {}
      return true;
    },
  };
}

const TWICE = 500,
  NEAR = 12,
  SLIP = 6; // ms from one press to the next, and pixels: between the two, and within one, after which it's a drag
/**
 * Two clicks of the middle button in one place: doubled(point, { trusted }). It hears each press from the board or from a custom card's frame, whichever the button was over:
 * down(point, trusted), moved(x, y) with how far it has gone, up(). A press that moves the board isn't a click, and neither is a long one. trusted: the desk's own page
 * saw a hand make both presses. A card's frame only says there was one, and its code could say so by itself.
 */
export function makeTwice(doubled, now = () => performance.now()) {
  let first = null,
    held = null;
  return {
    down(at, trusted = false) {
      const t = now();
      held = {
        at,
        t,
        trusted,
        sure: trusted && !!first?.trusted,
        again: !!first && t - first.t < TWICE && Math.hypot(at.x - first.at.x, at.y - first.at.y) < NEAR,
      };
      first = null;
    },
    moved(x, y) {
      if (Math.hypot(x, y) > SLIP) held = null;
    },
    up() {
      const h = held;
      held = null;
      if (!h || now() - h.t > TWICE) return;
      if (h.again) doubled(h.at, { trusted: h.sure });
      else first = h;
    },
  };
}

/** The middle button holds the board like a hand, over cards too, and does nothing else there: no scrolling by itself, no link, no paste. begin(e): it's down. */
export function wireHand(stage, can, begin) {
  stage.addEventListener(
    'pointerdown',
    (e) => {
      if (e.button !== 1 || !can()) return;
      e.stopPropagation();
      begin(e);
    },
    true,
  );
  for (const type of ['mousedown', 'mouseup', 'auxclick'])
    stage.addEventListener(
      type,
      (e) => {
        if (e.button !== 1 || !can()) return;
        e.preventDefault();
        e.stopPropagation();
      },
      true,
    );
}
