// A control that a cord moves, and how it shows that: a slider that a number comes into is a cord that ends in a socket, in the colour of the card it
// comes from ([data-driven] in card.css). Hetu's own cards use it, and so does the page of every custom card (made-frame.js), so nothing here needs another file.

const isRange = (e) => e.matches('input[type="range"]');
const endsOf = (e) => [Number(e.min || 0), Number(e.max || 100)];
/** Where a slider is, from 0 to 1, and its value at such a place. */
export function placeOf(e) {
  const [low, high] = endsOf(e);
  return high > low ? (Number(e.value) - low) / (high - low) : 0;
}
export function valueAt(e, n) {
  const [low, high] = endsOf(e);
  return String(low + (high - low) * n);
}

/**
 * Show a control as moved by a cord, or as free again. how: 'number' (it's set by what comes in, so the hand leaves it alone), 'text' (the same, for a
 * field or a list), 'trigger' or 'list' (a cord plays it or steps it on, and so may the hand), or '' for free. colour: of the card the cord comes from.
 * Call it again when its value changed: the cord is drawn as far as the thumb.
 */
export function showDriven(e, how = '', colour = '') {
  const was = e.dataset.driven || '',
    held = how === 'number' || how === 'text';
  if (was !== how) {
    if (how) e.dataset.driven = how;
    else delete e.dataset.driven;
    if (held !== (was === 'number' || was === 'text')) {
      // Inert, a press goes on to what's behind it, so that it can be answered with where the value comes from.
      e.inert = held;
      if (isRange(e)) e.disabled = held;
    }
    if (!how) for (const k of ['--by', '--at']) e.style.removeProperty(k);
  }
  if (!how) return;
  if (e.style.getPropertyValue('--by') !== colour) e.style.setProperty('--by', colour);
  if (!isRange(e)) return;
  const at = placeOf(e).toFixed(4);
  if (e.style.getPropertyValue('--at') !== at) e.style.setProperty('--at', at);
}

const THUMB = 16, // px across, as in card.css
  gliding = new WeakMap(); // a slider → ends its glide
/**
 * Let a slider that was just given another value be seen going there from where it was. was: that place, from 0 to 1. Only its thumb is drawn on the way
 * (--slide in card.css): its value is the new one all along and nothing is told, so what's plugged into it gets that once. A hand on it ends the glide.
 * wait: ms it stays at the old place first. Answers a function that sets that anew.
 */
export function glide(e, was, wait = 0) {
  const ms = 500;
  gliding.get(e)?.();
  const from = (was - placeOf(e)) * (e.offsetWidth - THUMB);
  if (!isRange(e) || Math.abs(from) < 1 || document.hidden || matchMedia('(prefers-reduced-motion: reduce)').matches)
    return;
  let began = performance.now() + wait,
    frame = 0;
  const end = () => {
    cancelAnimationFrame(frame);
    gliding.delete(e);
    e.style.removeProperty('--slide');
    for (const type of ['pointerdown', 'input']) e.removeEventListener(type, end);
  };
  const step = (now) => {
    const left = 1 - Math.max(0, now - began) / ms;
    if (left <= 0 || !e.isConnected) return end();
    e.style.setProperty('--slide', `${(from * (left < 0.5 ? 4 * left ** 3 : 1 - 4 * (1 - left) ** 3)).toFixed(1)}px`);
    frame = requestAnimationFrame(step);
  };
  gliding.set(e, end);
  for (const type of ['pointerdown', 'input']) e.addEventListener(type, end);
  step(performance.now());
  return (soon) => {
    began = performance.now() + soon;
  };
}

/** In a custom card's page: its sliders that an agent or an Undo moved. */
export function makeGlides() {
  const HELD = 2500, // ms a slider of a page that started anew waits for the desk's word at most
    SHOWS = 350; // ms until such a page is seen, after that word
  const held = new Map(); // name → sets when its glide begins
  let old = new Map(); // where the controls were before the page started anew, by name
  /** This control is there now. It's held at its old place once the card's own code has given it its value, before
   *  anything is drawn, and glides when the page is seen. */
  function came(name, e) {
    const was = old.get(name);
    if (typeof was !== 'number' || !e || !isRange(e)) return;
    old.set(name, null);
    requestAnimationFrame(() => {
      held.set(name, glide(e, was, HELD));
      setTimeout(() => held.delete(name), HELD);
    });
  }
  return {
    came,
    /** The desk says where they were. Some are there already, others come later. */
    from(was, find) {
      old = new Map(was);
      for (const name of old.keys()) came(name, find(name));
    },
    /** all: [[name, where it was]], from the desk. */
    go(all, find) {
      for (const [name, was] of all) {
        const e = find(name);
        if (held.has(name)) held.get(name)?.(SHOWS);
        else if (e && isRange(e)) glide(e, was);
        held.delete(name);
      }
    },
  };
}

/** Which of the held controls in here is at this point of the window. A finger may miss a thin one a little. */
export const heldAt = (root, x, y, near = 6) =>
  [...root.querySelectorAll(':is([data-driven="number"], [data-driven="text"])')].find((e) => {
    const r = e.getBoundingClientRect();
    return r.width && x >= r.x - near && x <= r.right + near && y >= r.y - near && y <= r.bottom + near;
  }) || null;

