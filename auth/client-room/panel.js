// What the room's slabs look like (slab.js): the panel with boards, cards and new cards, a card's menu, the keys, and the pill at the bottom.
// Everything has its fixed place: what isn't there, or can't be done now, leaves its place empty or dimmed.
import { ICONS } from './icons.js';
import { FAINT, GLOW, INK, LINE, SOFT } from './slab.js';

const BACK = '#14130ff7',
  TILE = '#1d1c17',
  LIT = '#2a2822',
  PAD = 24;
export const PANEL = [1120, 640];

// ---------- the panel ----------
export const TABS = [
  { id: 'boards', name: 'Boards', icon: ICONS.board, across: 4, down: 2 },
  { id: 'cards', name: 'Cards here', icon: ICONS.stack, across: 4, down: 6 },
  { id: 'add', name: 'Add a card', icon: ICONS.plus, across: 3, down: 6 },
];
const GRID = { x: PAD, y: 148, w: PANEL[0] - 2 * PAD, h: 424, gap: 12 };
export const holds = (tab) => tab.across * tab.down;

/** A board's cards, small, each in its colour. */
function map({ g, box }, b, x, y, w, h) {
  if (!b.cards.length) return;
  const x0 = Math.min(...b.cards.map((c) => c[0])),
    y0 = Math.min(...b.cards.map((c) => c[1])),
    W = Math.max(...b.cards.map((c) => c[0] + c[2])) - x0,
    H = Math.max(...b.cards.map((c) => c[1] + c[3])) - y0,
    k = Math.min(w / W, h / H, 0.2),
    ox = x + (w - W * k) / 2,
    oy = y + (h - H * k) / 2;
  for (const [cx, cy, cw, ch, colour] of b.cards) {
    const at = [ox + (cx - x0) * k, oy + (cy - y0) * k, Math.max(3, cw * k - 1.5), Math.max(3, ch * k - 1.5), 2];
    box(...at, '#100f0c');
    g.globalAlpha = 0.42;
    box(...at, colour || '#8a8474');
    g.globalAlpha = 1;
  }
}

