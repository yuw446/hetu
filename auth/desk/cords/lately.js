// The cords that were just changed: one plugged in is lit, and one that was pulled stays a moment as a dashed line where it ran.
//
// A person's own change shows briefly, in the board's colour. One made elsewhere, by an agent or on another device, has the agents' colour and waits to be
// seen: its time runs only while some of it is in view. A cord between two cards that came together isn't marked, since the cards themselves are the news.
import { coverOf } from '../boards/folder.js';
import { roomOf } from '../boards/space.js';
import { fleeting } from '../boards/fleeting.js';
import { icon } from '../shared/icons.js';
import { routes, roundPath } from './route.js';
import { READS, fit } from '../boards/camera.js';

const STAYS = { theirs: 4000, mine: 1200 }, // ms in view
  LOOKS = 200, // ms between looks at what's in view
  ENOUGH = 40, // px of a cord on the screen that count as seeing it
  APART = 18, // how wide a pulled cord counts, so that it keeps clear of the light behind a new one from the same socket
  BAR = 8000; // ms the bar stands once everything was seen
export const keyOf = (c) => `${c.from} ${c.out} ${c.to} ${c.in}`;

/** What's different between two layouts, as [{ key, cable, gone }]: the cords worth a mark. */
export function rewiring(was, now) {
  const before = new Map(was.cables.map((c) => [keyOf(c), c])),
    after = new Map(now.cables.map((c) => [keyOf(c), c])),
    had = new Set(was.panes.map((p) => p.id)),
    has = new Set(now.panes.map((p) => p.id));
  return [
    ...[...before]
      .filter(([k, c]) => !after.has(k) && has.has(c.from) && has.has(c.to))
      .map(([key, cable]) => ({ key, cable, gone: true })),
    ...[...after]
      .filter(([k, c]) => !before.has(k) && (had.has(c.from) || had.has(c.to)))
      .map(([key, cable]) => ({ key, cable, gone: false })),
  ];
}
/** Of these cords that changed, the ones no line shows: the card they go to says it instead (boards/changed.js). */
export function unshown(layout, cords, phone = false) {
  const stands = (id) => {
    const p = layout.panes.find((x) => x.id === id);
    return p && (coverOf(layout, p)?.id || id);
  };
  return cords.filter((c) => phone || c.wireless || !stands(c.from) || stands(c.from) === stands(c.to));
}
/** The change in words. */
export function saysOf(marks) {
  const gone = marks.filter((m) => m.gone).length,
    come = marks.length - gone,
    cords = (n) => `${n} cord${n === 1 ? '' : 's'}`;
  if (!gone) return `${cords(come)} plugged in`;
  return come ? `${cords(come)} plugged in, ${gone} unplugged` : `${cords(gone)} unplugged`;
}
/** How much of a way lies in a box, in the way's own units. Cords run straight along the grid. */
export function within(points, { x, y, w, h }) {
  let sum = 0;
  for (let i = 1; i < points.length; i++) {
    const [a, b] = [points[i - 1], points[i]],
      over = (k, from, size) => Math.min(Math.max(a[k], b[k]), from + size) - Math.max(Math.min(a[k], b[k]), from),
      [dx, dy] = [over('x', x, w), over('y', y, h)];
    if (dx >= 0 && dy >= 0) sum += dx + dy;
  }
  return sum;
}

const waiting = new Map(); // a board's id → what changed on it elsewhere and wasn't seen yet: key → mark
let marks = new Map(); // of the board that's open: key → mark
let whose = 'mine'; // who made the change that's drawn next
/** The new cords that are marked now, for the board from far away (boards/far.js): a Map, cord → 'theirs' or 'mine'. */
export const cameLately = () => new Map([...marks.values()].filter((m) => !m.gone).map((m) => [m.cable, m.whose]));
/** What's drawn next was changed by them: 'theirs' or 'mine'. */
export const changedBy = (who) => {
  whose = who || 'mine';
};
/** A board that isn't open was changed elsewhere: its marks wait until somebody opens it. */
export function changedAway(id, was, now) {
  const marks = waiting.get(id) || new Map();
  for (const m of rewiring(was, now)) marks.set(m.key, { ...m, whose: 'theirs', left: STAYS.theirs });
  if (marks.size) waiting.set(id, marks);
}

