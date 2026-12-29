// Runs the code of Hetu's own open cards in the desk itself, as long as nobody changed it: the same file that a changed one starts from
// (src/basics/basics.js), with the same window.hetu, but without a page of its own to load.
//
// - It gets of the page only its own part: document finds and makes things in the card, and its timers and frames end with the card.
// - What it saves goes onto the board as the settings the card always had there, so undo, agents and older boards see no difference.
// - When those change from elsewhere (undo, an agent, a stack's front), the code hears of it when it asked to (hetu.changed), and else the card starts again with
//   them, as a custom card does.
// - A card nobody sees draws nothing, but what goes on by itself has to go on for the cards after it: so whoever reads its number runs its next frame.
import { drawChart, makeSlider } from '../shared/kit.js';
import { setIcon } from '../shared/icons.js';
import { UNIT } from '../cards/number-rules.js';
import { boardOf, savedOf } from './open-kinds.js';
import { makeCalls } from './host-calls.js';
import { forgetCalled } from './called.js';

const ONE_FRAME = 4; // ms: less than a screen of 240 pictures a second has between two

/** h: the desk's helpers { el }. pane(id): that card, if it's on the open board. save(id, change): keep something with it.
 *  numberInto(id, inlet): the number coming in, or null. endsInto(id, inlet): between which numbers that one stays, { low, high }.
 *  fire(id, outlet): a trigger goes out, and it answers why nothing started, or ''. waits(id, fn): how many of the card's runs wait (agents/waiting.js). */
