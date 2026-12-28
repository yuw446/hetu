// A look of one's own: Hetu's colours, sizes and single parts as this person set them, from a card that offers them (hetu.look) and only by
// their own press. The server, the desk and the tests use this file, and it imports nothing. What a card sends is never trusted: cleanLook goes
// through the tables here, readable() keeps words readable whatever was picked, and lookCss() writes the CSS itself, so that nothing of a card's but
// a checked number, a checked #rrggbb or a checked name ever stands in a style.

/** The colours that may change, each with Hetu's own for light and dark (guide/card.css; a test compares them). Not --bad: red for a problem stays Hetu's. */
export const LOOK_COLOURS = {
  '--surface': ['#ffffff', '#1b1a16'],
  '--bg': ['#fbfaf8', '#12110e'],
  '--well': ['#fbfaf8', '#12110e'],
  '--fg': ['#16150f', '#ecebe4'],
  '--dim': ['#6b6a62', '#8e8c82'],
  '--rule': ['#e2e0d8', '#2c2a24'],
  '--accent': ['#d8590f', '#ff8a3d'],
  '--theme': ['#bc5513', '#ef9450'],
  '--axis-x': ['#b8432f', '#f08a76'],
  '--axis-y': ['#3f7d3a', '#8fc987'],
  '--axis-z': ['#2d6cc0', '#86b9ff'],
};
/** The colour of a problem on each side, which every background has to carry. */
export const BAD = ['#c23a2b', '#ff8577'];
/** The sizes that may change: Hetu's own, the least and the most, in rem, and --fade in ms. */
export const LOOK_SIZES = {
  '--t-0': [1, 0.875, 1.375],
  '--t--1': [0.8, 0.75, 1.125],
  '--t-1': [1.25, 1, 2],
  '--s-1': [0.25, 0, 0.5],
  '--s-2': [0.5, 0.25, 1],
  '--s-3': [1, 0.5, 1.75],
  '--s-4': [2, 1, 3.5],
  '--radius': [0.5, 0, 1.25],
  '--target': [2.25, 2.25, 3],
  '--button': [1.75, 1.5, 2.25],
  '--button-side': [0.625, 0.375, 1.25],
  '--tick': [1.5, 1.25, 2],
  '--fade': [200, 0, 600],
};
const BOX = {
  edge: [0, 0, 2],
  line: [1, 1, 4],
  fill: [0, 0, 2],
  corners: [8, 0, 24],
  height: [36, 24, 64],
  sides: [8, 0, 24],
  words: [16, 12, 24],
  focus: [0, 0, 2],
};
/** Hetu's own parts by name, each with its settings: Hetu's own value, the least and the most, in px, or a choice by its number, or a share in %. */
export const LOOK_PARTS = new Map(
  Object.entries({
    'text-box': BOX,
    chart: {
      kind: [0, 0, 2],
      line: [2, 1, 8],
      fill: [0, 0, 60],
      dots: [0, 0, 2],
      dot: [12, 4, 20],
      wide: [70, 20, 100],
      grid: [0, 0, 6],
    },
    button: {
      edge: [0, 0, 1],
      fill: [0, 0, 1],
      corners: [8, 0, 24],
      height: [28, 24, 44],
      sides: [10, 4, 24],
      words: [16, 12, 20],
      weight: [0, 0, 1],
    },
    notes: {
      corners: [1, 0, 12],
      height: [6, 2, 24],
      gap: [2, 0, 8],
      drawn: [0, 0, 1],
      colour: [0, 0, 1],
      waiting: [35, 10, 100],
    },
  }),
);
/** The variants there are of those. Any other name under one of Hetu's is dropped. */
export const LOOK_VARIANTS = new Map([
  ['button/main', 'button'],
  ['button/quiet', 'button'],
  ['text-box/quiet', 'text-box'],
]);
/** What a part with a name of someone's own can have, whatever it is. No least size here is under the ones above. */
export const OWN_PART = {
  edge: [0, 0, 2],
  line: [1, 1, 4],
  fill: [0, 0, 2],
  corners: [8, 0, 24],
  height: [36, 24, 64],
  sides: [8, 0, 24],
  words: [16, 12, 24],
  weight: [0, 0, 1],
};
const NAME = /^[a-z][a-z0-9-]{0,31}(?:\/[a-z][a-z0-9-]{0,31})?$/,
  HEX = /^#[0-9a-f]{6}$/i,
  SIZE = /^\d{0,3}(?:\.\d{1,4})?(rem|px|ms)$/,
  WHOLE = new Set(['edge', 'fill', 'focus', 'kind', 'dots', 'grid', 'weight', 'drawn', 'colour']);
