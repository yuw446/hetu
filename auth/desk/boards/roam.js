// Moving round something that's drawn over the board, with the board's own ways: X-ray's map (agents/xray-map.js) and the inside of a repo's part (repos/inside.js).
// The wheel, a pinch, a drag, the middle button, the keys and the zoom bar all go through here, so a change to how the board moves is made for these too.
import { zoomAt } from './camera.js';
import { wirePinch } from './pinch.js';
import { makeTwice, makeWheel, wireHand, scrollsIn } from './wheel.js';

const SLIP = 5, // pixels a press goes before it's a drag
  STEP = 1.2,
  ARROW = 80;

/** The least a camera has to move for a box { x, y, w, h } to be in a view of width × height, with a margin. What doesn't fit shows from its start. */
export function broughtIn(cam, box, width, height, { side = 24, top = side } = {}) {
  const by = (o, at, size, room, first) => {
    const a = at * cam.scale,
      b = a + size * cam.scale;
    if (b + o > room - side) o = room - side - b;
    return a + o < first ? first - a : o;
  };
  return { ...cam, x: by(cam.x, box.x, box.w, width, side), y: by(cam.y, box.y, box.h, height, top) };
}

/**
 * stage: what's looked through. world: what moves in it. can(): whether it moves now. whole(): the camera that shows everything. least: the smallest scale.
 * takes(e): whether a press here may become a drag. playing: as for wirePinch. shown(cam, smooth): it's looked at from here now, smooth when a button or a key did it.
 * Answers { bar, cam(), see(cam, smooth), middle(factor), key(e) → whether it was one of its keys, stop() }.
 */
export function makeRoam({ el, iconButton }, { stage, world, can, whole, least, takes = () => true, playing, shown }) {
  let cam = { x: 0, y: 0, scale: 1 },
    hold = null, // { id, x, y, middle, moved }: what drags the view
    slid = false; // the press that just ended was a drag, so its click is no click
  const share = el('button', {
    class: 'zoom-text',
    type: 'button',
    'aria-label': 'Zoom to 100%',
    title: 'Zoom to 100%',
    onclick: () => middle(1 / cam.scale),
  });
  const bar = el(
    'div',
    { class: 'zoom open', role: 'group', 'aria-label': 'Zoom' },
    iconButton('minus', 'Zoom out', () => middle(1 / STEP)),
    share,
    iconButton('plus', 'Zoom in', () => middle(STEP)),
    iconButton('fit', 'Show everything', () => see(whole(), true)),
  );
  function see(to, smooth = false) {
    if (to.scale < least && to.scale < cam.scale) return; // as far out as it goes
    cam = to;
    world.style.transform = `translate(${cam.x}px, ${cam.y}px) scale(${cam.scale})`;
    let dots = 24 * cam.scale;
    while (dots < 9) dots *= 2; // as on the board: far away, only every second dot
    stage.style.backgroundSize = `${dots}px ${dots}px`;
    stage.style.backgroundPosition = `${cam.x}px ${cam.y}px`;
    share.textContent = `${Math.round(cam.scale * 100)}%`;
    shown?.(cam, smooth);
  }
  const middle = (by) => see(zoomAt(cam, by, stage.clientWidth / 2, stage.clientHeight / 2), true);
  const move = (dx, dy, smooth) => see({ ...cam, x: cam.x + dx, y: cam.y + dy }, smooth);
  const spot = (e) => {
    const r = stage.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  const letGo = () => {
    hold = null;
    stage.classList.remove('roaming');
    return true;
  };
  const twice = makeTwice((at) => see(zoomAt(cam, 1 / cam.scale, at.x, at.y), true));

  const pinch = wirePinch({
    stage,
    can,
    camera: () => cam,
    see: (c) => {
      see(c);
    },
    letGo,
    turned: (e, at) => wheel.turn(e, at),
    ...(playing ? { playing } : {}),
  });
  const wheel = makeWheel({
    stage,
    can,
    zoom: (by, x, y) => see(zoomAt(cam, by, x, y)),
    move: (dx, dy) => move(dx, dy),
  });
  const grab = (e) => {
    hold.moved = slid = true;
    stage.setPointerCapture(e.pointerId);
    stage.classList.add('roaming');
  };
  wireHand(stage, can, (e) => {
    if (pinch.on()) return;
    wheel.stop();
    hold = { id: e.pointerId, x: e.clientX, y: e.clientY, from: [e.clientX, e.clientY], middle: true };
    grab(e);
    twice.down(spot(e), e.isTrusted);
  });
  stage.addEventListener('pointerdown', (e) => {
    wheel.stop();
    if (e.isPrimary) slid = false;
    if (e.button || hold || pinch.on() || !can() || !takes(e)) return;
    hold = { id: e.pointerId, x: e.clientX, y: e.clientY, from: [e.clientX, e.clientY] };
  });
  stage.addEventListener('pointermove', (e) => {
    if (hold?.id !== e.pointerId || pinch.on()) return;
    const far = [e.clientX - hold.from[0], e.clientY - hold.from[1]];
    if (hold.middle) twice.moved(...far);
    if (!hold.moved) {
      if (!e.buttons) return void letGo(); // it was let go of outside
      if (Math.hypot(...far) < SLIP) return;
      grab(e);
    }
    const { x, y } = hold;
    hold.x = e.clientX;
    hold.y = e.clientY;
    move(e.clientX - x, e.clientY - y);
  });
  for (const type of ['pointerup', 'pointercancel'])
    stage.addEventListener(type, (e) => {
      if (hold?.id !== e.pointerId) return;
      if (hold.middle && type === 'pointerup') twice.up();
      letGo();
    });
  stage.addEventListener(
    'click',
    (e) => {
      if (!slid || !e.detail) return; // Enter on a button is a click with no press
      slid = false;
      e.preventDefault();
      e.stopPropagation();
    },
    true,
  );
  stage.addEventListener(
    'wheel',
    (e) => {
      if (!can()) return;
      const at = spot(e);
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault();
        return see(zoomAt(cam, Math.exp(-e.deltaY * (e.deltaMode ? 0.05 : 0.01)), at.x, at.y));
      }
      if (wheel.turn(e, at, (d) => scrollsIn(e.target, stage, d))) e.preventDefault();
    },
    { passive: false },
  );
  /** arrows: whether they move the view too. */
  function key(e, arrows = false) {
    if (!can()) return false;
    const way = arrows && { ArrowLeft: [1, 0], ArrowRight: [-1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }[e.key];
    if (way) move(way[0] * ARROW, way[1] * ARROW, true);
    else if (e.key === '0') see(whole(), true);
    else if (e.key === '+' || e.key === '=') middle(STEP);
    else if (e.key === '-') middle(1 / STEP);
    else return false;
    return true;
  }
  return { bar, cam: () => cam, see, middle, key, stop: () => wheel.stop() };
}