/**
 * desk: { board(), ui, el, fill, iconButton, PHONE, S, paneById, flyTo, far, drawCordsNext }. drawing: from drawing.js, { portPoint, standing, cordEnds, look(cable): its { live, wide } }. look() goes first in each drawing, and drawn(paths) gives what to draw besides the cords.
 */
export function makeLately(desk, drawing) {
  const { board, ui, el, fill, iconButton, PHONE, S, paneById, flyTo } = desk;
  let last = null, // the board as it was drawn last: { id, inside, cables, layout }
    ways = new Map(), // key → the points it runs along now
    timer = 0;

  /** Find what changed since the last drawing. */
  function look() {
    const { id, inside, layout } = board(),
      by = whose;
    if (last?.id !== id || last.inside !== inside) {
      if (last && last.id !== id) for (const [k, m] of marks) if (m.whose === 'mine') marks.delete(k);
      marks = waiting.get(id) || new Map();
      waiting.delete(id);
      if (last && last.id !== id && last.marks.size) waiting.set(last.id, last.marks);
      last = { id, inside, cables: layout.cables, panes: layout.panes, marks };
      ui.rewired.hidden = true;
      if (marks.size) soon(true);
    } else if (last.cables !== layout.cables) {
      const news = rewiring(last, layout);
      for (const m of news) marks.set(m.key, { ...m, whose: by, left: STAYS[by] });
      if (news.length) soon(by === 'theirs');
    }
    last.cables = layout.cables;
    last.panes = layout.panes;
    whose = 'mine';
  }

  let ghosts = { at: '', ways: new Map() }; // the ways of the pulled cords, found again only when an end of one moved
  /** key → the points it ran along. All at once, since finding a way looks at every cord. */
  function ghostWays() {
    const list = [];
    for (const { key, cable, gone } of marks.values()) {
      const a = gone && drawing.portPoint(cable.from, 'out', cable.out),
        b = gone && drawing.portPoint(cable.to, 'in', cable.in);
      if (a && b) list.push({ key, cable, from: cable.from, to: cable.to, a, b, ...drawing.look(cable), wide: APART });
    }
    const at = list.map(({ key, a, b }) => [key, a.x, a.y, b.x, b.y].join(' ')).join('\n');
    if (ghosts.at !== at) {
      const all = list.length ? routes(drawing.standing(), [...drawing.cordEnds(), ...list]).slice(-list.length) : [];
      ghosts = { at, ways: new Map(list.map((c, n) => [c.key, all[n]])) };
    }
    return ghosts.ways;
  }
  /** What lies under the cords: a light behind each new one, and the ways of those that were pulled. The descriptions are keep.js's. */
  function drawn(paths) {
    ways = new Map();
    if (!marks.size) return { list: [], ways: [] };
    const list = [],
      pulled = ghostWays();
    for (const m of marks.values()) {
      const path = !m.gone && paths.find((c) => c.key === m.key),
        points = m.gone ? pulled.get(m.key) : path?.points;
      if (!points) continue;
      ways.set(m.key, points);
      list.push({
        key: `${m.key} ${m.gone ? 'pulled' : 'lit'}`,
        tag: 'g',
        attrs: { class: `cord-${m.gone ? 'pulled' : 'lit'} ${m.whose}` },
        style: { '--wide': `${path?.look?.width ?? 2}px` },
        kids: [{ tag: 'path', attrs: { d: path?.d ?? roundPath(points) } }],
      });
    }
    return { list, ways: list.length ? [...ways.values()].map((points) => ({ points })) : [] };
  }
  const classOf = (key) => {
    const m = marks.get(key);
    return m && !m.gone ? ` lately ${m.whose}` : '';
  };

  // ---------- how long a mark stands, and the bar that tells of more than one ----------
  const inView = (m) => {
    const cam = board().layout.camera,
      r = ui.stage.getBoundingClientRect(),
      points = ways.get(m.key),
      box = { x: -cam.x / cam.scale, y: -cam.y / cam.scale, w: r.width / cam.scale, h: r.height / cam.scale };
    return !!points && within(points, box) * cam.scale >= ENOUGH;
  };
  const theirs = () => [...marks.values()].filter((m) => m.whose === 'theirs');
  const away = () => document.hidden || S.focused,
    hides = () => away() || desk.far.on();
  let tells = false; // a change made elsewhere came in, and the bar hasn't been weighed for it
  function soon(news = false) {
    tells ||= news;
    timer ||= setTimeout(step, LOOKS);
  }
  function step() {
    timer = 0;
    if (PHONE.matches) return void marks.clear(); // no cords are drawn there: the card says it
    if (tells && !document.hidden) {
      tells = false;
      const all = theirs();
      if (all.length > 1 || all.some((m) => !inView(m))) showBar(all);
    }
    let gone = false;
    if (!away())
      for (const [k, m] of marks) {
        if (desk.far.on() ? m.whose === 'theirs' : ways.has(k) && !inView(m)) continue;
        // One that no line shows, as between two cards of a closed stack, has nothing to wait for.
        m.left -= LOOKS;
        if (m.left <= 0) gone = marks.delete(k);
      }
    if (gone) desk.drawCordsNext();
    showWay();
    if (marks.size) soon();
  }
  const go = el('button', { type: 'button', class: 'picked-fold second', onclick: () => show() }, 'Show');
  /** Whoever closes the bar has heard of it, so what's still marked goes too. */
  const close = () => {
    ui.rewired.hidden = true;
    for (const m of theirs()) marks.delete(m.key);
    desk.drawCordsNext();
  };
  function showBar(all) {
    fill(
      ui.rewired,
      icon('cord'),
      el('span', { role: 'status' }, saysOf(all)),
      go,
      iconButton('close', 'Close', close),
    );
    ui.rewired.hidden = false;
    delete ui.rewired.dataset.done;
    showWay();
  }
  /** Its button is there while some of them are out of view. Once all were seen, it goes by itself. */
  function showWay() {
    if (ui.rewired.hidden) return;
    go.hidden = !theirs().some((m) => hides() || !inView(m));
    if (theirs().length || ui.rewired.dataset.done) return;
    ui.rewired.dataset.done = '1';
    fleeting(ui.rewired, BAR - STAYS.theirs, close);
  }
  /** Go to those not seen yet: as many as fit with the cards still readable, and the rest by the next press. */
  function show() {
    const l = board().layout,
      r = ui.stage.getBoundingClientRect(),
      stands = (id) => coverOf(l, paneById(id)) || paneById(id),
      ids = new Set();
    for (const m of theirs().filter((x) => !inView(x) || hides())) {
      const more = [m.cable.from, m.cable.to].filter(paneById).map((id) => stands(id).id),
        all = [...new Set([...ids, ...more])];
      if (
        ids.size &&
        fit(
          all.map((id) => roomOf(paneById(id))),
          r.width,
          r.height,
        ).scale <= READS
      )
        break;
      for (const id of more) ids.add(id);
    }
    const two = [...ids];
    // Two cards too far apart to be read together: the one it goes to, with the cord's end.
    const far =
      fit(
        two.map((id) => roomOf(paneById(id))),
        r.width,
        r.height,
      ).scale <= READS;
    if (two.length) flyTo(far ? two.slice(1, 2) : two);
  }

  return { look, drawn, classOf };
}
