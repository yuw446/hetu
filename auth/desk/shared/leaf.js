// A leaf of a card: how it's used (howto.js), or its chat (talks.js). It lies beside the card but in the card's own element, where desk.js
// puts it (seatLeaf), so it's dragged, glides, fades and zooms with the card, and stays open while the card is used.

import { fadeAway } from './fading.js';
import { showWindow } from './typing.js';
import { inShape, onShift } from './ratio.js';

/** Its usual width and the space between it and its card, in the board's own units. As in desk.css. */
export const LEAF = { w: 360, gap: 24 };
const READS = 0.6,
  WELL = 0.8,
  EDGE = 12; // the least zoom its words are readable at, and the one it goes to from further out
const meet = (a, b) => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
const boxAt = (card, w, h, side) => ({
  x: side === 'left' ? card.x - LEAF.gap - w : card.x + card.w + LEAF.gap,
  y: card.y,
  w,
  h,
});
const seenIn = (b, cam, { width, height }) =>
  b.x * cam.scale + cam.x >= 0 &&
  b.y * cam.scale + cam.y >= 0 &&
  (b.x + b.w) * cam.scale + cam.x <= width &&
  (b.y + b.h) * cam.scale + cam.y <= height;
/** The side of its card it goes to: where no other card is, and then where it's in view. On the right when that's all the same. h: how high it is, w: how wide. */
export function sideOf(card, h, others, cam, view, w = LEAF.w) {
  const worth = (side) => {
    const b = boxAt(card, w, h, side);
    return (others.some((o) => !meet(o, card) && meet(o, b)) ? 0 : 2) + (seenIn(b, cam, view) ? 1 : 0);
  };
  return worth('left') > worth('right') ? 'left' : 'right';
}
/** The view it can be read in, or null when this one will do. The board moves no further than it must: for the how-to first, from its top, and for its card where both fit. */
export function viewOf(card, h, side, cam, view, w = LEAF.w) {
  const leaf = boxAt(card, w, h, side),
    small = cam.scale < READS,
    scale = small ? WELL : cam.scale;
  if (!small && seenIn(leaf, cam, view)) return null;
  const still = (c, from, size) => {
    const mid = from + size / 2;
    return mid * cam.scale + c - mid * scale;
  }; // zoomed in about the card
  const into = (c, from, size, room) =>
    size * scale + 2 * EDGE > room
      ? EDGE - from * scale
      : Math.max(EDGE - from * scale, Math.min(room - EDGE - (from + size) * scale, c));
  const along = (c, a, aSize, b, bSize, room) => {
    const from = Math.min(a, b),
      size = Math.max(a + aSize, b + bSize) - from;
    return size * scale + 2 * EDGE <= room ? into(c, from, size, room) : into(c, a, aSize, room);
  };
  return {
    scale,
    x: along(still(cam.x, card.x, card.w), leaf.x, leaf.w, card.x, card.w, view.width),
    y: along(still(cam.y, card.y, card.h), leaf.y, leaf.h, card.y, card.h, view.height),
  };
}

/** How high something beside a card is when it opens: as the card, but never lower than least or higher than most. The code editor goes by it too (codecard.js). */
export const tallAs = (card, least, most) => Math.max(Math.min(least, most), Math.min(card, most));
const LOW = 320; // high enough to use, beside a small card
/**
 * As it opens: as high as its card, so their tops and bottoms are level. Beside a small card it's at most LOW, and no higher than what's in it. room: the height
 * there is on screen; scale: the board's zoom. A size they gave it by its corner comes first, and this is then its usual size.
 */
export function fitLeaf(root, card, scale, room) {
  const most = Math.max(240, Math.floor(room / (scale < READS ? WELL : scale))),
    hers = root.classList.contains('sized');
  root.style.setProperty('--room', `${most}px`);
  root.classList.remove('sized');
  const own = root.offsetHeight;
  root.classList.toggle('sized', hers);
  root.style.setProperty('--card-h', `${tallAs(card.h, Math.min(LOW, own), most)}px`);
  root.classList.add('fitted');
}