/** s: { tab, words, items, page, picked, counts, look, back, on, cords, moved, busy }, as reach.js keeps it. */
export function drawPanel(p, spot, s) {
  const { g, box, text, icon } = p,
    [W, H] = PANEL;
  box(0.5, 0.5, W - 1, H - 1, 20, BACK, LINE);
  // What you type finds things.
  box(PAD, PAD, 560, 44, 10, '#0c0b09', LINE);
  icon(ICONS.search, PAD + 24, PAD + 22, { size: 18, colour: SOFT });
  const tab = TABS.find((t) => t.id === s.tab),
    looksFor = { boards: 'Type to find a board', cards: 'Type to find a card here', add: 'Type to find a card to add' }[
      s.tab
    ],
    wide = text(s.words || looksFor, PAD + 46, PAD + 22, { size: 16, colour: s.words ? INK : FAINT, width: 490 });
  box(PAD + 46 + (s.words ? wide + 2 : -3), PAD + 12, 1.5, 20, 0, GLOW);
  // The room's own buttons, each always in one place.
  const buttons = [
    ['back', ICONS.back, s.back ? `Back to ${s.back}` : 'Nothing to go back to', !s.back],
    ['on', ICONS.into, s.on ? `Forward to ${s.on}` : 'Nothing to go forward to', !s.on],
    null,
    ['undo', ICONS.undo, s.look?.undo || 'Nothing to undo', !s.look?.undo],
    ['redo', ICONS.redo, s.look?.redo || 'Nothing to redo', !s.look?.redo],
    null,
    ['cords', ICONS.cord, s.cords ? 'Hide the cords' : 'Show all cords', false, s.cords],
    ['tidy', ICONS.tidy, 'Put every card back in its place, and you in the middle', false],
    ['keys', ICONS.keyboard, 'What the keys do', false],
  ];
  let x = W - PAD;
  for (const b of buttons.toReversed()) {
    if (!b) {
      x -= 14;
      continue;
    }
    const [does, d, says, off, held] = b;
    x -= 44;
    const lit = spot({ x, y: PAD, w: 44, h: 44, does, says });
    if (lit || held) box(x, PAD, 44, 44, 10, held ? '#3a2a1c' : LIT);
    icon(d, x + 22, PAD + 22, { colour: off ? '#4b483f' : held ? GLOW : INK });
    x -= 2;
  }
  // The three lists.
  x = PAD;
  for (const t of TABS) {
    const on = t.id === s.tab,
      w = 170,
      lit = spot({ x, y: 88, w, h: 40, does: `tab:${t.id}`, says: `${t.name} (Tab goes to the next)` });
    if (on || lit) box(x, 88, w, 40, 10, on ? LIT : TILE);
    icon(t.icon, x + 22, 108, { size: 18, colour: on ? GLOW : SOFT });
    text(t.name, x + 42, 108, { size: 15, weight: 500, colour: on ? INK : SOFT });
    const n = s.counts[t.id];
    if (n !== null) text(n, x + w - 14, 108, { size: 13, colour: FAINT, align: 'right' });
    x += w + 8;
  }
  // What's in the open one.
  const n = holds(tab),
    w = (GRID.w - (tab.across - 1) * GRID.gap) / tab.across,
    h = (GRID.h - (tab.down - 1) * GRID.gap) / tab.down,
    pages = Math.max(1, Math.ceil(s.items.length / n));
  for (const [i, it] of s.items.slice(s.page * n, (s.page + 1) * n).entries()) {
    const at = s.page * n + i,
      tx = GRID.x + (i % tab.across) * (w + GRID.gap),
      ty = GRID.y + Math.floor(i / tab.across) * (h + GRID.gap),
      lit = spot({ x: tx, y: ty, w, h, does: `pick:${at}`, says: it.says }) || at === s.picked;
    box(tx + 0.5, ty + 0.5, w - 1, h - 1, 10, lit ? LIT : TILE, at === s.picked ? '#8a6a45' : lit ? '#4a463b' : null);
    if (s.tab === 'boards') {
      map(p, it, tx + 14, ty + 14, w - 28, h - 62);
      if (it.here) box(tx + 14, ty + h - 26, 8, 8, 4, GLOW);
      text(it.name, tx + (it.here ? 30 : 14), ty + h - 22, { size: 15, weight: 500, width: w - (it.here ? 84 : 68) });
      text(it.count, tx + w - 14, ty + h - 22, { size: 13, colour: FAINT, align: 'right' });
    } else {
      if (it.icon) icon(it.icon, tx + 26, ty + h / 2, { size: 20, colour: it.colour || SOFT });
      else box(tx + 21, ty + h / 2 - 5, 10, 10, 3, it.colour || SOFT);
      const two = !!it.about;
      text(it.name, tx + 50, ty + h / 2 - (two ? 10 : 0), { size: 15, weight: 500, width: w - 64 });
      if (two) text(it.about, tx + 50, ty + h / 2 + 11, { size: 13, colour: SOFT, width: w - 64 });
    }
  }
  if (!s.items.length)
    text(s.busy ? 'Loading' : s.none, W / 2, GRID.y + GRID.h / 2, { size: 16, colour: SOFT, align: 'center' });
  // What the thing you point at is, and the pages.
  text(s.says, PAD, H - 34, { size: 14, colour: SOFT, width: W - 260 });
  if (pages > 1) {
    const arrow = (ax, does, d, off, says) => {
      if (spot({ x: ax, y: H - 54, w: 40, h: 40, does, says }) && !off) box(ax, H - 54, 40, 40, 10, LIT);
      icon(d, ax + 20, H - 34, { size: 18, colour: off ? '#4b483f' : INK });
    };
    arrow(W - PAD - 132, 'page:-1', ICONS.back, !s.page, 'The page before');
    text(`${s.page + 1} of ${pages}`, W - PAD - 66, H - 34, { size: 14, colour: SOFT, align: 'center' });
    arrow(W - PAD - 40, 'page:1', ICONS.into, s.page >= pages - 1, 'The next page');
  }
}

