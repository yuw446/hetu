// The real page inside a Website card (website.js): the very page that Put online or Update would send, running in the card, in place of the board's own picture.
// Hetu makes and keeps it as for the preview in the window for websites (../settings/site-preview.js, src/cards/site-preview.js). Nothing goes online by it.
//
// It's a copy of the board as it was when it was made. A press in it stays in it, and what's changed on the board since is told, not put in by itself: a page that starts
// over while somebody plays with it would be worse than one that's a moment old.
import { FAILED, LIMITS, makeAsk } from '../settings/site-ask.js';
import { keyboard } from '../settings/safe.js';
import { UPRIGHT, WIDE, ratioOf } from './shape-rules.js';

const LOOK = 1000, // ms between two looks whether anybody can see it
  REST = 5, // looks in a row without anybody before it stops, so that moving over the board doesn't start it anew
  CHECK = 10_000; // ms between two questions whether the board has changed
const LEAVES = 3, // times a page leaves by itself, in so many ms, before it isn't loaded again: each time Hetu gathers the whole board for it
  WITHIN = 30_000;
const OUT = '.collapsed, .tucked, .sheet-off, .stage.far-off .world';

/** The size of the window a page of that shape is shown in, in px: a computer's or a phone's, as in the preview. */
export function sizeFor(shape) {
  if (shape === WIDE.id) return [1280, 800];
  if (shape === UPRIGHT.id) return [390, 844];
  const r = ratioOf(shape) || WIDE.ratio;
  return r < 1 ? [390, Math.round(390 / r)] : [1280, Math.round(1280 / r)];
}

/** card: the Website card's id. shape(): the shape on show. told(): what `on` or `changed` say is another now. flash(text): a short word to the person.
 *  Gives root, what shows it, and start(), stop(), again() and fit(). */
export function realPage({ el, fill }, { card, shape, told, flash, limits = LIMITS }) {
  const ask = makeAsk({ card, limits }),
    room = el('div', { class: 'site-real', hidden: true });
  let on = false,
    changed = false,
    turn = 0,
    frame = null,
    made = null, // the look at the board that the page is of
    near = true,
    unseen = 0,
    checked = 0,
    ticking = 0,
    left = []; // when the page went away by itself, of late

  function fit() {
    const [w, h] = sizeFor(shape());
    room.style.setProperty('--shape', `${w} / ${h}`);
    if (!frame || !room.clientWidth) return;
    const k = Math.min(room.clientWidth / w, room.clientHeight / h);
    Object.assign(frame.style, {
      width: `${w}px`,
      height: `${h}px`,
      left: `${(room.clientWidth - w * k) / 2}px`,
      top: `${(room.clientHeight - h * k) / 2}px`,
      transform: `scale(${k})`,
    });
  }
  const size = new ResizeObserver(fit),
    sight = new IntersectionObserver((all) => {
      near = all.at(-1).isIntersecting;
    });
  const says = (...what) =>
    fill(room, el('div', { class: 'card-off card-fade' }, el('p', { role: 'status' }, ...what)));
  const failed = (why) =>
    fill(
      room,
      el(
        'div',
        { class: 'card-off' },
        el('p', { role: 'status' }, why),
        el('button', { type: 'button', class: 'plain', onclick: () => again() }, 'Try again'),
      ),
    );
  function tell(now) {
    if (changed === now) return;
    changed = now;
    told();
  }
  /** The frame goes, so that the page stops running. */
  function end() {
    turn++;
    frame = made = null;
    fill(room);
    tell(false);
  }
  /** Whether the page just went away because of somebody's press in it. A press gives its frame the keyboard, and the browser says that a person did something: a page can't do both by itself. */
  const pressed = () => document.activeElement === frame && navigator.userActivation?.isActive !== false;
  /** The page went somewhere else, which this frame doesn't show. It starts over, but not without end when nobody presses anything. */
  function gone() {
    const now = performance.now();
    if (!pressed()) left = [...left.filter((at) => now - at < WITHIN), now];
    if (left.length >= LEAVES) {
      end();
      return failed('This page kept leaving by itself, so it was closed.');
    }
    flash('On the website that link opens its page. Here the page starts over.');
    load();
  }
  /** By somebody's own press. */
  function again() {
    left = [];
    load();
  }
  async function load() {
    end();
    const mine = turn;
    says('Getting the page…');
    const look = await ask.lookAt();
    if (mine !== turn) return;
    const no = look.ok ? look.no || look.wrong || look.hold : look.error || FAILED;
    if (no || !look.hash)
      return failed(look.ok && !look.name ? 'The page needs an address first: press Put online….' : no || FAILED);
    const r = await ask.send('preview', look, { on: 'card' });
    if (mine !== turn) return;
    if (!r.ok) return failed(r.error || FAILED);
    made = look;
    checked = performance.now();
    let loads = 0;
    frame = el('iframe', {
      src: r.frame,
      title: 'The page as visitors will get it',
      sandbox: 'allow-scripts',
      referrerpolicy: 'no-referrer',
      onload: () => {
        if (mine === turn && ++loads > 1) gone();
      },
    });
    const quit = () => {
      if (mine !== turn) return;
      end();
      failed('This page kept taking the keyboard, so it was closed.');
    };
    keyboard.page(frame, { stop: quit, out: end, back: () => on && load() });
    fill(room, frame);
    fit();
  }
  /** Whether the board would make another page now. */
  async function check() {
    checked = performance.now();
    const mine = turn,
      r = await ask.send('preview', made, { check: true });
    if (mine === turn && !r.lost) tell(!r.ok);
  }
  function look() {
    if (!room.isConnected || !near || room.closest(OUT)) {
      unseen++;
      if (unseen === REST) end();
      return;
    }
    const rested = unseen >= REST;
    unseen = 0;
    if (rested) load();
    else if (made && !changed && !document.hidden && performance.now() - checked > CHECK) check();
  }
  return {
    root: room,
    fit,
    again,
    get on() {
      return on;
    },
    get changed() {
      return changed;
    },
    start() {
      if (on) return;
      on = true;
      unseen = 0;
      room.hidden = false;
      fit();
      size.observe(room);
      sight.observe(room);
      ticking = setInterval(look, LOOK);
      again();
    },
    stop() {
      on = false;
      clearInterval(ticking);
      size.disconnect();
      sight.disconnect();
      end();
      room.hidden = true;
    },
  };
}
