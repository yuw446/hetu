// Back and forward: noticing where they are on the boards, the two arrows, and going there. Which places count is in places.js.
//
// It reads and moves the desk only through what makeGoing is given, so tests can run it without a page (test/going.test.js).
import { frameOf } from './folder.js';
import { isBoardCard, ownId, wayOf } from './nest.js';
import { LINGERS, makePlaces } from './places.js';
import { roomOf } from './space.js';
import { short } from './undo.js';

const WAYS = [
  [-1, 'Back', '['],
  [1, 'Forward', ']'],
];

/** What it's given, as functions unless said otherwise:
 *  What's there: board (the open one, or nothing), its(id) (a board of theirs), pane(id), standsFor(id) (the card on the board that a card is part of:
 *    itself, or the stack or board card it's in), node(id) (a card's element), size (the stage's), title(pane), icon(pane), plain (a board's icon).
 *  What they're at: phone, still (less motion), full ({ id, cam } of the card that fills the window, id '' when it's no card's), deck (the card open
 *    on the phone), chosen (a Set of ids), traced ({ id } or nothing), around (whether all the boards are shown), stepping (an undo is under way).
 *  What it does: unfill, closeDeck, leaveAround, open(board), goIn(way), letGo, fly(id), look(cam, atOnce), lift(id), trace(id), choose(id), fill(id).
 *  And: fixed(id), hasCords(id), typesIn(node), arrows ([back, forward], once they're made). */
