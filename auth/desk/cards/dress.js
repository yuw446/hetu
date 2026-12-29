// What a card wears: the icon in its bar, and the colour of that icon, its edge and its ports. Each type of card has its own. Fran can give any one card another, from
// its menu, and an agent can over the MCP. Both choose from the sets here. No page is needed to read this file: the server checks boards with it (layout.js, src/custom/made.js).
import { icon, moreIcons } from '../shared/icons.js';
import { ICON_GROUPS } from '../shared/icon-names.js';
import { fadeAway } from '../shared/fading.js';

export const TYPE_ICONS = {
  note: 'note',
  notes: 'notebook',
  invento: 'box',
  garden: 'sprout',
  erb: 'mortar',
  todo: 'checklist',
  feedback: 'speech',
  camera: 'camera',
  screen: 'screen',
  media: 'image',
  filter: 'funnel',
  capture: 'photo',
  lights: 'bulb',
  homelight: 'sun',
  happen: 'bolt',
  act: 'aim',
  mic: 'mic',
  mouse: 'pointer',
  slider: 'slider',
  wave: 'wave',
  range: 'range',
  midi: 'keys',
  pd: 'music',
  piano: 'piano',
  osc: 'tone',
  env: 'envelope',
  tone: 'lowpass',
  scope: 'pulse',
  spectrum: 'spectrum',
  volume: 'speaker',
  pads: 'pads',
  sample: 'clipwave',
  browser: 'globe',
  site: 'webpage',
  ai: 'spark',
  paint: 'brush',
  shot: 'film',
  style: 'palette',
  places: 'places',
  ask: 'question',
  route: 'branch',
  loop: 'loop',
  chain: 'chain',
  enter: 'enter',
  leave: 'leave',
  send: 'send',
  job: 'laptop',
  source: 'download',
  api: 'server',
  button: 'button',
  timer: 'clock',
  arrival: 'bell',
  spot: 'eye',
  listen: 'ear',
  hook: 'globe',
  usage: 'gauge',
  key: 'key',
  file: 'clip',
  repo: 'code',
  part: 'board',
  records: 'table',
  item: 'box',
  items: 'box',
  tasks: 'checklist',
  inventory: 'box',
  thoughts: 'sprout',
  thought: 'sprout',
  invites: 'lineage',
  system: 'vitals',
  entry: 'book',
  flyer: 'mail',
  gmail: 'mail',
  apppage: 'webpage',
  routine: 'rocket',
  guide: 'book',
  terms: 'shield',
  ais: 'wireless',
  step: 'signpost',
  told: 'scroll',
  made: 'puzzle',
  folder: 'stack',
};
/** The icon of a type of card. An app Hetu has no icon for gets a window. */
export const typeIcon = (app) => TYPE_ICONS[String(app).replace(/_staging$/, '')] || 'board';
/** The icons a card can have. To add some: libs/icons/list.txt. */
export const CARD_ICONS = Object.values(ICON_GROUPS).flat();
/** The colours a card can have, for light and for dark: each stands out from the card and from the marks drawn on it (test/dress.test.js). */
export const COLOURS = {
  red: ['#c23f38', '#ef8177'],
  orange: ['#bc5513', '#ef9450'],
  gold: ['#95700e', '#d6aa42'],
  green: ['#4a8236', '#8abb6c'],
  teal: ['#1d7f79', '#50b9b0'],
  blue: ['#3a70bd', '#7fabeb'],
  violet: ['#7659c9', '#ab99f2'],
  pink: ['#b34782', '#e58bba'],
  brown: ['#7a6248', '#ba9e80'],
  grey: ['#6b6a62', '#a5a398'],
};
/** The name a card's own code gives it, on one line: it could be anything, so no control or direction characters, and not long. */
export const ownName = (s) => {
  const t = [
    ...String(s ?? '')
      .slice(0, 1000)
      .normalize('NFC')
      .replace(/[\p{Cc}\p{Cf}\p{Co}\p{Cn}<>`]/gu, ' ')
      .replace(/\s+/g, ' ')
      .trim(),
  ];
  return t.length <= 60 ? t.join('') : `${t.slice(0, 59).join('').trimEnd()}…`;
};
export const isIcon = (name) => CARD_ICONS.includes(name);
export const isColour = (name) => typeof name === 'string' && Object.hasOwn(COLOURS, name);
/** What to keep of an icon and a colour someone chose, leaving out what isn't in the sets. */
export const dressOf = (x) => ({
  ...(isIcon(x?.icon) ? { icon: x.icon } : {}),
  ...(isColour(x?.colour) ? { colour: x.colour } : {}),
});
/** For a card's own page, whose canvas takes no light-dark(). */
export const colourHex = (name, dark) => COLOURS[name][dark ? 1 : 0];
export const colourCss = (name) => `light-dark(${COLOURS[name].join(', ')})`;

// ---------- the name they gave a card ----------
// A pane's `name`. It's for that one card, and the card's own title stays beside it: what a prompt begins with, a note's title, an artifact's name. Taking
// their name off shows that one again. Only the desk sets it: no agent and no card's code can (theirs is hetu.name, made.js).
export const MAX_CALLED = 60;
/** The cards whose title is only a name, theirs already: they have no second one. */
export const TITLED = new Set(['folder', 'records', 'loop']);

/** A name as it's kept: on one line, without what can't be seen. Nothing left is no name. */
export const cleanName = (v) =>
  typeof v === 'string'
    ? v
        .replace(/[\p{Cc}\u2028\u2029]+/gu, ' ')
        .replace(/[\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, MAX_CALLED)
        .trim()
    : '';
/** What a card is called, title being what it's called without their name. A custom card says its artifact's name too, so whoever is asked for a yes, or gets a file from
 *  somebody else, always sees whose code it is. */
export const calledWith = (p, title) =>
  !p.name || TITLED.has(p.app)
    ? title
    : p.app === 'made' && title && title !== p.name
      ? `${p.name} (${title})`
      : p.name;
/** The same from the board alone, or '' for a card without any name. */
export const calledIn = (p) => (p ? calledWith(p, p.title || '') : '');

/** One choice out of several: the arrow keys move through it, as in any set of radio buttons. lay(buttons): what to put them in, when they don't just follow each
 *  other; up and down then go to the row above and below. Hidden ones are passed over. */
export function choices(el, label, cls, items, now, choose, lay = null) {
  const root = el('div', { class: cls, role: 'radiogroup', 'aria-label': label });
  let first = null;
  /** The one Tab goes to: the chosen one, or the first there is to see. */
  const reach = () => {
    const shown = all.filter((b) => !b.hidden),
      to = shown.includes(first) ? first : shown[0];
    for (const b of all) b.tabIndex = b === to ? 0 : -1;
  };
  const mark = (v) => {
    first = null;
    for (const [i, b] of all.entries()) {
      const on = items[i].value === v;
      b.setAttribute('aria-checked', String(on));
      if (on) first = b;
    }
    reach();
  };
  const all = items.map((it) =>
    el(
      'button',
      {
        type: 'button',
        role: 'radio',
        'aria-label': it.label,
        title: it.label,
        style: it.style || {},
        onclick: () => {
          mark(it.value);
          choose(it.value);
        },
      },
      it.draw || null,
    ),
  );
  root.append(...(lay ? lay(all) : all));
  root.addEventListener('keydown', (e) => {
    const by = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key],
      shown = all.filter((b) => !b.hidden),
      from = shown.indexOf(document.activeElement);
    if (!by || from < 0) return;
    e.preventDefault();
    const b =
      lay && /Up|Down/.test(e.key) ? nextRow(shown, from, by) : shown[(from + by + shown.length) % shown.length];
    b.focus();
    b.click();
  });
  mark(now);
  return { root, mark, all, reach };
}
/** The button above (by: -1) or below (1) one of these, or that one itself at either end. */
function nextRow(all, from, by) {
  const at = (b) => {
      const r = b.getBoundingClientRect();
      return { x: r.left + r.width / 2, y: Math.round(r.top) };
    },
    me = at(all[from]);
  const that = (by > 0 ? all.slice(from + 1) : all.slice(0, from).reverse())
      .map((b) => ({ b, ...at(b) }))
      .filter((o) => o.y !== me.y),
    row = that.filter((o) => o.y === that[0].y);
  return row.length
    ? row.reduce((best, o) => (Math.abs(o.x - me.x) < Math.abs(best.x - me.x) ? o : best)).b
    : all[from];
}

const spoken = (name) => {
  const s = name.replace(/-/g, ' ');
  return s[0].toUpperCase() + s.slice(1);
};
/** Whether an icon is one they're looking for: each word they typed begins a word of its name, its group or what else it's found by. */
export const foundBy = (typed, name, group, words = '') => {
  const has = `${name.replace(/-/g, ' ')} ${group} ${words}`.toLowerCase().split(/[\s-]+/);
  return typed
    .toLowerCase()
    .split(/[\s-]+/)
    .filter(Boolean)
    .every((t) => has.some((w) => w.startsWith(t)));
};
/** Every icon a card can have, in groups, with a field to find one. now: the one it has. choose(name). Answers { root, mark(name), show(): bring the chosen one into view and focus it }. */
function iconPicker(el, now, choose) {
  const names = Object.entries(ICON_GROUPS).flatMap(([group, list]) => list.map((name) => ({ name, group }))),
    sets = [];
  let words = {};
  const icons = choices(
    el,
    'Icon',
    'dress-icons',
    names.map(({ name }) => ({ value: name, label: spoken(name), draw: icon(name) })),
    now,
    choose,
    (all) =>
      Object.keys(ICON_GROUPS).map((group) => {
        const its = all.filter((_, i) => names[i].group === group),
          root = el(
            'div',
            { role: 'group', 'aria-label': group },
            el('h3', {}, group),
            el('div', { class: 'dress-row' }, its),
          );
        sets.push({ root, its });
        return root;
      }),
  );
  const said = el('p', { class: 'dress-none', role: 'status' });
  const look = () => {
    const typed = find.value.trim();
    icons.all.forEach((b, i) => {
      b.hidden = !!typed && !foundBy(typed, names[i].name, names[i].group, words[names[i].name]);
    });
    for (const s of sets) s.root.hidden = s.its.every((b) => b.hidden);
    said.textContent = icons.all.every((b) => b.hidden) ? 'No icon like that. Try another word.' : '';
    icons.root.scrollTop = 0;
    icons.reach();
  };
  const find = el('input', {
    type: 'search',
    placeholder: 'Find an icon',
    'aria-label': 'Find an icon',
    autocomplete: 'off',
    spellcheck: 'false',
    oninput: look,
  });
  find.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && find.value) {
      e.preventDefault();
      e.stopPropagation();
      find.value = '';
      look();
    } else if ((e.key === 'ArrowDown' || e.key === 'Enter') && !e.isComposing) {
      e.preventDefault();
      icons.root.querySelector('[tabindex="0"]:not([hidden])')?.focus();
    }
  });
  icons.root.append(said);
  moreIcons().then(
    (m) => {
      words = m.ICON_WORDS;
      if (find.value.trim()) look();
    },
    () => {
      if (icons.root.isConnected)
        said.textContent = navigator.onLine
          ? 'The rest of the icons didn’t arrive. Close this and try again.'
          : 'The rest of the icons come once you’re online.';
    },
  );
  const show = () => {
    const b = icons.root.querySelector('[tabindex="0"]');
    if (!b) return;
    if (b.getAttribute('aria-checked') === 'true')
      icons.root.scrollTop +=
        b.getBoundingClientRect().top -
        icons.root.getBoundingClientRect().top -
        (icons.root.clientHeight - b.offsetHeight) / 2;
    b.focus({ preventScroll: true });
  };
  return {
    root: el('div', { class: 'dress-find' }, el('label', { class: 'search-box' }, icon('search'), find), icons.root),
    mark: icons.mark,
    show,
  };
}

/** Keep a popup of the page's own size beside what it's about, as the board moves and zooms under it. place(r): put it where it goes, with r where that thing is now. */
export function goWith(root, thing, place) {
  let was = '';
  const look = () => {
    if (thing.isConnected) {
      const r = thing.getBoundingClientRect(),
        now = [r.left, r.top, r.right, r.bottom].join();
      if (now !== was && r.width) {
        was = now;
        place(r);
      }
    }
    requestAnimationFrame(() => {
      if (root.isConnected) look();
    });
  };
  look();
}
let closeOpen = null;
/** The browser's own tip of what was pressed would lie over the popup, so it's put by until that closes. A screen reader still has the name. */
function hushTip(thing) {
  const says = thing.title;
  if (says) thing.removeAttribute('title');
  return () => {
    if (says) thing.title ||= says;
  };
}
/**
 * A small popup beside something, which it stays beside: one at a time, closed by Escape, a press elsewhere or close(). title: its heading; label: its
 * whole name for screen readers; head: buttons in its heading; side: to the right of the thing, not under it; restore: what gets
 * the focus after, or a function that finds it. Answers { root, close, still(): it hasn't opened or moved just now, under a press meant for something else }.
 */
export function openBeside(
  { el, title, label, beside, restore, head = [], side = false, kind = '', closed = () => {} },
  ...kids
) {
  closeOpen?.();
  const root = el(
    'div',
    { class: `dress ${kind}`.trim(), role: 'dialog', 'aria-label': label },
    el('header', {}, el('h2', {}, title), head),
    ...kids,
  );
  const tipBack = hushTip(beside),
    outside = (e) => {
      if (!root.contains(e.target)) close(false);
    };
  const close = (refocus = true) => {
    closeOpen = null;
    fadeAway(root);
    tipBack();
    removeEventListener('pointerdown', outside, true);
    closed();
    const back = typeof restore === 'function' ? restore() : restore;
    if (refocus && back?.isConnected) back.focus({ preventScroll: true });
  };
  closeOpen = () => close(false);
  root.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      close();
    }
    e.stopPropagation();
  });
  document.body.append(root);
  const fit = (v, size, whole) => Math.max(8, Math.min(whole - size - 8, v));
  let moved = 0;
  goWith(root, beside, (at) => {
    moved = performance.now();
    root.style.setProperty('left', `${fit(side ? at.right + 8 : at.left, root.offsetWidth, innerWidth)}px`);
    root.style.setProperty('top', `${fit(side ? at.top - 24 : at.bottom + 8, root.offsetHeight, innerHeight)}px`);
  });
  addEventListener('pointerdown', outside, true);
  return { root, close, still: () => performance.now() - moved > 600 };
}
/** Choose only a colour, one of the set. now: the one it has. set(colour): the one pressed. */
export function openColours({ el, iconButton, title, beside, now, set, restore }) {
  const colours = choices(
    el,
    'Colour',
    'dress-colours',
    Object.keys(COLOURS).map((c) => ({
      value: c,
      label: c[0].toUpperCase() + c.slice(1),
      style: { '--c': colourCss(c) },
    })),
    now,
    set,
  );
  const { root, close } = openBeside(
    {
      el,
      title: 'Colour',
      label: `Colour of ${title}`,
      beside,
      restore,
      head: [iconButton('close', 'Close', () => close())],
    },
    colours.root,
  );
  colours.root.querySelector('[tabindex="0"]').focus({ preventScroll: true });
  return root;
}
/**
 * Choose a card's icon and colour, beside it. It changes as you press. now: { icon, colour }, what it was given, if
 * anything; plain: { icon, accent }, what it has otherwise. about: a line on what they're for.
 * without: a colour that is the default already, so it isn't offered twice. set({ icon }) or set({ colour }), or both: only
 * what was pressed, and undefined for what it has otherwise. restore: what gets the focus after, or a function that finds it.
 */
export function openDress({
  el,
  iconButton,
  title,
  count = 1,
  beside,
  about = '',
  now,
  plain,
  without = null,
  set,
  restore,
}) {
  const chosen = { icon: now.icon, colour: now.colour };
  const tell = (change) => {
      Object.assign(chosen, change);
      set(change);
      undo.disabled = isPlain();
    },
    isPlain = () => !chosen.icon && !chosen.colour && chosen.icon !== null && chosen.colour !== null;
  const colours = choices(
    el,
    'Colour',
    'dress-colours',
    [
      { value: undefined, label: 'Default colour', style: { '--c': plain.accent } },
      ...Object.keys(COLOURS)
        .filter((c) => c !== without || c === now.colour)
        .map((c) => ({ value: c, label: c[0].toUpperCase() + c.slice(1), style: { '--c': colourCss(c) } })),
    ],
    chosen.colour,
    (c) => tell({ colour: c }),
  );
  const icons = iconPicker(el, chosen.icon || plain.icon, (n) => tell({ icon: n === plain.icon ? undefined : n }));
  const undo = iconButton('undo', 'Back to default', () => {
    colours.mark(undefined);
    icons.mark(plain.icon);
    tell({ icon: undefined, colour: undefined });
    icons.show();
  });
  undo.disabled = isPlain();
  const { root, close } = openBeside(
    {
      el,
      title: count > 1 ? `Look of ${count} cards` : 'Icon and colour',
      label: `Icon and colour of ${count > 1 ? `${count} cards` : title}`,
      beside,
      restore,
      head: [undo, iconButton('close', 'Close', () => close())],
    },
    about ? el('p', { class: 'dress-about' }, about) : null,
    colours.root,
    icons.root,
  );
  icons.show();
  return root;
}