/**
 * Its corner, at the side away from its card. Its size is in the board's units, each kind has its own, and how small and large it gets is in desk.css. Until
 * they pull it up or down it's as high as its card was when it opened (fitLeaf). --room, which the desk gives it as it opens, holds it to what fits in view; pulling the corner lets go of that.
 */
function leafGrip({ el, root, kind }) {
  const give = (size) => {
    if (size) root.style.setProperty('--leaf-w', `${size[0]}px`);
    else root.style.removeProperty('--leaf-w');
    if (size?.[1]) root.style.setProperty('--leaf-h', `${size[1]}px`);
    else root.style.removeProperty('--leaf-h');
    root.classList.toggle('sized', !!size?.[1]);
  };
  give(sizeOf(kind));
  const away = () => (root.dataset.side === 'left' || root.closest('.pane.focused') ? -1 : 1);
  return sizeGrip({
    el,
    kind,
    what: 'this panel',
    class: 'leaf-grip',
    loose: true,
    now: () => [root.offsetWidth, root.offsetHeight],
    reach: () => {
      const zoom = root.getBoundingClientRect().width / root.offsetWidth || 1;
      return [away() / zoom, 1 / zoom];
    },
    show: (size, tall) => {
      if (tall) root.style.removeProperty('--room');
      give(size);
    },
  });
}

/** The leaf itself. kind: its class; title: what's in its heading; label: its whole name for screen readers; head: buttons there, before the cross.
 *  closed(refocus): it was put away. unsaved(): what closing it would lose, as mayClose takes it, or null. Answers { root, close, leave, unsaved }. */
export function makeLeaf({ el, iconButton }, { kind, title, label, head = [], closed, unsaved = () => null }, ...kids) {
  let shut = false,
    asking = null;
  const end = (refocus) => {
    if (shut) return false;
    const left = !!unsaved();
    shut = true;
    stop();
    closed(refocus);
    return left;
  };
  /** Asks about what isn't saved. Answers whether it may go. */
  const leave = () =>
    (asking ||= mayClose({ el, iconButton }, unsaved()).finally(() => {
      asking = null;
    }));
  // Without refocus its card is gone or the board is another one, so it doesn't ask, and answers whether something isn't saved.
  const close = (refocus = true) => {
    if (!refocus || !unsaved()) return end(refocus);
    return leave().then((ok) => {
      if (ok) end(true);
    });
  };
  const stop = holdPage(() => !!unsaved());
  const root = el(
    'aside',
    { class: `leaf ${kind}`, role: 'dialog', 'aria-label': label },
    el(
      'header',
      { class: 'leaf-bar' },
      title,
      head,
      iconButton('close', 'Close', () => close()),
    ),
    ...kids,
  );
  root.append(leafGrip({ el, root, kind }));
  // Its keys are its own: Delete and the letters mean something else on the board.
  root.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      close();
    }
    e.stopPropagation();
  });
  return { root, close, leave, unsaved };
}

// ---------- closing something with changes in it that aren't saved: a leaf, a window (window.js), a popup or the code editor (editor.js) ----------
/**
 * The question, over everything. title and text: what's asked and what happens without saving. save: the word on its button. Closing the question goes back to
 * what was open. Answers 'save', 'leave' or ''.
 */