// ---------- a card's menu ----------
export const ROW = 38,
  MENU_W = 340,
  FITS = 14; // rows on one page
const TOP = 52;
export const menuSize = (s) => [MENU_W, TOP + rowsOf(s).length * ROW + 14];
/** What the menu shows now: its rows, less the lines between groups, and a way on to more. */
export function rowsOf(s) {
  const all = s.items.filter((x) => x !== 'sep'),
    pages = Math.ceil(all.length / FITS);
  const rows = all.slice(s.page * FITS, (s.page + 1) * FITS);
  return pages > 1 ? [...rows, { label: s.page < pages - 1 ? 'More below' : 'Back to the top', turns: true }] : rows;
}
export function drawMenu(p, spot, s) {
  const { box, text, icon } = p,
    [w, h] = menuSize(s);
  box(0.5, 0.5, w - 1, h - 1, 14, BACK, LINE);
  if (s.way.length) {
    if (spot({ x: 8, y: 8, w: w - 16, h: 36, does: 'up' })) box(8, 8, w - 16, 36, 8, LIT);
    icon(ICONS.back, 26, 26, { size: 16, colour: SOFT });
  }
  text(s.title, s.way.length ? 44 : 18, 26, { size: 14, weight: 600, colour: SOFT, width: w - 70 });
  for (const [i, it] of rowsOf(s).entries()) {
    const y = TOP + i * ROW,
      mid = y + ROW / 2;
    if (it.hint) {
      text(it.label, 18, mid, { size: 13, colour: FAINT, width: w - 36 });
      continue;
    }
    if (it.row) {
      let x = w - 12;
      for (const [j, b] of [...it.row.entries()].reverse()) {
        const bw = Math.min(64, (w - 130) / it.row.length);
        x -= bw;
        const lit = spot({ x, y: y + 4, w: bw - 4, h: ROW - 8, does: `chip:${i}:${j}` });
        if (lit || b.on) box(x, y + 4, bw - 4, ROW - 8, 7, b.on ? '#3a2a1c' : LIT);
        text(b.label, x + (bw - 4) / 2, mid, { size: 12, colour: b.on ? GLOW : INK, align: 'center', width: bw - 8 });
      }
      text(it.label, 18, mid, { size: 14, width: 96 });
      continue;
    }
    const lit = spot({ x: 8, y, w: w - 16, h: ROW, does: `row:${i}`, off: it.off }) || s.picked === i,
      colour = it.off ? '#5a574c' : it.danger ? '#ff7a6b' : INK;
    if (lit) box(8, y, w - 16, ROW, 8, LIT);
    icon(it.icon, 28, mid, { size: 18, colour: it.off ? colour : it.danger ? colour : SOFT });
    text(it.label, 50, mid, { size: 15, colour, width: w - 100 });
    if (it.more || it.turns) icon(ICONS.into, w - 26, mid, { size: 14, colour: FAINT });
    else if (it.checked) icon(ICONS.check, w - 26, mid, { size: 16, colour: GLOW });
  }
}

// ---------- the keys ----------
export const KEYS_SIZE = [760, 452];
const LEFT = [
    [['W', 'A', 'S', 'D'], 'Walk'],
    [['Drag'], 'Look around'],
    [['Click the floor'], 'Go there'],
    [['Click a card'], 'Use what’s in it'],
    [['Click its title'], 'Hold it close, and put it down'],
    [['Esc'], 'Let go'],
  ],
  RIGHT = (mac) => [
    [['Space'], 'Boards, search and new cards'],
    [['Right-click'], 'A card’s menu'],
    [['C'], 'Show or hide the cords'],
    [['H'], 'Back to the middle'],
    [[mac ? '⌘' : 'Ctrl', '['], 'Back to where you were'],
    [[mac ? '⌘' : 'Ctrl', 'Z'], 'Undo'],
  ];