export const MAX_NAMES = 24,
  MAX_LOOK = 4096,
  MAX_OFFER = 8192;
const has = (o, k) => o !== null && typeof o === 'object' && !Array.isArray(o) && Object.hasOwn(o, k);
export const partName = (x) => typeof x === 'string' && x.length <= 65 && NAME.test(x);
const baseOf = (name) => name.split('/')[0];
/** The settings a name may have, or null for one that may not be. */
const tableOf = (name) =>
  !partName(name)
    ? null
    : LOOK_PARTS.get(name) ||
      LOOK_PARTS.get(LOOK_VARIANTS.get(name)) ||
      (LOOK_PARTS.has(baseOf(name)) ? null : OWN_PART);
export const isOwnName = (name) => partName(name) && !LOOK_PARTS.has(baseOf(name));
const held = (n, [, low, high], step) => +Math.max(low, Math.min(high, Math.round(n / step) * step)).toFixed(4);

/** What of this may be a look: { all, light, dark, parts }, with only what differs from Hetu's own, or null when nothing does. It never throws. */
export function cleanLook(raw) {
  const out = { all: {}, light: {}, dark: {}, parts: {} };
  for (const [side, i] of [
    ['light', 0],
    ['dark', 1],
  ])
    if (has(raw, side))
      for (const [k, own] of Object.entries(LOOK_COLOURS)) {
        const v = has(raw[side], k) ? raw[side][k] : null;
        if (typeof v === 'string' && HEX.test(v) && v.toLowerCase() !== own[i]) out[side][k] = v.toLowerCase();
      }
  if (has(raw, 'all'))
    for (const [k, how] of Object.entries(LOOK_SIZES)) {
      const v = has(raw.all, k) ? raw.all[k] : null,
        unit = typeof v === 'string' && v.length < 12 ? SIZE.exec(v)?.[1] : null;
      if (!unit || (unit === 'ms') !== (k === '--fade')) continue;
      const n = parseFloat(v),
        size = Number.isFinite(n) ? held(unit === 'px' ? n / 16 : n, how, unit === 'ms' ? 10 : 0.0125) : how[0];
      if (size !== how[0]) out.all[k] = `${size}${unit === 'ms' ? 'ms' : 'rem'}`;
    }
  // Only names in order of the table for Hetu's own; someone's own are read from what came in, each checked before it's used for anything.
  const theirs = (has(raw, 'parts') && raw.parts) || {},
    own = Object.keys(theirs).slice(0, 200).filter(isOwnName).sort(),
    parts = [];
  for (const name of [...LOOK_PARTS.keys(), ...LOOK_VARIANTS.keys(), ...own]) {
    const table = tableOf(name),
      given = has(theirs, name) ? theirs[name] : null,
      set = {};
    if (table && given && typeof given === 'object')
      for (const [k, how] of Object.entries(table)) {
        const n = has(given, k) ? given[k] : null;
        // A variant keeps a value that's Hetu's own too, since its part may have another.
        if (typeof n === 'number' && Number.isFinite(n)) {
          const v = held(n, how, WHOLE.has(k) ? 1 : 0.5);
          if (v !== how[0] || name.includes('/')) set[k] = v;
        }
      }
    if (Object.keys(set).length && parts.length < MAX_NAMES) parts.push([name, set]);
  }
  out.parts = Object.fromEntries(parts);
  return ['all', 'light', 'dark', 'parts'].some((k) => Object.keys(out[k]).length) ? out : null;
}
/** The names of someone's own in a look. */
export const ownNames = (look) => Object.keys(look?.parts || {}).filter(isOwnName);
/** How many things a look changes. */
export const changesIn = (look) =>
  look
    ? ['all', 'light', 'dark'].reduce((n, k) => n + Object.keys(look[k]).length, 0) +
      Object.values(look.parts).reduce((n, p) => n + Object.keys(p).length, 0)
    : 0;
export const sameLook = (a, b) => JSON.stringify(a || null) === JSON.stringify(b || null);