export function askUnsaved({ el, iconButton }, { title, text, save = 'Save' }) {
  return new Promise((done) => {
    const before = document.activeElement;
    let answer = '';
    const say = (what) => () => {
      answer = what;
      dialog.close();
    };
    const yes = el('button', { type: 'button', class: 'card-go', onclick: say('save') }, save);
    const dialog = el(
      'dialog',
      {
        class: 'connect prefs sure',
        role: 'alertdialog',
        'aria-labelledby': 'unsaved-title',
        'aria-describedby': 'unsaved-text',
      },
      el(
        'div',
        { class: 'connect-body' },
        el('header', {}, el('h2', { id: 'unsaved-title' }, title), iconButton('close', 'Go back', say(''))),
        el('p', { id: 'unsaved-text' }, text),
        el(
          'div',
          { class: 'sure-go' },
          el('button', { type: 'button', class: 'plain', onclick: say('leave') }, 'Close without saving'),
          yes,
        ),
      ),
    );
    dialog.addEventListener('keydown', (e) => e.stopPropagation());
    dialog.addEventListener('close', () => {
      fadeAway(dialog);
      if (before?.isConnected) before.focus({ preventScroll: true });
      done(answer);
    });
    document.body.append(dialog);
    showWindow(dialog);
    yes.focus();
  });
}
/** Whether something may close now. what: null, or askUnsaved's words with go(), which saves and answers whether it may close after that, and drop(), for closing without. */
export async function mayClose(h, what) {
  if (!what) return true;
  const answer = await askUnsaved(h, what);
  if (answer === 'leave') what.drop?.();
  return answer === 'save' ? (await what.go()) === true : answer === 'leave';
}
/** The browser asks before the page goes, while lost() says so. Answers how to stop that. */
export function holdPage(lost) {
  const ask = (e) => {
    if (lost()) e.preventDefault();
  };
  addEventListener('beforeunload', ask);
  return () => removeEventListener('beforeunload', ask);
}
/** A popup that asks before it closes with something unsaved in it. unsaved(): as above. Answers what its cross calls; Escape and a press beside it do the same. */
export function guardDialog(h, dialog, unsaved) {
  let asking = false,
    pressed = null;
  const leave = async () => {
    if (asking || !dialog.open) return;
    asking = true;
    try {
      if (await mayClose(h, unsaved())) dialog.close();
    } finally {
      asking = false;
    }
  };
  dialog.addEventListener('pointerdown', (e) => {
    pressed = e.target;
  });
  dialog.addEventListener('click', (e) => {
    if (e.target === dialog && pressed === dialog) leave();
  });
  // Escape comes as a key first. A browser lets only the first of two be held back as "cancel", which is how a phone's Back comes.
  dialog.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !e.defaultPrevented && !e.isComposing && unsaved()) {
      e.preventDefault();
      leave();
    }
  });
  dialog.addEventListener('cancel', (e) => {
    if (e.target === dialog && unsaved()) {
      e.preventDefault();
      leave();
    }
  });
  dialog.addEventListener(
    'close',
    holdPage(() => !!unsaved()),
  );
  return leave;
}

// ---------- the corner that something is resized from: a leaf, and the windows (window.js). Its size is kept on this device. ----------
const SIZES = 'hetu-desk:windows',
  STEP = 24,
  TWICE = 350,
  MEANT = 8;
const ARROWS = { ArrowRight: [STEP, 0], ArrowLeft: [-STEP, 0], ArrowDown: [0, STEP], ArrowUp: [0, -STEP] };
const good = (n) => Number.isFinite(n) && n > 0;

/** The sizes they gave things on this device: { kind: [width, height] }. A height of null: as high as what's in it. */
const sizes = () => {
  try {
    const had = JSON.parse(localStorage.getItem(SIZES));
    return had && typeof had === 'object' ? had : {};
  } catch {
    return {};
  }
};
const keepSize = (kind, size) => {
  try {
    localStorage.setItem(SIZES, JSON.stringify({ ...sizes(), [kind]: size }));
  } catch {}
};
export function sizeOf(kind) {
  const had = sizes()[kind];
  return Array.isArray(had) && had.length === 2 && good(had[0]) && (had[1] === null || good(had[1])) ? had : null;
}