export function drawKeys({ g, box, text }, spot, { mac }) {
  const [W, H] = KEYS_SIZE;
  box(0.5, 0.5, W - 1, H - 1, 20, BACK, LINE);
  text('Finding your way in the room', 32, 44, { size: 20, weight: 600 });
  for (const [c, all] of [LEFT, RIGHT(mac)].entries())
    for (const [i, [caps, says]] of all.entries()) {
      const y = 96 + i * 46;
      let x = 32 + c * 360;
      for (const k of caps) {
        g.font = '500 13px ui-sans-serif, system-ui, sans-serif';
        const w = Math.max(28, g.measureText(k).width + 18);
        box(x + 0.5, y - 13.5, w, 27, 7, '#24221c', '#4a463b');
        text(k, x + w / 2, y, { size: 13, weight: 500, align: 'center' });
        x += w + 5;
      }
      text(says, 32 + c * 360 + 138, y, { size: 14, colour: SOFT, width: 210 });
    }
  text('Space, then the keyboard button, shows this again.', 32, H - 40, { size: 13, colour: FAINT });
  const lit = spot({ x: W - 32 - 120, y: H - 60, w: 120, h: 40, does: 'close' });
  box(W - 32 - 120, H - 60, 120, 40, 10, lit ? '#ffffff' : INK);
  text('Got it', W - 32 - 60, H - 40, { size: 15, weight: 600, colour: '#12110e', align: 'center' });
}

// ---------- the pill at the bottom ----------
export const PILL = [280, 40];
export function drawPill({ box, text, icon }, spot, { name }) {
  const [W, H] = PILL,
    lit = spot({ x: 0, y: 0, w: W, h: H, does: 'open' });
  box(0.5, 0.5, W - 1, H - 1, 20, lit ? '#2a2822' : '#14130fd9', lit ? '#6b6a62' : LINE);
  icon(ICONS.board, 24, H / 2, { size: 17, colour: GLOW });
  text(name || 'Boards', 42, H / 2, { size: 14, weight: 500, width: 152 });
  box(W - 70.5, 7.5, 56, 25, 7, '#24221c', '#4a463b');
  text('Space', W - 42, H / 2, { size: 12, weight: 500, colour: SOFT, align: 'center' });
}

// ---------- the bar of the card you hold: what feeds it, and what it feeds ----------
export const FLOW = [600, 44];
export const SIDES = { up: '#7db0ff', down: '#ffa35c' }; // the desk's --up and --down (desk/boards/joined.css)
export function drawFlow({ box, text, icon }, spot, { name, up, down, whole }) {
  const [W, H] = FLOW,
    mid = H / 2;
  box(0.5, 0.5, W - 1, H - 1, 22, BACK, LINE);
  text(name, 20, mid, { size: 14, weight: 600, width: 130 });
  for (const [side, ids, x] of [
    ['up', up, 160],
    ['down', down, 290],
  ]) {
    const w = side === 'up' ? 124 : 148,
      any = ids.length > 0,
      lit = any && spot({ x, y: 6, w, h: H - 12, does: `way:${side}` });
    if (any) box(x, 6, w, H - 12, 9, lit ? LIT : '#24221c');
    box(x + 8, mid - 10, 20, 20, 10, any ? SIDES[side] : '#3a3831');
    icon(ICONS[side], x + 18, mid, { size: 14, colour: '#14130f' });
    text(`${ids.length} ${side}stream`, x + 36, mid, { size: 14, weight: 500, colour: any ? INK : FAINT });
  }
  const lit = spot({ x: 446, y: 6, w: 140, h: H - 12, does: 'whole' });
  if (whole || lit) box(446, 6, 140, H - 12, 9, lit ? LIT : '#24221c', whole ? GLOW : null);
  icon(ICONS.cord, 464, mid, { size: 16, colour: whole ? GLOW : SOFT });
  text('Whole chain', 482, mid, { size: 14, weight: 500, colour: whole ? INK : SOFT });
}
