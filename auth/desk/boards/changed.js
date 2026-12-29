// Showing what was changed for a person: by an agent, on another device, or by their own Undo. The card that changed gets a ring for a moment, with what
// changed in it at its foot, each control that moved is marked, and a slider is seen going to its new place (glide in shared/driven.js).
//
// It only looks: aboutToChange(cards) is called just before a card changes, by whoever changes it, and keeps what its controls say. A moment later, and a few
// times more since some of it comes from the server first, they're looked at again. The new values count at once; what's seen on the way is only drawn.
import { glide } from '../shared/driven.js';

const LOOKS = [0, 120, 400, 900, 1800, 3500], // ms after a change
  STAYS = 2600, // ms a mark stands, as the animation in changed.css
  MOST = 24; // cards at a time: with more, the board as a whole changed
const CONTROLS =
  ':is(input:not([type="hidden"], [type="file"], [type="password"]), select, textarea, button[aria-pressed], [role="switch"])';
const NOT_ITS = '.agent-ring, .changed, .leaf, .talk, .port, .pane .pane';
/** What a pane keeps and what it's called when that changed. Where a card is and how big needs no word. */
const NAMES = {
  title: 'Name',
  name: 'Name',
  on: 'On or off',
  frozen: 'Frozen',
  open: 'Opened',
  folder: 'Stack',
  ports: 'Sockets',
  blanks: 'Sockets',
  blocks: 'Sockets',
  fields: 'Fields',
  ways: 'Ways',
  by: 'Who answers',
  mind: 'Who answers',
  rounds: 'Rounds',
};
for (const k of ['icon', 'colour', 'edge', 'edgeColour']) NAMES[k] = 'Look';
const PLACE = ['x', 'y', 'w', 'h', 'z', 'folded', 'column', 'arrange', 'page', 'at'];

let desk = null;
/** its: { paneEls, stands(id): the pane that's seen for a card, made(): the custom cards, or null }. */
export const showChangesOn = (its) => {
  desk = its;
};

/** What changed in a pane, in words. */
export const partsOf = (now, was) => {
  const same = (k) => JSON.stringify(now[k]) === JSON.stringify(was[k]);
  const keys = [...new Set([...Object.keys(now), ...Object.keys(was)])].filter((k) => !PLACE.includes(k) && !same(k));
  return { any: keys.length > 0, words: [...new Set(keys.map((k) => NAMES[k]).filter(Boolean))] };
};

const labelOf = (e) => {
  if (e.matches('.ai-ask')) return 'Prompt';
  const row = e.closest('label, .card-row, .card-field'),
    text = e.getAttribute('aria-label') || row?.querySelector('span, b')?.textContent || e.title || '';
  return text.trim().replace(/\s+/g, ' ').slice(0, 40);
};
const valueOf = (e) =>
  e.matches('[type="checkbox"], [type="radio"]')
    ? String(e.checked)
    : (e.getAttribute('aria-pressed') ?? e.getAttribute('aria-checked') ?? e.value);
/** A card's own controls: name → { e, label, value, place }. Drawn again they're other nodes, so they go by their names. */
function controlsIn(node) {
  const all = new Map(),
    seen = new Map();
  for (const e of node?.querySelectorAll(CONTROLS) || []) {
    if (e.closest(NOT_ITS)) continue;
    const label = labelOf(e),
      n = (seen.get(label) || 0) + 1;
    seen.set(label, n);
    const [low, high] = [Number(e.min || 0), Number(e.max || 100)];
    all.set(`${label} ${n}`, {
      e,
      label,
      driven: !!e.dataset.driven,
      value: valueOf(e),
      place: e.type === 'range' && high > low ? (Number(e.value) - low) / (high - low) : null,
    });
  }
  return all;
}
/** The same for a custom card, whose controls are in a page of its own: name → { label, value }. */
function madeIn(id) {
  const made = desk.made();
  return new Map(
    [...(made?.controls(id) || []), ...(made?.fields(id) || [])].map((c) => [
      c.name,
      { label: c.label, value: made.valueOf(id, c.name) },
    ]),
  );
}

const watched = new Map(); // card id → what's kept of it while it's looked at
const shown = new Map(); // the pane → its ring
let touched = new WeakSet();
if (typeof addEventListener === 'function')
  addEventListener('input', (e) => e.isTrusted && watched.size && touched.add(e.target), true);

/**
 * These cards are about to change. words: what of them, if that's known; without any, a card gets its ring only once a control of it is seen to have moved.
 * mine: the person did it, with Undo, so it isn't in the agents' colour.
 */
export function aboutToChange(ids, { words = {}, mine = false } = {}) {
  if (!desk || document.hidden || ids.length > MOST) return;
  const fresh = [];
  for (const id of ids) {
    const had = watched.get(id),
      its = words[id];
    if (had) {
      if (its) had.words = [...new Set([...(had.words || []), ...its])];
      had.n++;
    } else
      watched.set(id, {
        own: controlsIn(desk.paneEls.get(id)),
        made: madeIn(id),
        words: its || null,
        mine,
        done: new Set(),
        n: 1,
      });
    fresh.push(id);
  }
  if (!fresh.length) return;
  requestAnimationFrame(() => fresh.forEach(look));
  LOOKS.slice(1).forEach((ms, i) =>
    setTimeout(() => {
      if (fresh.some((id) => watched.get(id)?.made.size)) desk.made()?.where();
      fresh.forEach(look);
      if (i === LOOKS.length - 2)
        for (const id of fresh) {
          const w = watched.get(id);
          if (w && !--w.n) watched.delete(id);
        }
      if (!watched.size) touched = new WeakSet();
    }, ms),
  );
}

