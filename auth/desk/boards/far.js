// The board from far away. Under about 40% nothing on a card can be read, so what's drawn changes, as on a map: first each
// card is a shape with its icon and name, and further out the cards that belong together are one shape with one name. The
// names keep their size on the screen. The cards themselves stay where they are, out of sight, and all that runs goes on.
// The rules come first and need no page, so tests can run them.
import { OUT, isFolder, coverOf, cardsOf, frameOf, parentOf } from './folder.js';
import { groupsOf } from './stack.js';
import { roomOf } from './space.js';
import { putEdge } from '../cards/edge.js';
import { cordPaths } from './map.js';
import { LEAVES, READS } from './camera.js';
import { cameLately } from '../cords/lately.js';

/** From near to far: the cards, their shapes, the groups' shapes. */
export const NEAR = 0,
  SHAPES = 1,
  GROUPS = 2;
/** What's drawn at this zoom. was: what was drawn before; a hand that wavers at an edge doesn't flip it back and forth. Each edge is about a
 *  sixth wide, since a trackpad's pinch goes 5 to 10% with a single event. */
export function levelAt(scale, was = NEAR) {
  if (scale >= READS || (was === NEAR && scale >= LEAVES)) return NEAR;
  return scale < (was === GROUPS ? 0.2 : 0.17) ? GROUPS : SHAPES;
}

/** What stands on the board: { cards: [{ p, box, count }], frames: [{ p, box }] }. count: how many cards a folded folder has in it.
 *  leaving: the ids of cards that are being dragged out of a folder, whose frame doesn't go along. */
export function standing(layout, leaving = []) {
  const on = layout.panes.filter((p) => p.id !== OUT && !coverOf(layout, p)),
    place = ({ x, y, w, h }) => ({ x, y, w, h });
  return {
    cards: on
      .filter((p) => !p.open)
      .map((p) => ({ p, box: place(roomOf(p)), count: isFolder(p) ? cardsOf(layout, p.id).length : 0 })),
    frames: on.filter((p) => p.open).map((p) => ({ p, box: frameOf(layout, p.id, new Set(leaving)) })),
  };
}
/**
 * The cords between shapes, all those between the same two as one: [{ from, to, out, in, count }], where out and in are the first one's
 * sockets, as map.js takes them. of(id): the shape that stands for a card, or null. drawn(c): which cords count, all but the wireless ones.
 */
export function bundles(layout, of, drawn = (c) => !c.wireless) {
  const all = new Map();
  for (const c of layout.cables) {
    const from = of(c.from),
      to = of(c.to);
    if (!drawn(c) || !from || !to || from === to) continue;
    const had = all.get(`${from} ${to}`) || all.get(`${to} ${from}`);
    if (had) had.count++;
    else all.set(`${from} ${to}`, { from, to, out: `${c.from} ${c.out}`, in: `${c.to} ${c.in}`, count: 1 });
  }
  return [...all.values()];
}
/** Which of these bundles hold a cord that's lit, and its side: a Map, bundle -> side. cords: what joinedTo answers (folder.js), a Map, cord -> side. */
export function litBundles(all, cords, of) {
  const sides = new Map();
  for (const [c, side] of cords) {
    const from = of(c.from),
      to = of(c.to),
      b = all.find((x) => (x.from === from && x.to === to) || (x.from === to && x.to === from));
    if (b) sides.set(b, sides.has(b) && sides.get(b) !== side ? 'both' : side);
  }
  return sides;
}
/** A path of map.js, moved. */
const shifted = (d, dx, dy) =>
  d.replace(
    /([ML]|A\S+ \S+ 0 0 [01] )(-?[\d.]+) (-?[\d.]+)/g,
    (_, at, x, y) => `${at}${+(+x + dx).toFixed(2)} ${+(+y + dy).toFixed(2)}`,
  );
/**
 * Paths for these cords between cards, one for each (map.js). Works them out again only when a card or a cord is elsewhere: a crowded board takes a while.
 * So while cards are dragged (moving), a cord whose two ends move alike goes along as it is, and only those with one end on the way are worked out.
 */
