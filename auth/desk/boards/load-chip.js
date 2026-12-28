// The readout of the board's performance (boardload.js): frames, load and memory in a row or under each other. It lies anywhere on the board (shared/floats.js),
// fades back until it's pointed at or touched, and opens the panel, which comes beside it. Where it is and which way it stands is kept on this device.
import { lights, makeFloat } from '../shared/floats.js';

const TALL = 'hetu-desk:load-tall',
  PLACE = 'hetu-desk:load-place';
// The agents' tasks, the buttons that stand on the board, and the bars that come at its bottom: on a narrow board one of a pressed card stands right where this starts.
const AVOID = '.doing-bar:not(.fading), .picked, .starts-bar, .zoom, .add, .hold-keys, .board-set, .goes, .trail, .who';
const DOCK = 52, // --dock
  GAP = 8,
  LEAST = 320; // px a panel over or under it needs, or else it goes beside it

/**
 * Where the panel goes: over or under the readout, where there's more room, or beside it when both are low. box, room: as floats.js has them; w: how wide the
 * panel is. Answers { x, y, up, most }: up says that y is its bottom, and most is how high it may be.
 */
export function panelSpot(box, room, w) {
  const over = box.y - GAP - room.top,
    under = room.bottom - box.y - box.h - GAP,
    right = box.x + box.w / 2 > (room.left + room.right) / 2,
    x = Math.max(room.left, Math.min(right ? box.x + box.w - w : box.x, room.right - w)),
    aside = right ? box.x - GAP - w : box.x + box.w + GAP;
  if (Math.max(over, under) < LEAST && aside >= room.left && aside + w <= room.right) {
    const up = over > under;
    return up
      ? { x: aside, y: box.y + box.h, up, most: box.y + box.h - room.top }
      : { x: aside, y: box.y, up, most: room.bottom - box.y };
  }
  return over >= under
    ? { x, y: box.y - GAP, up: true, most: over }
    : { x, y: box.y + box.h + GAP, up: false, most: under };
}

/** figures: the three <b> of frames, load and memory. tells: this browser tells what scripts hold. Answers { root, see: its button, place(), beside(panel) }. */
export function makeLoadChip({ el, icon, iconButton }, { figures: [fps, load, mem], tells, press }) {
  let tall = false,
    panel = null;
  try {
    tall = localStorage.getItem(TALL) === '1';
  } catch {}
  const words = 'Performance of this board';
  const see = el(
    'button',
    {
      type: 'button',
      class: 'load-see',
      'aria-expanded': 'false',
      'aria-haspopup': 'dialog',
      'aria-label': `${words}. The arrow keys move it`,
      title: `${words}. Drag to move it`,
      onclick: () => press(),
    },
    icon('pulse'),
    el('span', {}, fps, el('i', {}, 'fps')),
    el('span', {}, load, el('i', {}, 'load')),
    el('span', {}, mem, el('i', { class: tells ? 'load-tall' : '' }, tells ? 'memory' : 'canvases')),
  );
  const turn = iconButton('quarter', 'Stack the figures', () => stand(!tall), { class: 'icon load-turn' });
  const root = el('div', { class: 'load-chip', role: 'group', 'aria-label': words, hidden: true }, see, turn);
  lights(root);
  const float = makeFloat({
    root,
    stages: ['.stage', '.deck'].map((s) => document.querySelector(s)), // a phone has the second
    key: PLACE,
    avoid: AVOID,
    // At the bottom left: over undo and zoom, or on a phone, which has neither, in line with the + button.
    home: ({ h }) => ({
      right: false,
      bottom: true,
      dx: 0,
      dy: document.body.classList.contains('phone') ? Math.max(0, (DOCK - h) / 2) : DOCK + GAP,
    }),
    moved: seat,
  });
  function seat(box, room) {
    if (!panel || panel.hidden) return;
    const s = panelSpot(box, room, panel.offsetWidth);
    Object.assign(panel.style, {
      left: `${Math.round(s.x)}px`,
      right: 'auto',
      top: s.up ? 'auto' : `${Math.round(s.y)}px`,
      bottom: s.up ? `${Math.round(window.innerHeight - s.y)}px` : 'auto',
      maxHeight: `${Math.round(s.most)}px`,
    });
  }
  function show() {
    root.classList.toggle('tall', tall);
    const says = tall ? 'Put the figures in a row' : 'Stack the figures';
    turn.title = says;
    turn.setAttribute('aria-label', says);
  }
  function stand(up) {
    tall = up;
    try {
      localStorage.setItem(TALL, tall ? '1' : '0');
    } catch {}
    show();
    float.place();
    // The figures come in again where they are now, at the pace of everything else.
    for (const n of see.children) {
      n.style.animation = 'none';
      void n.offsetWidth;
      n.style.animation = 'came var(--fade)';
    }
  }
  show();
  return {
    root,
    see,
    place: () => float.place(),
    /** Put its panel beside it. With the readout off, the panel has its usual place. */
    beside(p) {
      panel = p;
      const now = float.at();
      if (now && !root.hidden) seat(now.box, now.room);
      else Object.assign(p.style, { left: '', right: '', top: '', bottom: '', maxHeight: '' });
    },
  };
}
