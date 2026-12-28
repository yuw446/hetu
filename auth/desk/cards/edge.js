// A card's border: a mark Fran gives it to tell it apart, for any meaning at all. The icon and the colour say what kind of card
// it is (dress.js) and never change for a border: it's a band just outside the card, where nothing on the card moves for it, grey
// or in a colour Fran chose. What marks a card for a moment is told by its shape too, since a border can have any colour.
// One of them is drawn from the card's id: groups of joined dots as in the River Chart (chart.js), odd ones open and even ones filled.
// The sums need no page, so the server can keep to the same set (layout.js) and tests can run them.
import { openBeside, choices, COLOURS, colourCss, isColour } from './dress.js';

/** The borders a card can have, and what each is called. Without one it has only its own thin edge. */
export const EDGES = { thick: 'Thick', double: 'Double', id: 'Dots' };
export const isEdge = (name) => typeof name === 'string' && Object.hasOwn(EDGES, name);

const OWN = /^#[0-9a-f]{6}$/;
/** A border's colour: one that cards can have (but for grey, which it is without one), or any other as #rrggbb. */
export const isEdgeColour = (c) => typeof c === 'string' && (OWN.test(c) || (isColour(c) && c !== 'grey'));
const parts = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const light = (rgb) => {
  const [r, g, b] = rgb.map((n) => n / 255).map((x) => (x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
/** How far apart two colours are, light to dark: 1 for the same, 21 for black and white. */
export const contrast = (a, b) => {
  const [x, y] = [light(parts(a)), light(parts(b))].sort((m, n) => n - m);
  return (x + 0.05) / (y + 0.05);
};
/** The boards' own backgrounds, light and dark (--bg in guide/card.css). */
export const BOARDS = ['#fbfaf8', '#12110e'];
/** A colour as it's drawn on a light board and on a dark one: itself, or as much darker or lighter as it takes to be seen there. */
export const shades = (hex) =>
  BOARDS.map((bg, dark) => {
    const from = parts(hex),
      to = dark ? 255 : 0;
    for (let i = 0; ; i++) {
      const at = `#${from
        .map((n) =>
          Math.round(n + ((to - n) * i) / 50)
            .toString(16)
            .padStart(2, '0'),
        )
        .join('')}`;
      if (contrast(at, bg) >= 3 || i === 50) return at;
    }
  });
export const edgeCss = (c) => (OWN.test(c) ? `light-dark(${shades(c).join(', ')})` : colourCss(c));
/** Give a card on a board a border, a colour or both: { edge, colour }, undefined for none and for grey. A colour for a card without a border gives it a thick one. */
export function edged(card, change) {
  if ('colour' in change) {
    if (change.colour) card.edgeColour = change.colour;
    else delete card.edgeColour;
    if (change.colour && !card.edge) card.edge = 'thick';
  }
  if ('edge' in change) {
    if (change.edge) card.edge = change.edge;
    else {
      delete card.edge;
      delete card.edgeColour;
    }
  }
}

const GROUPS = 7,
  MOST = 6; // MOST ** GROUPS patterns: about 280,000
/** The groups of dots a card's id stands for, each 1 to 6. Always the same for the same id. A card in a board card goes by its own id. */
export function dotsOf(id) {
  const own = String(id).split('.').at(-1);
  return Array.from({ length: GROUPS }, (_, i) => {
    let h = 2166136261 ^ Math.imul(i + 1, 7919);
    for (let j = 0; j < own.length; j++) h = Math.imul(h ^ own.charCodeAt(j), 16777619);
    h = Math.imul(h ^ (h >>> 15), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    return 1 + (((h ^ (h >>> 16)) >>> 0) % MOST);
  });
}
const STEP = 10,
  GAP = 10,
  DOT = 0.01; // from dot to dot, what a group has more before the next, and a dot, which not every browser draws at no length
/** Marks along an edge of this length, each [from, how long], as the dashes of a line that starts at the edge's own start. */
const dashed = (marks, length) =>
  marks.length
    ? {
        from: marks[0][0],
        dash: marks.flatMap(([a, long], i) => [long, (marks[i + 1]?.[0] ?? length + marks[0][0]) - a - long]),
      }
    : null;
/**
 * The same as dashes: { all, open, line }, each { dash, from }: how long a stroke, how long a gap, and so on, and where along the
 * edge the first one starts. A dot is a dash of hardly any length with round ends. Each is as long in all three, or the open dots
 * would drift off the filled ones they lie on. Alone, it's one round of the groups, which goes round a card of any size again and
 * again. For an edge of a known length it's all of them, without the dots that gone(s) leaves out: the rest stay where they are.
 */
export function dashesOf(groups, length = groups.reduce((sum, n) => sum + n * STEP + GAP, 0), gone = () => false) {
  const all = [],
    open = [],
    line = [];
  for (let at = 0, k = 0; at < length; at += groups[k % groups.length] * STEP + GAP, k++) {
    const n = groups[k % groups.length];
    let last = null; // the line that the dot before this one is on
    for (let i = 0; i < n; i++) {
      const s = at + i * STEP;
      if (s > length - 0.8 * STEP || gone(s)) {
        last = null;
        continue;
      } // nor one that would lie on the first
      all.push([s, DOT]);
      if (n % 2) open.push([s, DOT]);
      if (last) last[1] += STEP;
      else last = [s, 0];
      if (last[1] === STEP) line.push(last);
    }
  }
  return { all: dashed(all, length), open: dashed(open, length), line: dashed(line, length) };
}

// ---------- the gaps a border leaves for a card's sockets ----------
const OUT = 7,
  ROUND = 14,
  CORNER = (Math.PI * ROUND) / 2; // how far outside the card the border's middle runs (desk.css), the radius of its corners, and how long one is
const FREE = 6,
  LEAST = 24; // what stays free beside a socket, and the shortest piece of border worth drawing between two
/** How long the border's middle is round a card of this size, inside its own thin edge. It starts after the top left corner and goes clockwise, as an SVG rect does. */
export const lengthOf = ({ w, h }) => 2 * (w + h) - 8 * (ROUND - OUT) + 4 * CORNER;
/**
 * The parts of the border to leave out, each [from, to] along it, for sockets: [{ side, at, wide }], side: top, right, bottom or
 * left; at: its middle, from the card's top or left; wide: how much of the edge it takes. The last may go on past the start.
 * What's left between two of them is left out too when it's short, so that a row of sockets has no crumbs between them.
 */
export function gapsOf(size, sockets) {
  const { w, h } = size,
    length = lengthOf(size),
    bend = ROUND - OUT,
    a = w - 2 * bend,
    b = h - 2 * bend; // the straight parts, across and down
  const along = {
    top: (x) => x - bend,
    right: (y) => a + CORNER + y - bend,
    bottom: (x) => a + b + 2 * CORNER + w - bend - x,
    left: (y) => 2 * a + b + 3 * CORNER + h - bend - y,
  };
  const each = sockets
    .map(({ side, at, wide }) => {
      const from = along[side](at) - wide / 2 - FREE;
      return [(from + length) % length, wide + 2 * FREE];
    })
    .sort((x, y) => x[0] - y[0]);
  const gaps = [];
  for (const [from, long] of each) {
    const last = gaps.at(-1);
    if (last && from - last[1] < LEAST) last[1] = Math.max(last[1], from + long);
    else gaps.push([from, from + long]);
  }
  while (gaps.length > 1 && gaps[0][0] + length - gaps.at(-1)[1] < LEAST) {
    const first = gaps.shift(),
      last = gaps.at(-1);
    last[1] = Math.max(last[1], first[1] + length);
  }
  return gaps;
}
/** The dashes of a border without a pattern, with round ends this far past each: what the gaps leave. null: nothing. */
export function restOf(gaps, length, end) {
  return dashed(
    gaps
      .map(([, to], i) => [to + end, (gaps[i + 1]?.[0] ?? gaps[0][0] + length) - to - 2 * end])
      .filter(([, long]) => long > 0),
    length,
  );
}

const NS = 'http://www.w3.org/2000/svg';
/** The rings a border is drawn with, one over the other. size: 1 on a card, less on its shape from far away. length, gaps: how long it is and what's left out, on a card. */
function rings(name, id, { size = 1, length, gaps = [] } = {}) {
  const ring = (wide, { hollow = false, joins = false, marks, dots = false } = {}) => {
    if (marks === null) return [];
    const r = document.createElementNS(NS, 'rect'),
      set = {
        width: '100%',
        height: '100%',
        rx: ROUND * size,
        'stroke-width': wide * size,
        ...(hollow || joins ? { class: hollow ? 'hollow' : 'joins' } : {}),
        ...(marks
          ? {
              'stroke-dasharray': marks.dash.map((n) => +(n * size).toFixed(4)).join(' '),
              'stroke-dashoffset': +(-marks.from * size).toFixed(4),
            }
          : {}),
        ...(dots ? { 'stroke-linecap': 'round' } : {}),
      };
    for (const [k, v] of Object.entries(set)) r.setAttribute(k, v);
    return [r];
  };
  if (name === 'id') {
    // A dot goes when any of it would be in a gap.
    const gone = (s) => gaps.some(([from, to]) => [s, s + length].some((at) => at > from - 3.2 && at < to + 3.2)),
      { all, open, line } = length ? dashesOf(dotsOf(id), length, gone) : dashesOf(dotsOf(id));
    return [
      ...ring(1.2, { marks: line, joins: true }),
      ...ring(6.4, { marks: all, dots: true }),
      ...ring(3.6, { hollow: true, marks: open, dots: true }),
    ];
  }
  const wide = name === 'double' ? 7 : 5,
    cut = gaps.length ? { marks: restOf(gaps, length, wide / 2), dots: true } : {};
  return [...ring(wide, cut), ...(name === 'double' ? ring(3.5, { ...cut, hollow: true }) : [])];
}
/** The border as a drawing that fits itself round what it's put in (desk.css). */
export function edgeEl(name, id, size = 1) {
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('class', 'edge');
  svg.setAttribute('aria-hidden', 'true');
  svg.dataset.edge = name;
  svg.append(...rings(name, id, { size }));
  return svg;
}
/**
 * Leave gaps in a card's border for its sockets (gapsOf). size: the card's, inside its own thin edge. round: the socket for agents,
 * at the right, which comes and goes as you point at the card: the border is drawn with a gap for it and without, and desk.css shows one.
 */
export function fitEdge(node, id, size, sockets, round = null) {
  const svg = node.querySelector(':scope > .edge'),
    key = JSON.stringify([size, sockets, round]);
  if (!svg || svg.fitted === key) return;
  svg.fitted = key;
  const length = lengthOf(size),
    draw = (list) => rings(svg.dataset.edge, id, { length, gaps: gapsOf(size, list) });
  if (!round) return svg.replaceChildren(...draw(sockets));
  svg.replaceChildren(
    ...[
      ['whole', sockets],
      ['parted', [...sockets, round]],
    ].map(([name, list]) => {
      const g = document.createElementNS(NS, 'g');
      g.setAttribute('class', name);
      g.append(...draw(list));
      return g;
    }),
  );
}
/** Give an element the border, or take it away. It goes first, under whatever else hangs outside the card. */
export function putEdge(node, name, colour, id, size = 1) {
  const had = [...node.children].find((x) => x.classList.contains('edge'));
  const wear = (svg) => {
    if (colour) svg.style.setProperty('--edge', edgeCss(colour));
    else svg.style.removeProperty('--edge');
  };
  if ((had?.dataset.edge || '') === (name || '')) {
    if (had) wear(had);
    return;
  }
  had?.remove();
  node.classList.toggle('edged', !!name);
  if (name) {
    const svg = edgeEl(name, id, size);
    wear(svg);
    node.prepend(svg);
  }
}

/**
 * Choose the border and its colour, beside the card. They change as you press. id: the card the drawings are of; now: { edge, colour },
 * each undefined for none and null where the cards differ; count: how many cards get it. set({ edge }), set({ colour }) or both.
 */
export function openEdge({ el, iconButton, title, id, count = 1, beside, now, set, restore }) {
  const chosen = { ...now },
    about = count > 1 ? `Border of ${count} cards` : 'Border';
  const sample = (name) => {
    const card = el('span', { class: 'edge-card' });
    putEdge(card, name, null, id, 0.72);
    return el('span', { class: 'edge-way' }, card, el('span', {}, EDGES[name] || 'None'));
  };
  // Taken off and put back on while this is open, a border keeps its colour.
  const ways = choices(
    el,
    'Border',
    'dress-icons edge-ways',
    [undefined, ...Object.keys(EDGES)].map((name) => ({
      value: name,
      label: EDGES[name] || 'None',
      draw: sample(name),
    })),
    now.edge,
    (edge) => {
      chosen.edge = edge;
      set({ ...(chosen.colour === null ? {} : { colour: chosen.colour }), edge });
    },
  );
  const paint = (colour) => {
    chosen.colour = colour;
    if (colour && chosen.edge === undefined) {
      chosen.edge = 'thick';
      ways.mark('thick');
    }
    set({ colour });
    show();
  };
  const colours = choices(
    el,
    'Colour',
    'dress-colours',
    [
      { value: undefined, label: 'Grey', style: { '--c': colourCss('grey') } },
      ...Object.keys(COLOURS)
        .filter(isEdgeColour)
        .map((c) => ({ value: c, label: c[0].toUpperCase() + c.slice(1), style: { '--c': colourCss(c) } })),
    ],
    now.colour,
    paint,
  );
  const pick = el('input', {
      type: 'color',
      'aria-label': 'Any other colour',
      oninput: () => {
        colours.mark(pick.value);
        paint(pick.value);
      },
    }),
    own = el('label', { class: 'edge-own', title: 'Any other colour' }, pick);
  const show = () => {
    const c = chosen.colour,
      mine = !!c && OWN.test(c);
    if (c) ways.root.style.setProperty('--edge', edgeCss(c));
    else ways.root.style.removeProperty('--edge');
    own.classList.toggle('on', mine);
    if (mine) {
      own.style.setProperty('--c', edgeCss(c));
      pick.value = c;
    }
  };
  pick.value = COLOURS.blue[0];
  show();
  const { root, close } = openBeside(
    {
      el,
      title: about,
      label: count > 1 ? about : `Border of ${title}`,
      beside,
      restore,
      head: [iconButton('close', 'Close', () => close())],
    },
    el(
      'p',
      { class: 'dress-about' },
      count > 1
        ? 'To tell cards apart, for any meaning you like. The dots differ on each card.'
        : 'To tell cards apart, for any meaning you like. The dots are this card’s alone.',
    ),
    ways.root,
    el('div', { class: 'edge-colours' }, colours.root, own),
  );
  ways.root.querySelector('[tabindex="0"]').focus({ preventScroll: true });
  return root;
}