export function makePaths(joined = false) {
  let key = '',
    paths = [],
    had = null; // what paths were for: { rooms, ways, closed }, rooms and ways by id
  const wayId = (c) => `${c.from} ${c.to} ${c.out} ${c.in}`;
  const along = (c, rooms) => {
    const way = had.ways.get(wayId(c)),
      [a, b] = [c.from, c.to].map((id) => {
        const was = had.rooms.get(id),
          now = rooms.get(id);
        return was && now && was.w === now.w && was.h === now.h ? { x: now.x - was.x, y: now.y - was.y } : null;
      });
    if (!way || !a || !b || a.x !== b.x || a.y !== b.y) return null;
    return a.x || a.y ? shifted(way, a.x, a.y) : way;
  };
  return (layout, cards, cords, closed = false, moving = false) => {
    const rooms = cards.map(({ p, box }) => ({ id: p.id, ...box })),
      now = JSON.stringify([rooms, cords, closed, moving]);
    if (now !== key) {
      const byId = new Map(rooms.map((r) => [r.id, r]));
      if (moving && had?.closed === closed) {
        paths = cords.map((c) => along(c, byId));
        const rest = cords.filter((_, i) => !paths[i]),
          fresh = rest.length ? cordPaths(layout, rooms, rest, joined, closed) : [];
        paths = paths.map((d) => d || fresh.shift());
      } else paths = cordPaths(layout, rooms, cords, joined, closed);
      key = now;
      had = { rooms: byId, ways: new Map(cords.map((c, i) => [wayId(c), paths[i]])), closed };
    }
    return paths;
  };
}
/**
 * The groups: an open folder on the board is one, with all in it, and so are cards joined by cords, directly or through others.
 * A card with no cord is one by itself. Answers [{ id, folder, ids, count }]: folder, the open folder or null; ids, the shapes in
 * it, in the order things flow; count, its cards, with those in folded folders.
 */
export function regionsOf(layout, { cards, frames } = standing(layout)) {
  const outer = (p) => {
    let top = null;
    for (let f = parentOf(layout, p), n = 0; f && n < 99; f = parentOf(layout, f), n++) if (f.id !== OUT) top = f;
    return top;
  };
  const size = (ids) => ids.reduce((n, id) => n + (cards.find((c) => c.p.id === id).count || 1), 0);
  const folders = frames
    .filter(({ p }) => !outer(p))
    .map(({ p }) => {
      const ids = cards.filter((c) => outer(c.p) === p).map((c) => c.p.id);
      return { id: `g:${p.id}`, folder: p.id, ids, count: size(ids) };
    });
  const loose = cards.filter((c) => !outer(c.p)).map((c) => c.p),
    stands = (id) => {
      const p = layout.panes.find((x) => x.id === id);
      return p && (coverOf(layout, p) || p).id;
    };
  const cables = layout.cables
    .map((c) => ({ ...c, from: stands(c.from), to: stands(c.to) }))
    .filter((c) => c.from && c.to && c.from !== c.to);
  return [
    ...folders,
    ...groupsOf({ panes: loose, cables }).map(({ ids }) => ({
      id: `g:${ids[0]}`,
      folder: null,
      ids,
      count: size(ids),
    })),
  ];
}
/** A group's name: its folder's, its one card's, or where it begins and where it ends. */
export function regionName(region, nameOf) {
  if (region.folder) return nameOf(region.folder);
  const first = nameOf(region.ids[0]),
    last = nameOf(region.ids.at(-1));
  return first === last ? first : `${first} → ${last}`;
}
const around = (boxes) => {
  const x = Math.min(...boxes.map((b) => b.x)),
    y = Math.min(...boxes.map((b) => b.y));
  return { x, y, w: Math.max(...boxes.map((b) => b.x + b.w)) - x, h: Math.max(...boxes.map((b) => b.y + b.h)) - y };
};
/** How far apart two boxes are: of the cords between two groups, the one between the nearest cards is drawn. */
export const apart = (a, b) =>
  Math.hypot(Math.max(0, b.x - a.x - a.w, a.x - b.x - b.w), Math.max(0, b.y - a.y - a.h, a.y - b.y - b.h));