/**
 * By hand or with the arrow keys; pressed twice, or with Enter, it gives back the usual size.
 * kind: what its size is kept as. what: its name in a sentence. now(): [width, height] as it is. show(size, tall): give it one, or the usual one for null; tall: they're
 * changing its height too. reach(): how much [wider, higher] it gets for each pixel to the right and down. loose: its height is its own until they pull it up or down.
 * edge: it's pulled one way only. A corner keeps the shape it had while Shift is down.
 * done(): it was let go, or a key gave it its size, and that's kept.
 * kept: where its size is kept, { get(), put(size or undefined) }: on this device, unless it belongs to something that's saved.
 */
export function sizeGrip({
  el,
  kind,
  what,
  class: name,
  now,
  show,
  reach,
  loose = false,
  edge = false,
  done = () => {},
  kept = { get: () => sizeOf(kind), put: (size) => keepSize(kind, size) },
}) {
  let from = null,
    tapped = -Infinity;
  const start = () => ({ size: now(), high: kept.get()?.[1] ?? null, by: reach(), tall: !loose });
  const pull = (s, dx, dy) => {
    const to = [s.size[0] + dx * s.by[0], s.size[1] + dy * s.by[1]];
    if (!s.inShape) return show([to[0], s.tall ? to[1] : s.high], s.tall);
    const like = inShape(s.size, to);
    show(like, true);
    // The styles say how small and large it gets. Where they stopped one side, the other goes no further either.
    const got = now(),
      times = got.map((v, i) => v / s.size[i]);
    if (got.every((v, i) => Math.abs(v - like[i]) <= 1)) return;
    const t = got.some((v, i) => v < like[i] - 1) ? Math.min(...times) : Math.max(...times);
    show(
      s.size.map((v) => v * t),
      true,
    );
  };
  const keep = (s) => {
    const [w, h] = now();
    kept.put([w, s.tall || s.inShape ? h : s.high]);
    done();
  };
  const usual = () => {
    show(null, false);
    kept.put(undefined);
    done();
  };
  const end = (e) => {
    if (e.pointerId !== from?.id) return;
    const was = from;
    from = null;
    was.deaf?.();
    if (was.moved) {
      tapped = -Infinity;
      return keep(was);
    }
    if (e.type !== 'pointerup') return;
    if (e.timeStamp - tapped < TWICE) {
      tapped = -Infinity;
      usual();
    } else tapped = e.timeStamp;
  };
  return el('button', {
    type: 'button',
    class: name,
    'aria-label': `Resize ${what} with the arrow keys, or press Enter for its usual size`,
    title: edge
      ? 'Drag to resize, double-click for the usual size'
      : 'Drag to resize, with Shift to keep its shape. Double-click for the usual size',
    onmousedown: (e) => {
      if (e.shiftKey) e.preventDefault(); // or the browser selects the words up to here
    },
    onpointerdown: (e) => {
      if (e.button !== 0 || from) return;
      e.currentTarget.setPointerCapture(e.pointerId);
      from = { id: e.pointerId, x: e.clientX, y: e.clientY, moved: false, inShape: false, last: [0, 0], ...start() };
      if (edge) return;
      const mine = from;
      mine.deaf = onShift((on) => {
        mine.inShape = on;
        if (mine.moved) pull(mine, ...mine.last);
      });
    },
    onpointermove: (e) => {
      if (e.pointerId !== from?.id) return;
      const dx = e.clientX - from.x,
        dy = e.clientY - from.y;
      if (!from.moved && Math.hypot(dx, dy) < 3) return;
      from.moved = true;
      from.tall ||= Math.abs(dy) >= MEANT;
      from.inShape = !edge && e.shiftKey;
      from.last = [dx, dy];
      pull(from, dx, dy);
    },
    onpointerup: end,
    onpointercancel: end,
    onlostpointercapture: end,
    onclick: (e) => {
      if (e.detail === 0) usual();
    }, // Enter, or a screen reader's press
    onkeydown: (e) => {
      const by = ARROWS[e.key];
      if (!by) return;
      e.preventDefault();
      const s = start();
      s.by = s.by.map(Math.sign);
      s.tall ||= !!by[1];
      pull(s, ...by);
      keep(s);
    },
  });
}