/** A custom card opens again with other code. */
export function withNewCode(id, open) {
  aboutToChange([id], { words: { [id]: ['Code'] } });
  open();
}

function look(id) {
  const w = watched.get(id),
    node = desk.paneEls.get(id),
    stands = desk.stands(id);
  if (!w || !node || !stands) return;
  const moved = [];
  for (const [key, now] of controlsIn(node)) {
    const was = w.own.get(key);
    if (!was || was.value === now.value || w.done.has(key)) continue;
    if (was.driven && now.driven) continue; // it moves all the time, as the cord does
    w.done.add(key);
    if (touched.has(now.e)) continue; // a hand is on it
    if (now.place !== null && was.place !== null) glide(now.e, was.place);
    moved.push({ label: now.label, e: now.e, at: () => boxOf(now.e), pad: now.place === null ? 2 : 4 });
  }
  const made = desk.made(),
    glides = [];
  for (const [name, now] of madeIn(id)) {
    const was = w.made.get(name),
      key = `made ${name}`;
    if (!was || was.value === now.value || now.value === null || was.value === null || w.done.has(key)) continue;
    w.done.add(key);
    if (typeof was.value === 'number') glides.push([name.slice(3), was.value]);
    moved.push({ label: now.label, e: made.places(id)?.frame, at: () => madeSpot(id, name) });
  }
  if (glides.length) made.glide(id, glides);
  if (!moved.length && (!w.words || w.told)) return;
  const words = [...(w.told ? [] : w.words || []), ...moved.map((m) => m.label)].filter(Boolean);
  w.told = true;
  ring(stands, words, w.mine, moved);
}
/** Where a control is in the window: a slider with the numbers under it. */
function boxOf(e) {
  const all = [e, ...(e.closest('.card-slider')?.querySelectorAll('.card-ticks b') || [])]
      .map((x) => x.getBoundingClientRect())
      .filter((r) => r.width),
    left = Math.min(...all.map((r) => r.left)),
    top = Math.min(...all.map((r) => r.top));
  return all.length
    ? {
        left,
        top,
        width: Math.max(...all.map((r) => r.right)) - left,
        height: Math.max(...all.map((r) => r.bottom)) - top,
      }
    : null;
}
/** Where a custom card's control is in the window. */
function madeSpot(id, name) {
  const its = desk.made()?.places(id),
    at = its?.places.get(name);
  if (!at) return null;
  const r = its.frame.getBoundingClientRect(),
    k = r.width / (its.frame.clientWidth || 1);
  return { left: r.left + at.x * k, top: r.top + at.y * k, width: at.w * k, height: at.h * k };
}

/** The part of a control's place that's seen, with room round it: what's scrolled away or cut off by the card gets no mark. */
function seenOf(at, pad, e, node) {
  if (!at?.width || !e?.checkVisibility({ visibilityProperty: true })) return null;
  const k = node.getBoundingClientRect().width / (node.offsetWidth || 1) || 1,
    p = pad * k,
    r = { left: at.left - p, top: at.top - p, right: at.left + at.width + p, bottom: at.top + at.height + p };
  for (let up = e.parentElement; up; up = up === node ? null : up.parentElement) {
    if (up !== node && getComputedStyle(up).overflow === 'visible') continue;
    const b = up.getBoundingClientRect();
    r.left = Math.max(r.left, b.left);
    r.top = Math.max(r.top, b.top);
    r.right = Math.min(r.right, b.right);
    r.bottom = Math.min(r.bottom, b.bottom);
  }
  // A sliver at an edge says nothing
  return r.right - r.left > 12 * k && r.bottom - r.top > 12 * k ? r : null;
}

const make = (name, text = '') => {
  const e = document.createElement('div');
  e.className = name;
  e.textContent = text;
  return e;
};
/** What stands at the ring's foot: up to three names, and how many more. */
export const saysOf = (words) =>
  !words.length
    ? 'Changed'
    : `Changed: ${words.slice(0, 3).join(', ')}${words.length > 3 ? ` and ${words.length - 3} more` : ''}`;
function ring(node, words, mine, moved) {
  let r = shown.get(node);
  if (!r) {
    const root = make(`changed${mine ? ' mine' : ''}`),
      line = make(`changed-line${mine ? ' mine' : ''}`),
      says = make('changed-says');
    root.setAttribute('role', 'status');
    root.append(says);
    r = { root, line, says, words: new Set() };
    shown.set(node, r);
    node.append(line, root);
  } else if (r.root.parentNode !== node) node.append(r.line, r.root);
  for (const w of words) r.words.add(w);
  r.says.textContent = saysOf([...r.words]);
  const box = node.getBoundingClientRect(),
    k = box.width / (node.offsetWidth || 1) || 1;
  for (const m of moved) {
    const { pad = 4 } = m,
      at = seenOf(m.at(), pad, m.e, node);
    if (!at) continue; // on a page of the card that isn't open, or in a collapsed one
    const spot = make('changed-spot');
    Object.assign(spot.style, {
      left: `${(at.left - box.left) / k - node.clientLeft}px`,
      top: `${(at.top - box.top) / k - node.clientTop}px`,
      width: `${(at.right - at.left) / k}px`,
      height: `${(at.bottom - at.top) / k}px`,
    });
    r.root.append(spot);
  }
  clearTimeout(r.timer);
  for (const e of [r.line, r.root]) e.classList.remove('leaving');
  r.timer = setTimeout(() => {
    for (const e of [r.line, r.root]) e.classList.add('leaving');
    r.timer = setTimeout(() => {
      r.line.remove();
      r.root.remove();
      shown.delete(node);
    }, 600);
  }, STAYS);
}