/**
 * Where names go so that none lies on another: each in the middle of its shape, or else under or over it. names: [{ box, w, h }],
 * in pixels, the most important first; clear: nothing may lie on its shape. boxes: those no name may lie on. Answers a place for each, its top left, or null where there's no room.
 */
export function placeNames(names, boxes = []) {
  const taken = [...boxes],
    GAP = 4;
  return names.map(({ box, w, h, clear }) => {
    const x = box.x + (box.w - w) / 2,
      y = box.y + (box.h - h) / 2;
    for (const at of [...(clear ? [] : [{ x, y }]), { x, y: box.y + box.h + GAP }, { x, y: box.y - h - GAP }]) {
      if (
        taken.some(
          (t) => at.x < t.x + t.w + GAP && at.x + w + GAP > t.x && at.y < t.y + t.h + GAP && at.y + h + GAP > t.y,
        )
      )
        continue;
      taken.push({ ...at, w, h });
      return at;
    }
    return null;
  });
}

/** What a shape says of its card, the most pressing first: its icon, and the words for it. */
export const SAYS = {
  trouble: ['info', 'has a problem'],
  asking: ['question', 'is asking you something'],
  awaits: ['play', 'waits for Start'],
  recording: ['record', 'is recording'],
  agent: ['spark', 'an AI is working on it'],
  working: ['power', 'is running'],
  asks: ['hand', 'waits for your yes on a card before'],
  stuck: ['laptop', 'can’t go on until its computer is ready'],
  queued: ['clock', 'waits its turn'],
  next: ['reload', 'changes once a card before it is done'],
};
/** And of a card joined to the one that's looked at. */
const JOINED = {
  self: 'is what you’re looking at',
  up: 'feeds what you’re looking at',
  down: 'is fed by what you’re looking at',
  both: 'feeds what you’re looking at, and is fed by it',
};
const NS = 'http://www.w3.org/2000/svg',
  PAD = 30; // how far a group's shape goes round its cards, in the board's units

/**
 * h: the desk's helpers. desk: { stage, layout(): what's laid out, extra(): boxes that are no cards ([{ id, title, box }]), title(p),
 * icon(p), accent(p), edge(p): its border and that border's colour (edge.js), [name, colour], says(p): a name in SAYS or null, moving(): whether cards are on their way, leaving(): the cards being dragged out of a stack, by id, takes(p): whether a dragged card would go into it, lit(): what's looked at alone and all it's joined to, { id, cards, cords, frames } as joinedTo tells it (folder.js), or null, go(ids, at): show these cards, where at was pressed, changed(level) }.
 */
