// Two fingers on the board zoom it, about the point between them, and move it with them: on the empty board, on a card, and
// on a custom card, whose sealed frame tells what its fingers do (made-frame.js). A trackpad's pinch in Safari comes here
// too; in other browsers that one is a wheel with Ctrl (desk.js).
import { pinched, zoomAt } from './camera.js';

const CALM = 300; // ms after a custom card's pinch in which a press does nothing
const LOST = 3000; // ms without a word from a custom card, after which its pinch is over
const AGAIN = 1000; // ms a press during a custom card's turns of the wheel keeps them off, so the next press counts
const REFUSED = 5000; // ms a custom card can't pinch for, once they have pressed the board during its pinch

/** What fingers hold: the point between them, and how far apart they are. One finger only moves. */
function grasp([a, b = a]) {
  return {
    x: (a.x + b.x) / 2,
    y: (a.y + b.y) / 2,
    spread: a === b ? 1 : Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)),
  };
}
/** A slider under a finger is being played, and so are two buttons at once: those fingers aren't a pinch. Nor are they over a card on a card (sheets.js), whose lower one gets them. */
const played = (two) =>
  two.some((t) => t.target.closest?.('.sheet-spots')) ||
  two.some((t) => t.target.closest?.('input[type="range"]')) ||
  two.every((t) => t.target.closest?.('button'));

/**
 * can(): whether the board zooms now. camera(): the open board's. see(camera): show it so; true when that led to another view, and the fingers go on from there. letGo(): end what one finger had
 * begun (panning, a card, a cord), or answer false when that has gone too far to be the start of a pinch. turned(e, point): the wheel turned, without Ctrl (wheel.js).
 * middle: told of the middle button on a custom card (makeTwice, wheel.js). playing(two): whether these two touches are a use of what's under them, and no pinch.
 */