export function makeHost(
  { el, driven, broke = (e) => reportError(e) },
  { pane, save, numberInto = () => null, endsInto = () => UNIT, fire = async () => '', waits = null },
) {
  const cards = new Map(); // id → the card's newest run: { root, given, … }

  /** One run of the code in the card's root. */
  function start(card, code) {
    const { id, root } = card,
      run = {
        over: false,
        given: new Map(),
        takers: new Map(),
        films: [],
        came: new Map(),
        timers: new Set(),
        kept: '',
        at: 0,
        changed: [],
      },
      now = pane(id);
    card.run && end(card.run);
    card.run = run;
    run.kept = JSON.stringify(savedOf(now));
    root.innerHTML = code.markup; // Hetu's own file, never anybody's text
    root.querySelectorAll('button[data-icon]').forEach((b) => {
      const { icon } = b.dataset;
      delete b.dataset.icon;
      setIcon(b, icon, b.getAttribute('aria-label'));
    });
    const alive =
      (fn) =>
      (...a) => {
        if (run.over) return;
        try {
          fn(...a);
        } catch (e) {
          broke(e);
        }
      };
    run.calls = makeCalls(id, { root, stops: run.timers, alive, broke });
    const own = {
      ready: Promise.resolve(savedOf(now)),
      save(value) {
        if (run.over) return;
        const kept = JSON.stringify(value),
          p = pane(id);
        if (!p || kept === run.kept) return;
        const next = boardOf(p.app, value),
          change = Object.fromEntries(
            Object.entries(next).filter(([k, v]) => p[k] !== v && JSON.stringify(p[k]) !== JSON.stringify(v)),
          );
        if (Object.keys(change).length) save(id, change);
        run.kept = JSON.stringify(savedOf(pane(id) || p)); // as the board took it: it may have refused
      },
      send(outlet, value) {
        if (value === undefined) return run.over ? Promise.resolve('') : fire(id, outlet); // what a press does while the last runs, the board keeps
        if (!run.over) run.given.set(outlet, Number.isFinite(value) ? value : null);
      },
      on(inlet, fn, { none = false } = {}) {
        if (inlet === 'video') return void run.films.push(alive(fn));
        run.takers.set(inlet, [...(run.takers.get(inlet) || []), { fn: alive(fn), none }]);
        run.came.delete(inlet);
      },
      changed: (fn) => void run.changed.push(alive(fn)),
      waiting: (fn) => void (waits && run.timers.add(waits(id, alive(fn)))),
      ends() {}, // the board has them, and the desk reads them there (number-ends.js)
      slider: (input, how) => makeSlider(typeof input === 'string' ? root.querySelector(input) : input, how),
      chart: drawChart,
      icon: setIcon,
      effects: () => ({ draw: (picture, glsl, amount = 0) => run.effect?.(glsl, amount) }), // on the canvas the card's picture is shown on (video/filter-card.js)
    };
    const hetu = Object.freeze(Object.assign(run.calls.api, own)); // into the other calls, whose hetu.seen is asked anew each time
    const page = Object.freeze({
      querySelector: (s) => root.querySelector(s),
      querySelectorAll: (s) => root.querySelectorAll(s),
      createElement: (name) => document.createElement(name),
      createElementNS: (ns, name) => document.createElementNS(ns, name),
      get activeElement() {
        return document.activeElement;
      },
    });
    const timer = (set, clear) => (fn, ms) => {
      const n = set(alive(fn), ms);
      run.timers.add(() => clear(n));
      return n;
    };
    try {
      code.run(
        hetu,
        page,
        (fn) => (run.frame = alive(fn)),
        timer(setInterval, clearInterval),
        timer(setTimeout, clearTimeout),
      );
    } catch (e) {
      broke(e);
    }
  }
  function end(run) {
    run.over = true;
    for (const stop of run.timers) stop();
  }

  /** Its settings on the board are others than the code knows. */
  function follow(card, p) {
    const { run } = card,
      saved = savedOf(p),
      now = JSON.stringify(saved);
    if (now === run.kept) return;
    if (!run.changed.length) return start(card, card.code);
    run.kept = now;
    for (const fn of run.changed) fn(saved);
  }
  /** A number that came in, to whoever listens for it, when it or its ends are others than before. */
  function hear(card) {
    const { run, id } = card;
    for (const [inlet, all] of run.takers) {
      const n = numberInto(id, inlet) ?? null,
        { low, high } = n === null ? UNIT : endsInto(id, inlet),
        now = n === null ? null : `${n} ${low} ${high}`;
      if (run.came.get(inlet) === now) continue;
      const first = !run.came.has(inlet);
      run.came.set(inlet, now);
      for (const t of all) if (n !== null || (t.none && !first)) t.fn(n, { from: low, to: high });
    }
  }
  /** The number that comes into an inlet, as a place from 0 to 1 between its ends, or null. */
  function placeInto(id, inlet) {
    const n = numberInto(id, inlet) ?? null;
    if (n === null) return null;
    const { low, high } = endsInto(id, inlet);
    return high > low ? Math.max(0, Math.min(1, (n - low) / (high - low))) : 0;
  }
  /** The next frame its code asked for. One card is read by several cords, and that's still one frame. */
  function draw({ run }) {
    const { frame } = run,
      now = performance.now();
    if (!frame || now - run.at < ONE_FRAME) return;
    run.frame = null;
    run.at = now;
    frame(now);
  }
  /** All that comes before what a card gives out now. The desk refuses cords in a circle; if a board has one all the same, this ends it. */
  function go(card, p) {
    if (card.going) return;
    card.going = true;
    try {
      follow(card, p);
      hear(card);
      card.run.calls.drive((inlet) => placeInto(card.id, inlet));
      draw(card);
    } finally {
      card.going = false;
    }
  }

  return {
    has: (id) => cards.has(id),
    /** A card's inside. code: its script (card-….js). Drawn anew, it goes on where it was. */
    view(p, code) {
      const had = cards.get(p.id);
      if (had?.code === code && !had.root.isConnected) return had.root;
      const root = el('div', { class: code.look }),
        card = { id: p.id, root, code, run: null, going: false };
      if (had) end(had.run);
      cards.set(p.id, card);
      start(card, code);
      return root;
    },
    /** Once a frame, for each card that can be seen. */
    tick(id) {
      const card = cards.get(id),
        p = card && pane(id);
      if (!p) return;
      go(card, p);
      // Whose words are on it is the board's to say and not the card's (cards/dial-rules.js).
      const theirs = p.dial?.theirs?.join(' ') || '';
      if (theirs !== (card.root.dataset.theirs || ''))
        theirs ? (card.root.dataset.theirs = theirs) : delete card.root.dataset.theirs;
      for (const e of card.root.querySelectorAll('[data-inlet]')) driven().show(e, id, e.dataset.inlet);
      card.run.calls.mark((e, inlet) => driven().show(e, id, inlet));
    },
    /** What the card gives out now, null for nothing, or undefined while its code has given nothing yet or isn't here. */
    read(id, outlet) {
      const card = cards.get(id),
        p = card && pane(id);
      if (!p) return undefined;
      go(card, p);
      return card.run.given.get(outlet);
    },
    /** A picture that came in, to the code of a card that takes video. picture: { width, height }; there's nothing else to read, since it stays on the graphics card.
     *  effect(glsl, amount): what its hetu.effects does with it. */
    film(id, picture, effect) {
      const card = cards.get(id),
        p = card && pane(id);
      if (!p) return;
      go(card, p);
      card.run.effect = effect;
      for (const fn of card.run.films) fn(picture);
      card.run.effect = null;
    },
    /** Only these cards are still on the board. */
    keep(ids) {
      for (const [id, card] of cards)
        if (!ids.has(id)) {
          end(card.run);
          cards.delete(id);
          forgetCalled(id);
        }
    },
  };
}