export function makeGoing(on) {
  // atCard: the card last pressed or typed in, on atBoard. lingers: { card, at }, one they have just come to.
  let places = null,
    atCard = '',
    atBoard = '',
    lingers = null,
    placing = 0,
    underway = false,
    pointing = null;

  /** Start with the places kept: { get(), set(text) }. Until then there's no back and forward, as on a board without a sign-in. */
  function start(keep) {
    places = makePlaces({ keep });
  }
  /** Where they are may be different now. It's looked at once, after all that one press does. */
  function placed() {
    if (places && !placing)
      placing = setTimeout(() => {
        placing = 0;
        note();
      }, 0);
  }
  /** Whether the middle of a card is in view, with this camera. */
  function inMiddle(id, cam) {
    const p = on.pane(id),
      { x, y, w, h } = p.open ? frameOf(on.board().layout, id) : roomOf(p),
      r = on.size(),
      a = (x + w / 2) * cam.scale + cam.x,
      b = (y + h / 2) * cam.scale + cam.y;
    return a > 0 && b > 0 && a < r.width && b < r.height;
  }
  /** now: a card they have only just come to counts too. */
  function note(now = false) {
    clearTimeout(lingers?.timer);
    if (!places || !on.board() || underway) return;
    // Not while an agent guides the view, nor among all the boards.
    if (on.around() || document.body.classList.contains('guided')) return show();
    const s = on.board(),
      way = s.inside,
      spot = `${s.id} ${way}`,
      own = (id) => (id ? ownId(id) : ''),
      filling = on.full(),
      chosen = on.chosen(),
      traced = on.traced();
    if (spot !== atBoard) {
      atBoard = spot;
      if (!on.pane(atCard) || wayOf(on.standsFor(atCard)) !== way) atCard = '';
    }
    const filled = filling ? filling.id : on.deck() || '',
      full = filled && on.pane(filled) && wayOf(filled) === way ? filled : '';
    const one = full || (chosen.size ? (chosen.size === 1 ? [...chosen][0] : '') : traced?.id || atCard);
    let card = one && on.pane(one) ? on.standsFor(one) : '';
    if (wayOf(card) !== way) card = '';
    const was = places.here(),
      known = was && was.board === s.id && was.way === way && was.card === own(card);
    if (card && !full && !known && !now) {
      if (lingers?.card !== card) lingers = { card, at: performance.now() };
      const left = LINGERS - (performance.now() - lingers.at);
      if (left > 0) {
        lingers.timer = setTimeout(note, left + 5);
        card = '';
      }
    } else lingers = null;
    const cam = on.phone() ? null : { ...(filling ? filling.cam : s.layout.camera) },
      stays =
        card || (was?.card && was.board === s.id && was.way === way ? (way ? `${way}.${was.card}` : was.card) : '');
    places.be(
      {
        board: s.id,
        way,
        card: own(card),
        how: !card || full ? '' : chosen.has(card) ? 'chosen' : traced?.id === card ? 'traced' : '',
        full: own(full),
        cam,
      },
      !!cam && (!stays || !on.pane(stays) || !!filling || inMiddle(stays, cam)),
    );
    show();
  }

  /** The board a place is on, as it's saved, or nothing when it's gone. */
  function boardAt({ board: id, way }) {
    let b = on.its(id);
    for (const step of way ? way.split('.') : []) {
      const p = b?.layout.panes.find((x) => x.id === step);
      b = p && isBoardCard(p) ? on.its(p.board) : null;
    }
    return b;
  }
  const cardAt = (p) => boardAt(p)?.layout.panes.find((x) => x.id === (p.full || p.card));
  const stillThere = (p) => (p.card ? !!cardAt(p) : !!boardAt(p));
  function nameOf(p) {
    const b = boardAt(p),
      card = p.card && cardAt(p),
      s = on.board();
    return !card
      ? b.name
      : `“${short(on.title(card))}”${p.board === s.id && p.way === s.inside ? '' : ` on ${b.name}`}`;
  }
  function show() {
    const arrows = on.arrows();
    if (!places || !arrows) return;
    for (const [i, [by, word, key]] of WAYS.entries()) {
      const b = arrows[i],
        to = places.ahead(by, stillThere)[0],
        says = to ? `${word} to ${nameOf(to[1])}` : `Nothing to go ${word.toLowerCase()} to`;
      b.disabled = !to;
      b.setAttribute('aria-label', says);
      b.title = to ? `${says} (Ctrl or ⌘ and ${key}). Hold for more` : says;
    }
  }
  /** The nearest places one way, by name. */
  function menu(by) {
    if (!places) return null;
    note(true);
    const all = places.ahead(by, stillThere).slice(0, 10);
    if (!all.length) return null;
    return {
      title: by < 0 ? 'Back to' : 'Forward to',
      items: all.map(([i, p]) => {
        const card = p.card && cardAt(p);
        return {
          label: nameOf(p),
          icon: card ? on.icon(card) : boardAt(p).layout.icon || on.plain,
          onSelect: () => go(by, i),
        };
      }),
    };
  }
  /** The same two in the board's settings on the phone. */
  function items() {
    if (!places) return [];
    note(true);
    return WAYS.map(([by, word]) => {
      const to = places.ahead(by, stillThere)[0];
      return to
        ? { label: `${word} to ${nameOf(to[1])}`, icon: by < 0 ? 'back' : 'into', onSelect: () => go(by) }
        : null;
    });
  }

  /** Go to the place before this one or after it, or to a certain one. It moves the view and what's chosen, and nothing on a board. */
  async function go(by, i = null) {
    if (
      !places ||
      underway ||
      on.stepping() ||
      document.querySelector('dialog[open]') ||
      document.body.classList.contains('dragging')
    )
      return;
    note(true);
    // Among all the boards, the first step back is to the board they came from.
    const around = on.around(),
      to = i !== null ? [i, places.get(i)] : around && by < 0 ? [null, places.here()] : places.ahead(by, stillThere)[0];
    if (!to?.[1] || !stillThere(to[1])) return;
    const [n, p] = to,
      id = p.card && (p.way ? `${p.way}.${p.card}` : p.card),
      full = p.full && (p.way ? `${p.way}.${p.full}` : p.full);
    underway = true;
    try {
      if (on.full()) on.unfill();
      if (on.deck()) on.closeDeck();
      if (around) on.leaveAround();
      const there = () => on.board().id === p.board && on.board().inside === p.way,
        other = !there();
      if (on.board().id !== p.board) on.open(p.board);
      if (on.board().inside !== p.way) {
        await on.goIn(p.way);
        if (!there()) return;
      } // they stay for something that wasn't kept
      on.letGo();
      const at = id && on.pane(id) ? on.standsFor(id) : '';
      atCard = at;
      atBoard = `${p.board} ${p.way}`;
      if (on.phone()) {
        if (at) on.node(at)?.scrollIntoView({ block: 'center', behavior: on.still() || other ? 'auto' : 'smooth' });
      } else if (at && !(p.cam && inMiddle(at, p.cam)))
        on.fly(at); // the card or the window is another size or elsewhere by now
      else if (p.cam) on.look({ ...p.cam }, other || around);
      if (at) {
        on.lift(at);
        if (p.how === 'traced' && on.hasCords(at) && !on.fixed(at)) on.trace(at);
        else if (p.how === 'chosen' && !on.fixed(at) && !on.phone()) on.choose(at);
        else if (!full) point(at);
      }
      if (full && on.node(full)) on.fill(full);
      if (n !== null) places.went(n);
    } finally {
      underway = false;
      note();
    }
  }
  /** Show for a moment which card it is. */
  function point(id) {
    pointing?.();
    const node = on.node(id);
    if (!node) return;
    const over = () => {
        clearTimeout(timer);
        node.classList.remove('came-to');
        pointing = null;
      },
      timer = setTimeout(over, 1600);
    node.classList.add('came-to');
    pointing = over;
  }

  function wire() {
    const at = (target) => {
      const id = target?.closest?.('.pane')?.dataset.id;
      if (id) {
        atCard = id;
        placed();
      }
      return !!id;
    };
    document.addEventListener(
      'pointerdown',
      (e) => {
        if (e.button > 1) return;
        if (!at(e.target) && e.target.closest?.('.stage, .deck') && !e.target.closest('.cord')) atCard = '';
      },
      true,
    );
    document.addEventListener(
      'focusin',
      (e) => {
        if (!underway) at(e.target);
      },
      true,
    );
    // Working a card is being there, however short.
    document.addEventListener(
      'input',
      (e) => {
        if (at(e.target) && !underway) note(true);
      },
      true,
    );
    // A press in a card with a page of its own.
    addEventListener('blur', () =>
      setTimeout(() => {
        if (document.activeElement?.tagName === 'IFRAME') at(document.activeElement);
      }, 0),
    );
    addEventListener('pagehide', () => places?.save());
    // The browser's own keys for it, which would leave Hetu. Alt and an arrow go by words in a field on a Mac, and move a tab that has the focus.
    document.addEventListener(
      'keydown',
      (e) => {
        if (e.shiftKey || e.isComposing) return;
        const by =
          (e.metaKey || e.ctrlKey) && !e.altKey
            ? { '[': -1, ']': 1 }[e.key]
            : e.altKey && !e.metaKey && !e.ctrlKey && !on.typesIn(e.target) && !e.target.closest?.('.tabs, .bar')
              ? { ArrowLeft: -1, ArrowRight: 1 }[e.key]
              : 0;
        if (!by) return;
        e.preventDefault();
        e.stopPropagation();
        if (!e.repeat) go(by);
      },
      true,
    );
    // A mouse's side buttons, likewise.
    for (const type of ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'auxclick'])
      addEventListener(
        type,
        (e) => {
          if (e.button !== 3 && e.button !== 4) return;
          e.stopPropagation();
          if (type.startsWith('pointer')) return; // stopped there, the browser would send no mouse event to stop
          e.preventDefault();
          if (type === 'mouseup') go(e.button === 3 ? -1 : 1);
        },
        true,
      );
  }

  /** busy: whether it's on its way somewhere. at(id): they're at this card now. */
  return {
    start,
    wire,
    placed,
    note,
    menu,
    items,
    go,
    point,
    at: (id) => {
      atCard = id;
    },
    busy: () => underway,
  };
}