// ---------- words stay readable ----------
const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)),
  line = (c) => ((c /= 255) <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
export const light = (hex) => {
  const [r, g, b] = rgb(hex).map(line);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
export const contrast = (a, b) => {
  const [x, y] = [light(a), light(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
};
const toward = (hex, end, share) =>
  `#${rgb(hex)
    .map((c, i) =>
      Math.round(c + (end[i] - c) * share)
        .toString(16)
        .padStart(2, '0'),
    )
    .join('')}`;
const WHITE = [255, 255, 255],
  BLACK = [0, 0, 0];
/** The colour itself, or the nearest one toward an end that's good enough. */
function until(hex, end, good) {
  for (let s = 0; s <= 100; s += 2) {
    const c = toward(hex, end, s / 100);
    if (good(c)) return c;
  }
  return toward(hex, end, 1);
}
/** The same look with every colour that would make words hard to read moved toward black or white until they aren't: { look, stronger: how many were }. */
export function readable(look) {
  if (!look) return { look: null, stronger: 0 };
  const out = { ...look, light: { ...look.light }, dark: { ...look.dark } },
    moved = new Set();
  // A side whose colours are all Hetu's own is as it was.
  for (const [side, i] of [
    ['light', 0],
    ['dark', 1],
  ]) {
    if (!Object.keys(look[side]).length) continue;
    const now = Object.fromEntries(Object.entries(LOOK_COLOURS).map(([k, own]) => [k, look[side][k] || own[i]])),
      back = i ? BLACK : WHITE,
      front = i ? WHITE : BLACK;
    const fix = (k, end, good) => {
      const c = until(now[k], end, good);
      if (c === now[k]) return;
      now[k] = out[side][k] = c;
      moved.add(`${side} ${k}`);
    };
    for (const k of ['--surface', '--bg', '--well'])
      fix(k, back, (c) => (i ? light(c) <= 0.05 : light(c) >= 0.84) && contrast(c, BAD[i]) >= 4.5);
    // What a card's colour or a question stands on, Hetu's own backgrounds too, since the windows that ask keep them.
    const under = [now['--surface'], now['--bg'], now['--well'], LOOK_COLOURS['--surface'][i], LOOK_COLOURS['--bg'][i]],
      over = (least) => (c) => under.every((u) => contrast(c, u) >= least);
    fix('--fg', front, over(7));
    fix('--dim', front, over(5));
    fix('--rule', front, (c) => contrast(c, now['--surface']) >= 1.15);
    if (look[side]['--accent']) fix('--accent', front, over(3));
    for (const k of ['--axis-x', '--axis-y', '--axis-z']) if (look[side][k]) fix(k, front, over(3));
    fix('--theme', front, over(4.5)); // the words on the main button are in --surface
  }
  return { look: out, stronger: moved.size };
}

// ---------- the styles ----------
/** Where Hetu asks for a yes, says what can be risky, or shows the way back: there its own look stays (the same places as in mods.js, and those marked). */
export const KEEPS =
  ':is([data-asks], .pane.asking, dialog, [role="dialog"], [role="alertdialog"], [data-own-look]):not(.panel, .search, .dress, .note-large, .items-choose)';
/** Colours on this, for light and for dark, twice as in card.css: a canvas that reads a colour (synth.js, view3d.js, a card's own) can't use light-dark(). */
const both = (on, keys, a, b, more = '') => {
  const put = (o) => keys.map((k) => `${k}: ${o[k]};`).join(' ');
  return [
    `:root${on} { ${put(a)}${more && ` ${more}`} }`,
    `@media (prefers-color-scheme: dark) { :root:where(:not([data-scheme="light"]))${on} { ${put(b)} } }`,
    `:root:where([data-scheme="dark"])${on} { ${put(b)} }`,
  ];
};
const lines = (o) =>
  Object.entries(o)
    .map(([k, v]) => `${k}: ${v};`)
    .join(' ');
const FIELD =
  ':is(textarea, input:not([type="range"], [type="checkbox"], [type="radio"], [type="color"], [type="file"], .card-bar *, .card-value *))';
const WORDED = 'button:not(.icon, .card-tab, .switch, .port, .card-list *, .card-pick *, .card-thumb *, [data-part])';
const EDGE = 'color-mix(in oklab, var(--fg) 40%, var(--surface))';
/** The CSS of one part. on: its selector. */
function partCss(on, set, { typed = false, main = false } = {}) {
  const css = [],
    put = (k, make) => {
      if (set[k] !== undefined) css.push(make(set[k]));
    },
    rules = [];
  let fill = set.fill;
  // Without an edge something still has to show where it is.
  if (typed && set.edge === 2 && fill !== 1) fill = 1;
  if (set.line !== undefined) css.push(`border-width: ${set.line}px;`);
  if (!main && typed) {
    if (set.edge === 1)
      css.push(`border-color: transparent transparent ${EDGE};`, set.corners === undefined ? 'border-radius: 0;' : '');
    if (set.edge === 2) css.push('border-color: transparent;');
  } else if (!main && set.edge === 1) css.push('border-color: transparent;');
  if (!main && fill !== undefined)
    css.push(
      typed
        ? `background: ${['var(--well)', 'color-mix(in oklab, var(--accent) 14%, var(--surface))', 'transparent'][fill]};`
        : `background-color: ${fill ? 'color-mix(in oklab, var(--fg) 9%, var(--surface))' : 'transparent'};`,
    );
  put('corners', (n) => `border-radius: ${n}px;`);
  put('sides', (n) => `padding-inline: ${n}px;`);
  put('words', (n) => `font-size: ${n}px;`);
  put('weight', (n) => `font-weight: ${n ? 600 : 400};`);
  if (!typed) put('height', (n) => `min-height: ${n}px;`);
  if (css.length) rules.push(`${on} { ${css.filter(Boolean).join(' ')} }`);
  if (typed && set.height !== undefined)
    rules.push(`${on}:where(:not(textarea)) { height: ${set.height}px; min-height: 0; padding-block: 0; }`);
  if (typed && (set.edge || set.focus)) {
    const side = set.edge === 1 ? 'border-bottom-color' : 'border-color';
    rules.push(
      `${on}:focus-visible { ${set.focus === 1 ? `outline: 0; ${side}: var(--accent); box-shadow: ${set.edge === 1 ? 'inset 0 -2px' : 'inset 0 0 0 2px'} var(--accent);` : set.focus === 2 ? `outline: 0; ${side}: var(--accent); box-shadow: 0 0 0 4px color-mix(in oklab, var(--accent) 30%, transparent);` : set.edge === 1 ? 'outline: 0; border-bottom-color: var(--accent); box-shadow: inset 0 -1px var(--accent);' : `border-color: var(--accent);`} }`,
    );
  }
  // A finger needs what Hetu gives it, and a phone zooms in on a field with small words.
  if (typed && (set.height < 36 || set.words < 16))
    rules.push(
      `@media (pointer: coarse) { ${on} { ${set.words < 16 ? 'font-size: 1rem;' : ''} ${set.height < 36 ? 'min-height: var(--target);' : ''} } }`,
    );
  return rules;
}
/** The colour of custom cards that have none of their own, light and dark. */
export const madeAccent = (look) => [look?.light['--accent'] || '#3d8a72', look?.dark['--accent'] || '#5fb598'];
/**
 * The styles of a look, as text written here. page: 'desk', or 'card' for the page of a custom card, which also gets the parts with a name of
 * someone's own, but only those in names: the ones that stand in its own code. The look has to be cleaned; it's checked again here.
 */
export function lookCss(raw, { page = 'desk', names = [] } = {}) {
  const { look } = readable(cleanLook(raw));
  if (!look) return '';
  const desk = page === 'desk',
    out = [],
    own = (i) => Object.fromEntries(Object.entries(LOOK_COLOURS).map(([k, v]) => [k, v[i]])),
    full = { light: { ...own(0), ...look.light }, dark: { ...own(1), ...look.dark } },
    changed = Object.keys(LOOK_COLOURS).filter((k) => look.light[k] || look.dark[k]);
  // A card's page has a colour of its own to start with, and its --bg is its surface (card.css).
  const roots = desk ? changed : changed.filter((k) => k !== '--accent' && k !== '--bg');
  if (roots.length) out.push(...both('', roots, full.light, full.dark));
  if (!desk && changed.includes('--accent')) {
    const [a, b] = madeAccent(look);
    out.push(...both('.made-page', ['--accent'], { '--accent': a }, { '--accent': b }));
  }
  if (Object.keys(look.all).length) out.push(`:root { ${lines(look.all)} }`);
  const off = desk ? `:not(${KEEPS} *)` : '',
    at = desk ? '.card-root' : ':is(.card-root, .made-page body)',
    two = (part) => `:is([data-part="${part}"], [data-part^="${part}/"])`;
  const settings = (name) => {
    const base = baseOf(name);
    return name === base ? look.parts[name] : { ...look.parts[base], ...look.parts[name] };
  };
  const box = look.parts['text-box'],
    button = look.parts.button;
  // As weak as card.css says it (:where), so a button or field with a style of its own, like a pad or a key of a piano, keeps that.
  if (box) out.push(...partCss(`:where(${at} ${FIELD}${off})`, box, { typed: true }));
  if (button) {
    out.push(
      ...partCss(`:where(${at} ${WORDED}:not(.card-go, :hover)${off})`, { edge: button.edge, fill: button.fill }),
      ...partCss(`:where(${at} ${WORDED}${off})`, { ...button, edge: undefined, fill: undefined }),
    );
  }
  if (look.parts['button/main'])
    out.push(...partCss(`${at} button.card-go:not(.icon)${off}`, settings('button/main'), { main: true }));
  if (!desk) {
    // An element that says which part it is.
    if (button) out.push(...partCss(two('button'), button));
    for (const [name, base] of LOOK_VARIANTS)
      if (look.parts[name])
        out.push(
          ...partCss(
            `${base === 'text-box' ? FIELD : ''}[data-part="${name}"]${base === 'text-box' ? '' : ':not(.icon)'}`,
            settings(name),
            { typed: base === 'text-box' },
          ),
        );
    const mine = new Set(names);
    for (const name of ownNames(look))
      if (mine.has(name))
        out.push(...partCss(name.includes('/') ? `[data-part="${name}"]` : two(name), settings(name), { typed: true }));
  } else {
    const keep = [...changed, ...Object.keys(look.all)];
    // The accent stays the card's or the board's: readable() made it strong enough on Hetu's own backgrounds too.
    const colours = Object.keys(LOOK_COLOURS).filter((k) => k !== '--accent' && k !== '--theme'),
      sizes = lines(
        Object.fromEntries(Object.entries(LOOK_SIZES).map(([k, v]) => [k, `${v[0]}${k === '--fade' ? 'ms' : 'rem'}`])),
      );
    if (keep.length)
      out.push(
        ...both(
          ` ${KEEPS}`,
          colours,
          own(0),
          own(1),
          `${sizes} --tint: color-mix(in oklab, var(--fg) 7%, transparent); --go-fg: var(--surface);`,
        ),
        `:where(${KEEPS}) { color: var(--fg); }`,
      );
    // The marks in the bar that warn (unlocked, trusted, safe mode) have no background of their own, and the bar's is the look's.
    if (keep.length)
      out.push(
        '.few-turn[data-own-look], .trusted[data-own-look] { background: var(--surface); }',
        '.few-turn[data-own-look]:is(:hover, :focus-visible), .trusted[data-own-look]:is(:hover, :focus-visible, [aria-expanded="true"]) { background: linear-gradient(var(--tint), var(--tint)), var(--surface); }',
      );
    if (changed.includes('--accent')) out.push(...both(' .bar > [data-own-look]', ['--accent'], own(0), own(1)));
    // The size of words is handed down as it came out on the page, so a window says it again.
    if (look.all['--t-0'])
      out.push(
        ':where(dialog, [role="dialog"], [role="alertdialog"]):where(:not(.panel, .search, .dress, .note-large, .items-choose)) { font-size: var(--t-0); }',
      );
  }
  return out.join('\n');
}
/** What the kit's charts are drawn with (kit.js), or null. */
export const chartLook = (raw) => cleanLook(raw)?.parts.chart || null;
/** And its notes of music, or null. */
export const notesLook = (raw) => cleanLook(raw)?.parts.notes || null;
/** Which of these names of someone's own stand in a card's code, or stand there as the part of a variant. words: what partsNamed found in it. */
export const namesFor = (look, words = []) =>
  ownNames(look).filter((n) => words.some((w) => w === n || w.startsWith(`${n}/`)));
/** The names a card's code marks parts with, as they stand in it. Only code that says data-part or dataset.part has any. */
export function partsNamed(code) {
  if (!/data-part|dataset\s*\.\s*part\b/.test(code)) return [];
  const found = new Set();
  for (const m of String(code).matchAll(/["'`=]([a-z][a-z0-9-]{0,31}(?:\/[a-z][a-z0-9-]{0,31})?)(?=["'`\s>])/g)) {
    if (isOwnName(m[1])) found.add(m[1]);
    if (found.size >= 300) break;
  }
  return [...found];
}