/** In a custom card's page: tell(inlet, [x, y]) at a press on a control that's held. named(e): the name hetu.control gave it, if it did. */
export function onHeld(named, tell) {
  addEventListener(
    'click',
    (e) => {
      const it = e.isTrusted && heldAt(document, e.clientX, e.clientY),
        name = it && named(it);
      if (it) tell(name === undefined ? it.dataset.inlet : `at-${name}`, [e.clientX, e.clientY]);
    },
    true,
  );
}

/** In a custom card's page: its elements with data-inlet, which show what comes into that inlet. A slider moves by itself; what the card does with the value is up to its code. */
export function makeInlets(root = document) {
  const own = new WeakMap(); // a slider → where the hand had it
  let by = {}; // the inlets that something comes into → the colour of the card it comes from
  const all = (name) => [...root.querySelectorAll('[data-inlet]')].filter((e) => e.dataset.inlet === name);
  const mark = (name) => {
    for (const e of all(name)) showDriven(e, Object.hasOwn(by, name) ? (isRange(e) ? 'number' : 'text') : '', by[name]);
  };
  const put = (e, value) => {
    e.value = value;
    e.dispatchEvent(new Event('shown')); // for its marks and its words (kit.js); no 'input', which would be a hand
  };
  return {
    /** A number came in. Before the card's own code hears of it, so a card with a scale of its own can place the slider otherwise. */
    came(name, n) {
      for (const e of all(name)) {
        if (!isRange(e)) continue;
        if (!own.has(e)) own.set(e, e.value);
        put(e, valueAt(e, n));
      }
      mark(name);
    },
    mark,
    /** These are the inlets that something comes into now: name → colour. A slider whose number stopped goes back to where the hand had it. */
    use(now) {
      const before = Object.keys(by);
      by = now;
      for (const name of new Set([...before, ...Object.keys(now)])) {
        if (!Object.hasOwn(now, name))
          for (const e of all(name))
            if (own.has(e)) {
              put(e, own.get(e));
              own.delete(e);
            }
        mark(name);
      }
    },
  };
}

/** In a custom card's page: where something is and how round its corners are, for the desk. */
export function boxOf(e) {
  const r = e?.getBoundingClientRect();
  return r?.width
    ? { at: [r.x, r.y, r.width, r.height], round: parseFloat(getComputedStyle(e).borderTopLeftRadius) || 0 }
    : {};
}

/** In a custom card's page: its settings that have a value of their own for the shape of screen on show ([data-own] in guide/shape.css). control(name): what hetu.control
 *  named so. A setting goes by the name it's saved under, so that has to be its control's name or its id. post: tells the desk { own: name, at: [x, y] } at a press on its words, and
 *  { named } what the settings are called here. */
export function makeOwn(control, post) {
  let own = {}, // name → [its own value, the one every shape shares]
    marked = new Map(); // the elements that show it → their names
  const touched = new WeakSet(); // what a hand changed here
  const find = (name) =>
    control(name) || [...document.querySelectorAll('input, select, textarea')].find((e) => e.id === name);
  const wordsOf = (e) => e.closest('label') || (e.id && document.querySelector(`label[for="${CSS.escape(e.id)}"]`));
  function mark() {
    const now = new Map();
    for (const [name, [its, shared]] of Object.entries(own)) {
      const e = find(name);
      if (!e) continue;
      now.set(e, name);
      if (e.dataset.own !== '') e.dataset.own = '';
      const [low, high] = isRange(e) ? endsOf(e) : [0, 0],
        near = Math.abs(Number(e.value) - its) <= (high - low) / 50, // or the card saves it on another scale than the slider's
        at =
          near && typeof shared === 'number' && shared >= low && shared <= high ? (shared - low) / (high - low) : null;
      if (at === null) e.style.removeProperty('--wide');
      else if (e.style.getPropertyValue('--wide') !== at.toFixed(4)) e.style.setProperty('--wide', at.toFixed(4));
    }
    for (const e of marked.keys())
      if (!now.has(e)) {
        delete e.dataset.own;
        e.style.removeProperty('--wide');
      }
    marked = now;
  }
  addEventListener(
    'click',
    (e) => {
      if (!e.isTrusted || !marked.size || e.target.closest?.('input, select, textarea, button, a')) return;
      for (const [x, name] of marked)
        if (wordsOf(x)?.contains(e.target)) {
          e.preventDefault(); // or a list would open as well
          return post({ own: name, at: [e.clientX, e.clientY] });
        }
    },
    true,
  );
  for (const type of ['input', 'change']) addEventListener(type, (e) => touched.add(e.target), true);
  const calls = (e) => {
    const words = e && wordsOf(e);
    return ((words?.querySelector('span') || words)?.textContent || e?.ariaLabel || '').trim().slice(0, 40);
  };
  return {
    /** own: this shape's values. names: those of every shape. */
    use({ own: now, names }) {
      own = now;
      mark();
      if (names.length) post({ named: Object.fromEntries(names.map((n) => [n, calls(find(n))])) });
    },
    /** Of what it saves, the settings that nobody touched. */
    untouched: (value) =>
      value && typeof value === 'object'
        ? Object.keys(value).filter((k) => {
            const e = find(k);
            return e && !touched.has(e);
          })
        : [],
    mark,
  };
}
