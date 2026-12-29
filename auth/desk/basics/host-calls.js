// The calls of the SDK (custom/sdk.js) that an open card has in the desk beside those of cords and saving, which host.js has. They do what they do in a sealed
// page (custom/made-frame.js), and test/basics/calls.test.js holds the two lists against each other.
//
// Some answer as they do for a card without the thing they're for, since an open card's file can't state it yet (readCard in src/basics/basics.js refuses it):
// sites to ask (fetch), a data part (draw, tell), and an item (item, photo).
import { SDK } from '../custom/sdk.js';
import { drawNotes } from '../shared/kit.js';
import { valueAt } from '../shared/driven.js';
import { callCard } from './called.js';

const NAME = /^[a-z0-9_]{1,19}$/,
  NAMING = 250; // ms: code that counts in its name doesn't redraw the bar with every frame

/** run: { root, stops, alive(fn), broke(error) } of one run of the card's code. */
export function makeCalls(id, { root, stops, alive, broke }) {
  const controls = new Map(), // name → { el, set, now: what a cord set it to last, own: where the hand had it }
    backs = []; // what to call when it's seen again
  let sight = null,
    seen = true,
    next = '',
    naming = 0;
  const elOf = ({ el }) => (typeof el === 'string' ? root.querySelector(el) : el) || null,
    typeOf = (e) =>
      ({ BUTTON: 'trigger', SELECT: 'list', TEXTAREA: 'text' })[e?.tagName] ||
      (e?.matches('input:not([type]), input[type="text"], input[type="search"]') ? 'text' : 'number'),
    wrong = (text) => broke(new Error(text));

  /** Watch whether the card is in sight, once its code asks. Folded, tucked away or scrolled off, it isn't. */
  function watch() {
    if (sight) return;
    sight = new IntersectionObserver((all) => {
      const now = all.at(-1).isIntersecting,
        back = now && !seen;
      seen = now;
      if (back) for (const fn of backs) fn();
    });
    sight.observe(root);
    stops.add(() => sight.disconnect());
  }
  /** Give a control a value as a hand would, so that the card hears of it. */
  function put(e, value) {
    e.value = value;
    e.dispatchEvent(new Event('input', { bubbles: true }));
  }

  const api = {
    sdk: SDK,
    notes: (x, list) => drawNotes(x, list),
    get seen() {
      watch();
      return seen;
    },
    whenSeen(fn) {
      if (typeof fn !== 'function') return wrong('hetu.whenSeen takes a function.');
      watch();
      backs.push(alive(fn));
    },
    name(text) {
      next = text;
      if (naming) return;
      naming = setTimeout(() => {
        naming = 0;
        callCard(id, next);
      }, NAMING);
    },
    size() {}, // it begins at the size its file states
    /** A slider, or whatever set does, that a cord can move. The board gives it a socket when CONTROLS in cords/patch.js names it for this kind of card. */
    control(name, how) {
      name = String(name);
      if (!NAME.test(name))
        return wrong(
          `hetu.control: "${name.slice(0, 40)}" can’t be a control’s name: use up to 19 lowercase letters, digits or _.`,
        );
      const was = controls.get(name);
      if (was) elOf(was)?.removeAttribute('data-control');
      if (!how) return void controls.delete(name);
      const c = { el: how.el, set: typeof how.set === 'function' ? alive(how.set) : null },
        e = elOf(c);
      if (!e && !c.set) return wrong(`hetu.control: "${name}" needs el, the element it is, or set, what it does.`);
      if ((how.type || typeOf(e)) !== 'number')
        return wrong(`hetu.control: "${name}": in the desk, a cord can only move a number so far.`);
      if (was && elOf(was) === e) Object.assign(c, { now: was.now, own: was.own });
      controls.set(name, c);
      if (e) e.dataset.control = `at-${name}`; // where its socket goes (cords/drawing.js)
    },
    /** Checked as in a sealed page, and that's all: X-ray doesn't point at the parts of an open card yet. */
    display(name, how) {
      name = String(name);
      if (!NAME.test(name))
        return wrong(
          `hetu.display: "${name.slice(0, 40)}" can’t be a display’s name: use up to 19 lowercase letters, digits or _.`,
        );
      if (how && !elOf(how)) wrong(`hetu.display: "${name}" needs el, the element that shows it.`);
    },
    fetch(url) {
      let host;
      try {
        host = new URL(String(url)).host;
      } catch {
        return Promise.reject(new Error('hetu.fetch: give a whole address, like https://api.example.com/path.'));
      }
      return Promise.reject(new Error(`hetu.fetch: ${host} isn’t in this artifact’s hosts.`));
    },
    draw() {},
    tell() {},
    item: (fn) => void Promise.resolve(null).then(alive(fn)),
    photo() {},
  };
  stops.add(() => clearTimeout(naming));

  return {
    api,
    /** Move the controls that a cord goes into. into(inlet): the number that comes, from 0 to 1, or null. */
    drive(into) {
      for (const [name, c] of controls) {
        const n = into(`at-${name}`),
          e = elOf(c);
        if (n === (c.now ?? null) || (!e && !c.set)) continue; // or its element is gone from the card
        c.now = n;
        if (c.set) c.set(n);
        else if (n !== null) {
          c.own ??= e.value;
          put(e, valueAt(e, n));
        } else {
          put(e, c.own);
          delete c.own;
        }
      }
    },
    /** Show which ones a cord moves. show(element, inlet): the desk's own way to (cords/drives.js). */
    mark(show) {
      for (const [name, c] of controls) {
        const e = elOf(c);
        if (e) show(e, `at-${name}`);
      }
    },
  };
}