export function wirePinch({ stage, can, camera, see, letGo, turned, middle, playing = played }) {
  let hold = null; // { by: 'fingers', 'pad' or a custom card's frame, cam, from, … }: from, where it began, with the camera then
  let down = 0,
    calm = 0,
    refused = 0,
    timer = 0,
    turning = false; // turning: a custom card's wheel zooms the board
  const targets = new Set();

  function begin(by, from, more) {
    if (!letGo()) return;
    clearTimeout(timer);
    turning = false;
    hold = { by, from, cam: { ...camera() }, ...more };
    document.body.classList.add('dragging'); // shields the frames, as any drag does
  }
  /** What's held is here now. */
  function look(to) {
    if (see(pinched(hold.cam, hold.from, to)) && hold) {
      hold.cam = { ...camera() };
      hold.from = to;
    }
  }
  function stop() {
    const card = typeof hold?.by === 'object',
      done = () => document.body.classList.remove('dragging');
    for (const t of targets) for (const [type, f] of heard) t.removeEventListener(type, f);
    targets.clear();
    hold = null;
    clearTimeout(timer);
    // A card's code could be anything: it mustn't put a button under a finger that's already on its way.
    if (card) {
      calm = performance.now() + CALM;
      timer = setTimeout(done, CALM);
    } else done();
  }

  // ---------- fingers ----------
  const of = (touches) => {
    const r = stage.getBoundingClientRect();
    return grasp(touches.map((t) => ({ x: t.clientX - r.left, y: t.clientY - r.top })));
  };
  const mine = (e) => [...e.touches].filter((t) => hold.ids.includes(t.identifier));
  /** Go on from here with these fingers. */
  function take(touches) {
    hold.ids = touches.map((t) => t.identifier);
    hold.from = of(touches);
    hold.cam = { ...camera() };
    // On what they touched itself: a finger goes on telling that, even once it has been taken off the board.
    for (const { target } of touches)
      if (!targets.has(target)) {
        targets.add(target);
        for (const [type, f] of heard) target.addEventListener(type, f, { passive: false });
      }
  }
  function moved(e) {
    if (hold?.by !== 'fingers') return;
    if (e.cancelable) e.preventDefault();
    const now = mine(e);
    if (now.length === hold.ids.length) look(of(now));
  }
  function lifted(e) {
    if (hold?.by !== 'fingers') return;
    if (e.cancelable) e.preventDefault(); // no click from it
    const left = mine(e);
    if (!left.length || !can()) stop();
    else if (left.length < hold.ids.length) take(left); // the last finger moves the board on
  }
  const heard = [
    ['touchmove', moved],
    ['touchend', lifted],
    ['touchcancel', lifted],
  ];
  for (const type of ['touchstart', 'touchend', 'touchcancel'])
    stage.addEventListener(
      type,
      (e) => {
        down = e.touches.length;
      },
      { capture: true, passive: true },
    );
  stage.addEventListener(
    'touchstart',
    (e) => {
      if (hold?.by === 'fingers' && !mine(e).length) stop(); // their end was never heard
      const two = [...e.touches].filter((t) => stage.contains(t.target)).slice(0, 2);
      if (two.length < 2 || !can() || playing(two)) return;
      if (e.cancelable) e.preventDefault(); // nothing under them scrolls, and the browser doesn't zoom the page
      if (hold?.by === 'fingers') {
        if (hold.ids.length < 2) take(two);
        return;
      }
      if (!hold) begin('fingers', null);
      if (hold?.by === 'fingers') take(two);
    },
    { capture: true, passive: false },
  );

  // ---------- Safari's own pinch: a trackpad's, or what it makes of the fingers above ----------
  stage.addEventListener('gesturestart', (e) => {
    if (!can()) return;
    e.preventDefault();
    if (down || hold) return;
    const { x, y } = of([e]);
    begin('pad', { x, y, spread: 1 });
  });
  stage.addEventListener('gesturechange', (e) => {
    if (!can()) return;
    e.preventDefault();
    if (hold?.by === 'pad') look({ ...hold.from, spread: e.scale });
  });
  stage.addEventListener('gestureend', () => {
    if (hold?.by === 'pad') stop();
  });

  // ---------- fingers on a custom card ----------
  for (const type of ['pointerdown', 'click'])
    stage.addEventListener(
      type,
      (e) => {
        if (typeof hold?.by === 'object') {
          refused = performance.now() + REFUSED;
          stop();
        }
        if (performance.now() < calm) {
          if (turning) refused = performance.now() + AGAIN;
          e.preventDefault();
          e.stopImmediatePropagation();
        }
      },
      true,
    );
  /** A trackpad's pinch or the wheel, on a custom card. The next turns come to the board itself, since the frames are shielded a while. */
  function turn(by, at, plain) {
    if (hold || !at || !(plain || (by > 0.1 && by < 10)) || !can() || performance.now() < refused || !letGo()) return;
    if (plain) turned(plain, at);
    else see(zoomAt(camera(), by, at.x, at.y));
    turning = true;
    calm = performance.now() + CALM;
    document.body.classList.add('dragging');
    clearTimeout(timer);
    timer = setTimeout(() => {
      turning = false;
      document.body.classList.remove('dragging');
    }, CALM);
  }
  /** Something a custom card's frame says of its fingers: { at: 'start', 'move' or 'end', two: where they are on the screen, mid: the point
   *  between them in the card }, or of its wheel: { at: 'turn', by: how much bigger, mid }, or { at: 'wheel', turn: [deltaMode, deltaX, deltaY, wheelDeltaX, wheelDeltaY], shift, mid }.
   *  The middle button, held, is two fingers in one place. */
  function fromCard(frame, m) {
    const pair = (p) => Array.isArray(p) && p.length === 2 && p.every(Number.isFinite);
    // Held to the card, since what a card says could be any number.
    const spot = ([x, y]) => {
      const r = stage.getBoundingClientRect(),
        f = frame.getBoundingClientRect(),
        k = f.width / frame.offsetWidth,
        held = (n, most) => Math.min(Math.max(n * k, 0), most);
      return { x: f.left - r.left + held(x, f.width), y: f.top - r.top + held(y, f.height) };
    };
    if (m?.at === 'turn') return turn(m.by, pair(m.mid) && spot(m.mid));
    if (m?.at === 'wheel') {
      if (
        !Array.isArray(m.turn) ||
        m.turn.length !== 5 ||
        !m.turn.every((n) => Number.isFinite(n) && Math.abs(n) < 5000)
      )
        return;
      const [deltaMode, deltaX, deltaY, wheelDeltaX, wheelDeltaY] = m.turn;
      return turn(1, pair(m.mid) && spot(m.mid), {
        deltaMode,
        deltaX,
        deltaY,
        wheelDeltaX,
        wheelDeltaY,
        shiftKey: m.shift === true,
        timeStamp: performance.now(),
      });
    }
    if (m?.at === 'end') {
      if (hold?.by === frame) {
        const { button } = hold;
        stop();
        if (button) middle?.up();
      }
      return;
    }
    if (!Array.isArray(m?.two) || m.two.length !== 2 || !m.two.every(pair)) return;
    // On the screen, since the card itself moves and grows under the fingers.
    const now = grasp(m.two.map(([x, y]) => ({ x, y })));
    if (m.at === 'start') {
      if (hold || !can() || !pair(m.mid) || performance.now() < refused) return;
      const [[ax, ay], [bx, by]] = m.two,
        button = ax === bx && ay === by,
        at = spot(m.mid);
      begin(frame, { ...at, spread: now.spread }, { first: now, press: now, button });
      if (button && hold?.by === frame) middle?.down(at);
    } else if (hold?.by === frame) {
      if (!can()) return stop();
      const { from, first, press, button } = hold;
      if (button) middle?.moved(now.x - press.x, now.y - press.y);
      look({ x: from.x + now.x - first.x, y: from.y + now.y - first.y, spread: now.spread });
      if (hold && hold.from !== from) hold.first = now;
    }
    if (hold?.by === frame) {
      clearTimeout(timer);
      timer = setTimeout(stop, LOST);
    }
  }

  return { fromCard, on: () => !!hold, pad: () => hold?.by === 'pad' };
}