export function makeFar({ el, fill, icon }, desk) {
  const svg = (tag, attrs = {}) => {
    const n = document.createElementNS(NS, tag);
    for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
    return n;
  };
  const blobs = svg('g', { class: 'far-blobs' }),
    links = svg('g', { class: 'far-links' }),
    ties = svg('g', { class: 'far-links ties' });
  const litLinks = svg('g', { class: 'far-links lit' }),
    picks = svg('g', { class: 'far-picks' }), // the chosen cards, on the groups' shapes
    marks = svg('g', { class: 'far-marks' }); // what's joined to the card that's looked at: its cords, and among groups its cards too
  const lines = svg('svg', { class: 'far-lines' }),
    shapes = el('div', { class: 'far-shapes' }),
    names = el('div', { class: 'far-names' });
  lines.append(blobs, ties, links, litLinks, marks, picks);
  const root = el('div', { class: 'far', hidden: true }, lines, shapes, names);
  desk.stage.append(root);
  let level = NEAR,
    cam = null,
    laid = 1,
    drawn = '',
    model = null,
    chosen = new Set(),
    hiding = 0,
    later = 0;
  const pathsOf = makePaths(),
    joinedOf = makePaths(true),
    airOf = makePaths(),
    nodes = new Map(),
    tags = new Map(); // a card's shape, and a group's name, by id

  const rect = ({ x, y, w, h }, attrs) => svg('rect', { x, y, width: w, height: h, rx: 12, ...attrs });
  const press = (ids) => ({
    role: 'button',
    tabindex: '0',
    onkeydown: (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        e.stopPropagation();
        desk.go(ids());
      }
    },
  });
  const mark = (says) =>
    says ? el('span', { class: `far-says ${says}`, title: SAYS[says][1] }, icon(SAYS[says][0])) : null;
  const spoken = (name, says, side) => [name, says && SAYS[says][1], JOINED[side]].filter(Boolean).join(', ');

  /** Read the board. Answers whether anything that's drawn is different now. */
  function read() {
    const layout = desk.layout(),
      { cards, frames } = standing(layout, desk.leaving()),
      at = new Map();
    for (const { p, box, count } of cards)
      at.set(p.id, {
        id: p.id,
        box,
        count,
        title: desk.title(p),
        icon: desk.icon(p),
        accent: desk.accent(p),
        edge: desk.edge(p),
        says: desk.says(p),
        folder: isFolder(p),
        takes: desk.takes(p),
      });
    for (const { p, box } of frames)
      at.set(p.id, {
        id: p.id,
        box,
        frame: true,
        title: desk.title(p),
        icon: desk.icon(p),
        accent: desk.accent(p),
        edge: desk.edge(p),
        takes: desk.takes(p),
      });
    for (const x of desk.extra()) at.set(x.id, { count: 0, says: null, ...x });
    const stands = (id) => {
      const p = layout.panes.find((x) => x.id === id),
        on = p && (coverOf(layout, p) || p).id;
      return at.has(on) ? on : null;
    };
    const regions = regionsOf(layout, { cards, frames }).filter((r) => r.ids.length),
      of = new Map(regions.flatMap((r) => r.ids.map((id) => [id, r.id])));
    const cords = bundles(layout, stands),
      closed = desk.closed(),
      moving = desk.moving(),
      paths = pathsOf(layout, cards, cords, closed, moving),
      joined = joinedOf(layout, cards, cords, closed, moving);
    cords.forEach((c, i) => {
      c.d = paths[i];
      c.whole = joined[i];
    });
    // What's looked at alone stays told apart. Its wireless cords show too, as they do near by; the others keep their way.
    const lit = desk.lit(),
      air = lit
        ? bundles(layout, stands, (c) => c.wireless && lit.cords.has(c)).filter(
            (a) => !cords.some((c) => (c.from === a.from && c.to === a.to) || (c.from === a.to && c.to === a.from)),
          )
        : [];
    if (air.length) {
      const ways = airOf(layout, cards, air);
      air.forEach((c, i) => {
        c.d = ways[i];
      });
    }
    if (lit) for (const [c, side] of litBundles([...cords, ...air], lit.cords, stands)) c.side = side;
    for (const [c, whose] of litBundles(cords, cameLately(), stands)) c.news = whose; // just plugged in
    for (const x of at.values()) {
      x.side = lit?.cards.get(x.id) || null;
      x.traced = !!lit && x.id === lit.id;
      x.away = !!lit && !x.side && !lit.frames.has(x.id);
    }
    const next = {
      lit: !!lit,
      air,
      shapes: [...at.values()],
      cords,
      ties: bundles(layout, (id) => of.get(stands(id)) || null),
      regions: regions.map((r) => {
        const mine = r.ids.map((id) => at.get(id)),
          says = Object.keys(SAYS).find((s) => mine.some((m) => m.says === s)) || null,
          head = at.get(r.folder) || mine[0];
        return {
          ...r,
          box: r.folder ? at.get(r.folder).box : around(mine.map((m) => m.box)),
          title: regionName(r, (id) => at.get(id).title),
          icon: head.icon,
          accent: head.accent,
          says,
          away: !!lit && !mine.some((m) => m.side),
          takes: [head, ...mine].some((m) => m.takes),
        };
      }),
    };
    const key = JSON.stringify(next);
    if (key === drawn) return false;
    drawn = key;
    model = next;
    model.at = at;
    model.of = of;
    return true;
  }
  /** Mark the chosen cards: their shapes, and among groups a box for each on its group's shape. */
  function choose(ids) {
    chosen = ids;
    if (level === NEAR) return;
    for (const [id, node] of nodes) node.classList.toggle('chosen', chosen.has(id));
    picks.replaceChildren(
      ...model.shapes.filter((s) => chosen.has(s.id)).map((s) => rect(s.box, s.frame ? { class: 'frame' } : {})),
    );
  }
  /** Draw what was read. */
  function build() {
    const had = new Set(nodes.keys()),
      told = (s) => (s.traced ? ' traced' : s.side && s.side !== 'self' ? ` ${s.side}` : s.away ? ' away' : '');
    // A group that fades and says something, fades less. Not by the word itself, as a card's shape does: .trouble is a box with a look of its own (desk.css).
    const faded = (r) => (!r.away ? '' : r.says && r.says !== 'awaits' ? ' away said' : ' away');
    root.classList.toggle('tracing', model.lit);
    for (const s of model.shapes) {
      had.delete(s.id);
      let node = nodes.get(s.id);
      if (!node) {
        node = el('div', { 'data-far': s.id, ...press(() => [s.id]) });
        nodes.set(s.id, node);
      }
      node.className =
        (s.frame ? 'far-frame' : `far-card${s.folder ? ' many' : ''}${s.says ? ` ${s.says}` : ''}`) +
        told(s) +
        (s.takes ? ' taking' : '');
      node.style.setProperty('--accent', s.accent);
      node.title = s.title;
      node.setAttribute(
        'aria-label',
        spoken(
          s.count > 1 ? `${s.title}, ${s.count} cards` : s.title,
          s.says,
          s.traced ? 'self' : s.side === 'self' ? null : s.side,
        ),
      );
      fill(
        node,
        el('span', { class: 'far-icon' }, icon(s.icon)),
        el('span', { class: 'far-name' }, s.title),
        s.count > 1 ? el('span', { class: 'far-count' }, `${s.count} cards`) : null,
        mark(s.says),
        s.traced
          ? null
          : ['up', 'down']
              .filter((w) => s.side === w || s.side === 'both')
              .map((w) => el('span', { class: `way ${w}`, 'aria-hidden': 'true' }, icon(w))),
      );
      putEdge(node, ...s.edge, s.id, 0.72);
      // Frames first, so that they lie under the cards in them.
      if (node.parentNode !== shapes) {
        if (s.frame) shapes.prepend(node);
        else shapes.append(node);
      }
    }
    for (const id of had) {
      nodes.get(id).remove();
      nodes.delete(id);
    }
    const box = (id) => model.at.get(id).box;
    const line = (d, count, news) =>
      svg('path', {
        d,
        'stroke-width': Math.min(6, 1.5 + (count - 1) * 0.75),
        ...(news ? { class: `news ${news}` } : {}),
      });
    links.replaceChildren(...model.cords.filter((c) => !c.side).map((c) => line(c.d, c.count, c.news)));
    litLinks.replaceChildren(
      ...[...model.cords, ...model.air]
        .filter((c) => c.side)
        .map((c) => {
          const n = line(c.d, c.count + 1);
          n.classList.add(c.side);
          return n;
        }),
    );
    ties.replaceChildren(
      ...model.ties.map((t) => {
        const far = (c) => apart(box(c.from), box(c.to)),
          ends = (c) => [model.of.get(c.from), model.of.get(c.to)],
          mine = model.cords.filter((c) => ends(c).includes(t.from) && ends(c).includes(t.to));
        return line(mine.reduce((a, b) => (far(b) < far(a) ? b : a)).d, t.count, mine.find((c) => c.news)?.news);
      }),
    );
    // One shape out of its cards and the cords between them, all drawn fat in one colour, which is then let through as a whole.
    blobs.replaceChildren(
      ...model.regions.map((r) => {
        const mine = model.cords.filter((c) => model.of.get(c.from) === r.id && model.of.get(c.to) === r.id),
          g = svg('g', { class: `far-group${faded(r)}${r.takes ? ' taking' : ''}`, 'data-far': r.id });
        const whole = svg('g', { class: 'far-whole' }),
          cards = svg('g', { class: 'far-cards' });
        whole.append(
          ...(r.folder
            ? [rect(r.box, { 'stroke-width': PAD })]
            : r.ids.map((id) => rect(box(id), { 'stroke-width': 2 * PAD }))),
          ...mine.map((c) => svg('path', { d: c.whole, 'stroke-width': PAD })),
        );
        cards.append(
          ...r.ids.map((id) => {
            const n = rect(box(id), {});
            n.style.setProperty('--accent', model.at.get(id).accent);
            return n;
          }),
        );
        g.style.setProperty('--accent', r.accent);
        g.append(whole, cards);
        return g;
      }),
    );
    marks.replaceChildren(
      ...model.shapes
        .filter((s) => s.side && (!s.frame || s.traced))
        .map((s) => rect(s.box, { class: `${s.traced ? 'traced' : s.side}${s.frame ? ' frame' : ''}` })),
    );
    const gone = new Set(tags.keys());
    for (const r of model.regions) {
      gone.delete(r.id);
      let tag = tags.get(r.id);
      if (!tag) {
        tag = el('div', { 'data-far': r.id, ...press(() => model.regions.find((x) => x.id === r.id)?.ids || []) });
        tags.set(r.id, tag);
        names.append(tag);
      }
      const count = r.count > 1 ? `${r.count} cards` : '';
      tag.className = `far-tag${r.count > 1 ? '' : ' one'}${faded(r)}`;
      tag.style.setProperty('--accent', r.accent);
      tag.title = r.title;
      tag.setAttribute('aria-label', spoken(count ? `${r.title}, ${count}` : r.title, r.says));
      fill(
        tag,
        el('span', { class: 'far-icon' }, icon(r.icon)),
        el(
          'span',
          { class: 'far-words' },
          el('span', { class: 'far-name' }, r.title),
          count ? el('span', { class: 'far-count' }, count) : null,
        ),
        mark(r.says),
      );
      tag.size = null;
    }
    for (const id of gone) {
      tags.get(id).remove();
      tags.delete(id);
    }
    choose(chosen);
  }
  /** Put everything where it is at this zoom. Only the zoom needs this: moving the board moves the whole layer. */
  function lay() {
    const s = (laid = cam.scale),
      px = (n, { x, y, w, h }) =>
        Object.assign(n.style, { left: `${x * s}px`, top: `${y * s}px`, width: `${w * s}px`, height: `${h * s}px` });
    for (const x of model.shapes) {
      const n = nodes.get(x.id),
        w = x.box.w * s,
        h = Math.max(x.frame ? 0 : 18, x.box.h * s);
      px(n, { ...x.box, y: x.box.y - (h / s - x.box.h) / 2, h: h / s });
      if (!x.frame) {
        n.classList.toggle('row', h < 46);
        n.classList.toggle('thin', h < 32);
        n.classList.toggle('bare', w < 56 && h >= 46);
        n.classList.toggle('small', s < 0.3 || h < 64);
      }
    }
    if (model.shapes.length) {
      const all = around(model.shapes.map((x) => x.box)),
        edge = 2 * PAD + 40,
        view = { x: all.x - edge, y: all.y - edge, w: all.w + 2 * edge, h: all.h + 2 * edge };
      // A box of its own that holds every line: outside it an iPad may not paint them (strands.js).
      lines.setAttribute('viewBox', `${view.x} ${view.y} ${view.w} ${view.h}`);
      px(lines, view);
    }
    if (level !== GROUPS) return;
    const order = [...model.regions].sort(
      (a, b) => (model.lit && a.away - b.away) || !!b.says - !!a.says || b.count - a.count,
    );
    for (const r of order) {
      const t = tags.get(r.id);
      t.size ||= { w: t.offsetWidth, h: t.offsetHeight };
    }
    const places = placeNames(
      order.map((r) => ({
        box: { x: r.box.x * s, y: r.box.y * s, w: r.box.w * s, h: r.box.h * s },
        clear: model.lit && !r.away,
        ...tags.get(r.id).size,
      })),
      model.shapes
        .filter((x) => x.side && !x.frame)
        .map(({ box: b }) => ({ x: b.x * s, y: b.y * s, w: b.w * s, h: b.h * s })),
    );
    order.forEach((r, i) => {
      const t = tags.get(r.id);
      t.classList.toggle('no-room', !places[i]);
      if (places[i])
        Object.assign(t.style, { left: `${Math.round(places[i].x)}px`, top: `${Math.round(places[i].y)}px` });
    });
  }
  const move = () => {
    root.style.transform = `translate(${cam.x}px, ${cam.y}px) scale(${cam.scale / laid})`;
  };

  /** The board is seen through this camera now. still: false when it glides there (desk.css moves the layer along with it). */
  function see(now, still = true) {
    const was = level,
      before = cam;
    cam = { ...now };
    level = levelAt(cam.scale, was);
    if (level === NEAR && was === NEAR) return;
    if (level !== NEAR) root.dataset.level = level; // going near, what's drawn fades as it is
    if (level !== NEAR && was === NEAR) {
      clearTimeout(hiding);
      desk.stage.classList.remove('far-leaves');
      root.hidden = false;
      read();
      build();
      // Gliding out: it begins where the cards are, and goes along.
      if (!still && before) {
        const to = cam;
        cam = before;
        root.classList.add('at-once');
        lay();
        move();
        root.getBoundingClientRect();
        root.classList.remove('at-once');
        cam = to;
      } else root.getBoundingClientRect(); // it was out of the page: seen once as it is, it fades in
      watch.observe(desk.stage, {
        subtree: true,
        childList: true,
        characterData: true,
        attributes: true,
        attributeFilter: ['class', 'hidden'],
      });
    }
    desk.stage.classList.toggle('far-off', level !== NEAR);
    if (level === NEAR) {
      // it fades where it is, over the cards that come back
      watch.disconnect();
      clearTimeout(later);
      later = 0;
      desk.stage.classList.add('far-leaves');
      hiding = setTimeout(() => {
        root.hidden = true;
        desk.stage.classList.remove('far-leaves');
      }, 900); // the fade, and time for a crowded board to begin it
    } else if (cam.scale !== laid || was !== level) lay();
    move();
    if (was !== level) desk.changed(level, was);
  }
  /** Something on the board may be different: draw it again if it is. */
  function fresh() {
    if (level === NEAR || !read()) return;
    build();
    lay();
    move();
  }
  const soon = () => {
    later ||= setTimeout(() => {
      later = 0;
      fresh();
    }, 200);
  };
  const watch = new MutationObserver((all) => {
    if (all.some((m) => !root.contains(m.target) && m.target !== desk.stage)) soon();
  });

  return {
    /** The line drawn between two shapes, as an SVG path, or null. */
    way: (a, b) =>
      level === NEAR
        ? null
        : [...model.cords, ...model.air].find((c) => (c.from === a && c.to === b) || (c.from === b && c.to === a))?.d ||
          null,
    see,
    fresh,
    /** Read the board ahead, for the first look from far: a crowded one's ways take a while. */
    ready: () => level === NEAR && read(),
    choose,
    on: () => level !== NEAR,
    level: () => level,
    /** What a press here is on: { id, group, ids, all }, or null for the empty board. all: with the cards in a group's open stack. */
    at(target) {
      const id = level !== NEAR && target.closest?.('[data-far]')?.dataset.far,
        group = id && model.regions.find((r) => r.id === id);
      return !id
        ? null
        : group
          ? {
              id,
              group: true,
              title: group.title,
              ids: group.folder ? [group.folder] : group.ids,
              all: [...(group.folder ? [group.folder] : []), ...group.ids],
            }
          : { id, group: false, ids: [id], all: [id] };
    },
  };
}
