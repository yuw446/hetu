// The code editor as a card on the board: beside the card whose code it is, moved by its bar and resized from its corner like
// any other. It isn't one of the board's cards, though: it's nobody's but this browser's, and gone when it's closed, so it's
// never saved, plugged, folded or counted. On the phone, which has no board to put it on, it takes the lower part of the screen.
import { GRID, snap } from '../boards/space.js';
import { tallAs } from '../shared/leaf.js';
import { inShape, landInShape } from '../shared/ratio.js';

const CODE = 'hetu-desk:code-card',
  MOST = 40; // how big it was, and where it was put beside each card
const W = 26 * GRID,
  H = 22 * GRID, // what it was before it opened as high as its card
  LOW = 16 * GRID,
  BARS = 156; // the buttons over and under the board, and some air
export const MIN = { w: 18 * GRID, h: 11 * GRID };
const LEAST = 0.8; // the smallest zoom that code still reads well at

const clash = (a, b) =>
  a.x < b.x + b.w + GRID && a.x + a.w + GRID > b.x && a.y < b.y + b.h + GRID && a.y + a.h + GRID > b.y;
/** Where it goes: beside its card where nothing is in the way, or else on its right, over what's there. leaf: what's open beside the card already, such as its chat, which it covers last. */
export function besideOf(card, { w, h }, others, leaf = null) {
  const right = snap(card.x + card.w + GRID),
    y = snap(card.y);
  const spots = [
    [right, y],
    [snap(card.x - w - GRID), y],
    [snap(card.x), snap(card.y + card.h + GRID)],
    [snap(card.x), snap(card.y - h - GRID)],
  ].map(([x, at]) => ({ x, y: at, w, h }));
  const clear = leaf ? spots.filter((s) => !clash(s, leaf)) : spots;
  return clear.find((s) => !others.some((o) => clash(s, o))) || clear[0] || spots[0];
}
/** The view that shows both, when they aren't in it yet. Where they don't fit at a size that reads well, the code comes first. */
export function viewOfBoth(card, code, cam, { width, height }) {
  const EDGE = 12,
    shown = (b) =>
      b.x * cam.scale + cam.x >= EDGE &&
      b.y * cam.scale + cam.y >= EDGE &&
      (b.x + b.w) * cam.scale + cam.x <= width - EDGE &&
      (b.y + b.h) * cam.scale + cam.y <= height - EDGE; // room for its ports
  if (cam.scale >= LEAST && shown(card) && shown(code)) return null;
  const x0 = Math.min(card.x, code.x),
    y0 = Math.min(card.y, code.y),
    x1 = Math.max(card.x + card.w, code.x + code.w),
    y1 = Math.max(card.y + card.h, code.y + code.h);
  const fits = Math.min((width - 2 * GRID) / (x1 - x0), (height - 2 * GRID) / (y1 - y0)),
    scale = Math.max(LEAST, Math.min(1, fits));
  const along = (from, to, first, size, room) =>
    (to - from) * scale + 2 * GRID <= room
      ? (room - (to - from) * scale) / 2 - from * scale
      : Math.max(
          GRID - first * scale,
          Math.min(room - GRID - (first + size) * scale, (room - (to - from) * scale) / 2 - from * scale),
        );
  return { scale, x: along(x0, x1, code.x, code.w, width), y: along(y0, y1, code.y, code.h, height) };
}

/**
 * h: the desk's helpers. board: what the desk gives of its board: phone(), stage, world, camera(), look(camera), top() (the next
 * place on top), drag, cardBox(id), cardNode(id), others() (the boxes of the cards that stand on it), leaf(id) (the box of the how-to or chat open beside a card, or null), fill() and unfill(). Without fill() it
 * can't fill the window. The rest is for another thing beside a card (devtools.js): where its place is kept, its first size and the
 * smallest, the lowest it opens (low), what marks its card, and which button on the card's bar opens it (act).
 */
