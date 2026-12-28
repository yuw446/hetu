// Other people's pointers, on the board that's shown to friends and on the page those have (src/friends/meet.js, which gets this file put in: so it can't import anything).
// Each is an arrow with a name. A finger is a ring, since it has no arrow. They stand on the board, so that it can be moved without touching them, and stay as large at any zoom.
/** How far beside a card a place still counts as by it, in its own widths and heights. */
export const REACH = 1;
const LOOKS = 8, // colours, in pointers.css
  FADE = 250; // ms, as there

/** The place x, y among these boxes, [{ id, x, y, w, h }], the one in front last: { card, x, y } on the one it's in or the nearest, or null when none is near. */
export function placeAmong(boxes, x, y) {
  let best = null,
    least = Infinity;
  for (const b of boxes) {
    const off = Math.hypot(Math.max(b.x - x, 0, x - b.x - b.w), Math.max(b.y - y, 0, y - b.y - b.h));
    if (off <= least) [best, least] = [b, off];
  }
  if (!best) return null;
  const at = { card: best.id, x: (x - best.x) / best.w, y: (y - best.y) / best.h };
  return [at.x, at.y].every((n) => n >= -REACH && n <= 1 + REACH) ? at : null;
}

const SVG = 'http://www.w3.org/2000/svg';
function draw(key) {
  const node = document.createElement('div'),
    svg = document.createElementNS(SVG, 'svg'),
    path = document.createElementNS(SVG, 'path'),
    name = document.createElement('span');
  node.className = 'pointer';
  node.dataset.look = key === 'owner' ? key : (Number(key) - 1) % LOOKS;
  svg.setAttribute('viewBox', '0 0 24 24');
  path.setAttribute('d', 'M5 4l14 6.5-6 2.2L10.5 19z');
  svg.append(path);
  node.append(svg, name);
  return { node, name, at: null };
}

/** layer: what they stand in. boxOf(card): { x, y, w, h } there, or null while it isn't to be seen. */
export function makePointers({ layer, boxOf }) {
  const all = new Map(); // a number, or 'owner' → its pointer
  let hands = new Set(); // `${whose} ${card}`: cards that say already whose hands are on them (holds.js)
  function place(p) {
    const b = p.at && boxOf(p.at.card),
      shows = !!b;
    if (shows) {
      const to = `${b.x + b.w * p.at.x}px, ${b.y + b.h * p.at.y}px`;
      // One that wasn't there comes where it is, without crossing the board.
      p.node.classList.toggle('jumps', !p.shown);
      p.node.style.transform = `translate(${to}) scale(var(--back, 1))`;
      if (!p.shown) void p.node.offsetWidth;
      p.node.classList.remove('jumps');
    }
    p.node.classList.toggle('here', shows);
    p.node.classList.toggle('told', shows && hands.has(`${p.key} ${p.at.card}`));
    p.shown = shows;
  }
  return {
    /** at: { card, x, y, down, touch, name }, or null when they point nowhere. */
    show(key, at) {
      let p = all.get(key);
      if (p && !at) {
        p.at = null;
        place(p);
        clearTimeout(p.goes);
        p.goes = setTimeout(() => {
          p.node.remove();
          all.delete(key);
        }, FADE);
      }
      if (!at) return;
      if (!p) {
        p = { ...draw(key), key };
        all.set(key, p);
        layer.append(p.node);
      }
      clearTimeout(p.goes);
      p.at = at;
      if (p.name.textContent !== at.name) p.name.textContent = at.name;
      p.node.classList.toggle('down', !!at.down);
      p.node.classList.toggle('touch', !!at.touch);
      place(p);
    },
    /** list: [{ card, by }], whose hands are on which card. Their name is on that card then, and not by their pointer too. */
    hold(list) {
      hands = new Set(list.map((x) => `${x.by} ${x.card}`));
      all.forEach(place);
    },
    /** The cards were moved, or others are to be seen. */
    again: () => all.forEach(place),
    clear(but = '') {
      for (const [key, p] of all) {
        if (key === but) continue;
        clearTimeout(p.goes);
        p.node.remove();
        all.delete(key);
      }
    },
    get size() {
      return all.size;
    },
  };
}