export function makeCodeCard(
  { icon, iconButton, el, setIcon },
  board,
  { key: KEPT = CODE, size: first = [W, H], least: small = MIN, low = LOW, marks = 'coded', act = 'code' } = {},
) {
  let it = null; // { id, root, box, full }
  const kept = (() => {
    try {
      return JSON.parse(localStorage.getItem(KEPT)) || {};
    } catch {
      return {};
    }
  })();
  function keep() {
    const card = board.cardBox(it.id);
    kept.size = [it.box.w, it.tall ? it.box.h : null];
    // The latest last, so the oldest go first.
    if (card && it.moved) {
      const at = Object.entries(kept.at || {}).filter(([id]) => id !== it.id);
      kept.at = Object.fromEntries([...at, [it.id, [it.box.x - card.x, it.box.y - card.y]]].slice(-MOST));
    }
    try {
      localStorage.setItem(KEPT, JSON.stringify(kept));
    } catch {}
  }
  function place(box = it.box) {
    const s = it.root.style;
    if (board.phone()) {
      for (const k of ['left', 'top', 'width', 'height', 'zIndex']) s[k] = '';
      return;
    }
    Object.assign(s, { left: `${box.x}px`, top: `${box.y}px`, width: `${box.w}px`, height: `${box.h}px` });
  }
  const settle = () => {
    const { root } = it;
    root.classList.add('settling');
    place();
    setTimeout(() => root.classList.remove('settling'), 260);
  };
  const lift = () => {
    if (it && !board.phone()) it.root.style.zIndex = String(board.top());
  };
  function seat() {
    const card = board.cardBox(it.id),
      [w, h] = kept.size || [first[0], null],
      most = Math.floor((board.stage.getBoundingClientRect().height - BARS) / LEAST / GRID) * GRID;
    it.tall = !!h && h !== first[1]; // they pulled it up or down. A height kept as the first one was never theirs.
    const size = {
        w: Math.max(small.w, w),
        h: it.box?.h || (it.tall ? Math.max(small.h, h) : tallAs(card.h, low, Math.max(small.h, most))),
      },
      off = kept.at?.[it.id];
    it.moved = !!off;
    it.box = off
      ? { x: card.x + off[0], y: card.y + off[1], ...size }
      : besideOf(card, size, board.others(), board.leaf(it.id));
  }
  /** Put it where it belongs: on the board, or over the phone's lower part. Called again when the window becomes one or the other. */
  function home() {
    if (!it) return;
    const phone = board.phone(),
      to = phone ? document.body : board.world;
    it.root.classList.toggle('pane', !phone);
    if (it.root.parentNode !== to) to.append(it.root);
    if (!phone && !it.box) seat();
    place();
    lift();
    mark();
  }
  /** The card whose code it is, told by its edge and by the button that opened it. */
  function mark() {
    const show = (n, on) => {
      n.classList.toggle(marks, on);
      n.querySelector(`:scope > .pane-bar [data-act="${act}"]`)?.setAttribute('aria-expanded', String(on));
    };
    for (const n of document.querySelectorAll(`.pane.${marks}`)) show(n, false);
    const node = it && board.cardNode(it.id);
    if (node) show(node, true);
  }
  function open(id, root) {
    if (it) close();
    const wide =
      board.fill &&
      iconButton('expand', 'Fill the window', () => (it.full ? board.unfill() : board.fill()), { 'data-act': 'focus' });
    if (wide) root.querySelector('.tools').prepend(wide);
    root.style.setProperty('--accent', board.accent(id));
    root.append(el('div', { class: 'grip', 'aria-hidden': 'true' }));
    it = { id, root, box: null, full: false, moved: false, tall: false, wide };
    home();
    if (board.phone()) return;
    const cam = viewOfBoth(board.cardBox(id), it.box, board.camera(), board.stage.getBoundingClientRect());
    if (cam) board.look(cam);
  }
  function close() {
    if (!it) return;
    if (it.full) board.unfill();
    it = null;
    mark();
  }
  /** A press on it: its bar moves it, its corner resizes it. */
  function press(e) {
    if (!it?.root.contains(e.target)) return;
    lift();
    const { box } = it,
      from = { ...box },
      { scale } = board.camera(),
      mine = it,
      grip = e.target.closest('.grip');
    if (!grip && !e.target.closest('.pane-bar')) return;
    const was = [from.w, from.h],
      least = [small.w, small.h];
    let moved = false,
      inIts = false, // shape: Shift is down
      pulled = it.tall;
    if (!grip) it.root.classList.add('lifted');
    board.drag(
      e,
      (dx, dy, shift) => {
        if (it !== mine || (!moved && Math.hypot(dx, dy) < 3)) return;
        moved = true;
        if (grip) {
          inIts = !!shift;
          pulled ||= Math.abs(dy) >= 8;
          it.tall = pulled || inIts;
          const to = [from.w + dx / scale, from.h + dy / scale];
          [box.w, box.h] = inIts ? inShape(was, to, least) : to.map((v, i) => Math.max(least[i], v));
          if (!it.tall) box.h = from.h;
        } else {
          box.x = from.x + dx / scale;
          box.y = from.y + dy / scale;
        }
        place();
      },
      () => {
        mine.root.classList.remove('lifted');
        if (it !== mine || !moved) return;
        if (inIts) [box.w, box.h] = landInShape(was, [box.w, box.h], least, snap);
        else for (const k of ['x', 'y', 'w', ...(it.tall ? ['h'] : [])]) box[k] = snap(box[k]);
        if (!grip) it.moved = true;
        settle();
        keep();
      },
      { shape: !!grip },
    );
  }
  /** Over the whole board, or back in its place. */
  function fill(on) {
    if (!it) return;
    it.full = on;
    it.root.classList.toggle('focused', on);
    setIcon(it.wide, on ? 'shrink' : 'expand', on ? 'Back to the board' : 'Fill the window');
    if (on) {
      const r = board.stage.getBoundingClientRect();
      lift();
      if (!board.calm()) it.root.classList.add('settling');
      place({ x: 8, y: 8, w: r.width - 16, h: r.height - 16 });
    } else if (board.calm()) place();
    else settle();
    if (board.calm()) board.fadeIn(it.root);
  }
  /** The cards were tidied up: it goes beside its own again. */
  function reseat() {
    if (!it?.box) return;
    if (kept.at) delete kept.at[it.id];
    seat();
    place();
    keep();
  }
  return {
    open,
    close,
    press,
    home,
    fill,
    reseat,
    mark,
    box: () => (it && !board.phone() && !it.full ? it.box : null),
  };
}
