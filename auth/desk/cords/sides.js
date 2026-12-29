// The sockets of a card's controls, on its left side: a slider or a pad inside the card that a cord can move or play. A card
// starts with one slim tab there. A press on it shows its sockets, and another puts them away; cords then end at the tab.
// The blocks of a Semantic card's answer have the same on its right side, where cords leave (side-ends.js).
// The first half is rules, with no page, so tests can run them.
import { putBumps } from './keep.js';
import { portWidth, bumpWidth } from './route.js';
import { controlAt } from './patch.js';
import { blockAt } from './block-ports.js';

export const MOST = 6; // sockets a card shows one by one
export const HIGH = 22; // how high a socket is
const APART = 6; // between two
const SLIM = { y: 76, h: 48 },
  BAR = { y: 19, h: 24 }; // the slim tab, by its middle: on a card, and on one that's only its bar

/** Which sockets show. all: its controls; plugged: the names of those with a cord. The rest are behind one more tab, or the slim one.
 *  most: how many there's room for. first: the others show too as far as they fit, from the first on. */
export function shownSockets(all, plugged, open, most = MOST, first = false) {
  if (!open) return { tabs: [], rest: all };
  if (all.length <= most) return { tabs: all, rest: [] };
  const own = all.filter((c) => plugged.has(c.name)).slice(0, most - 1),
    more = first ? all.filter((c) => !own.includes(c)).slice(0, most - 1 - own.length) : [],
    tabs = all.filter((c) => own.includes(c) || more.includes(c));
  return { tabs, rest: all.filter((c) => !tabs.includes(c)) };
}
/** A row's middle, held to the part of the list that shows, and which way the row is when it's out of sight: { at, away: '', 'up' or 'down' }. */
export const heldTo = (y, top, bottom) => ({
  at: Math.max(top, Math.min(bottom, y)),
  away: y < top - HIGH / 2 ? 'up' : y > bottom + HIGH / 2 ? 'down' : '',
});
/** Where sockets go: each level with its control (at, by its middle) as far as they fit under each other, in this order. highs: how high each is. */
export function stackSockets(at, highs, from, to) {
  const groups = [];
  let sum = 0;
  const off = highs.map((h) => {
    const y = sum + h / 2;
    sum += h + APART;
    return y;
  }); // each one's place if they all touch
  at.forEach((y, i) => {
    let g = { sum: y - off[i], n: 1 };
    while (groups.length && groups.at(-1).sum / groups.at(-1).n >= g.sum / g.n) {
      const up = groups.pop();
      g = { sum: up.sum + g.sum, n: up.n + g.n };
    }
    groups.push(g);
  });
  const most = Math.max(from, to - (sum - APART));
  return groups
    .flatMap((g) => Array(g.n).fill(Math.max(from, Math.min(most, g.sum / g.n))))
    .map((y, i) => Math.round(y + off[i]));
}

/**
 * h: the desk's helpers { el, icon, kindMark }. controls(p): a card's controls, [{ name, type, label }]. layout(): the open board's.
 * inside(p): where each control is that shows, as Map(name → { x, y, w, h, round }), from the card's top left. press(p): the slim
 * tab was pressed. right: these are the blocks of its answer, on its right side, in their order from the top. point(id, name): that one is under the pointer, or none. add(p): makes a new one, called by a plus after the last, or null when there's no room for one. closed(): whether the sockets in use close up under the slim tab, as the others are out of sight (play mode). list(p, button): show all its controls in a menu. menu(port): a socket was pressed by the keyboard.
 */
export function makeSides(
  { el, icon, kindMark, isLive },
  { layout, controls, inside, bar, closed = () => false, press, list, menu, right = false, point = null, add = null },
) {
  const [mine, way, isIts] = right ? ['from', 'out', blockAt] : ['to', 'in', controlAt],
    what = right ? 'its answer' : 'its controls',
    What = right ? 'What its answer gives' : 'Its controls',
    some = right ? 'blocks' : 'controls';
  const use = (root) => root.classList.toggle('used', !!root.querySelector('.plugged')); // a cord goes to one of them (corner.css)
  const drawn = new WeakMap(); // a card's node → { p, key, parts: what → { kind, node }, ends: name → its socket, or the tab that stands for it }
  /**
   * Draw a card's sockets again if something about them changed. Answers whether it did. A socket or a tab that's there already
   * stays the same button and only moves or gets its new name: a fast cord makes a card tell of its controls many times a
   * second, and a button made anew each time flashes.
   */
  function show(node, p) {
    const all = controls(p),
      was = drawn.get(node),
      card = () => drawn.get(node).p; // the card as it is when a button is pressed
    if (was) was.p = p;
    if (!all.length) {
      if (!was) return false;
      was.root.remove();
      drawn.delete(node);
      return true;
    }
    const cords = new Map();
    for (const c of layout().cables)
      if (c[mine] === p.id && isIts(c[way])) cords.set(c[way], (cords.get(c[way]) || 0) + 1);
    const low = bar(p),
      open = !!p.sockets && !low,
      close = closed(); // a minimized card has room for the slim tab only: a press on it opens the list
    const more = (open && add?.(p)) || null; // a new one can be made here
    const places = open ? inside(p) : new Map();
    const key = JSON.stringify([
      all,
      [...cords],
      open,
      low,
      close,
      !!more,
      p.w,
      p.h,
      [...places].map(([k, r]) => [k, Math.round(r.y + r.h / 2)]),
    ]);
    if (was?.key === key) return false;
    const { tabs, rest } = shownSockets(
        all,
        new Set(cords.keys()),
        open,
        right
          ? Math.max(3, Math.min(12, Math.floor((p.h - SLIM.y - SLIM.h / 2 - 12) / (HIGH + APART)) - (more ? 1 : 0)))
          : MOST,
        right,
      ),
      count = [...cords.values()].reduce((a, b) => a + b, 0);
    const ends = new Map(),
      slim = low ? BAR : SLIM,
      high = p.h;
    const hidden = rest.reduce((n, c) => n + (cords.get(c.name) || 0), 0),
      wide = (n, c) => Math.max(HIGH, portWidth(n, !c || isLive(c)));
    const says = low
      ? `${What}${count ? `: ${count} plugged in` : ''}`
      : open
        ? `Hide the sockets of ${what}`
        : `Show the sockets of ${what}${count ? `: ${count} plugged in` : ''}`;
    const h = open ? slim.h : Math.max(slim.h, portWidth(count, true)),
      top = Math.max(low ? 0 : 6, slim.y - h / 2);
    const parts = new Map(),
      put = (what, kind, make, style) => {
        const had = was?.parts.get(what),
          node = had?.kind === kind ? had.node : make();
        for (const [k, v] of Object.entries(style)) if (node.style[k] !== v) node.style[k] = v;
        parts.set(what, { kind, node });
        return node;
      };
    const tab = put(
      'slim',
      JSON.stringify([low, open, count]),
      () =>
        el(
          'button',
          {
            type: 'button',
            class: `side-tab slim${!open && count ? ' plugged' : ''}`,
            title: says,
            'aria-label': says,
            ...(low ? { 'aria-haspopup': 'menu' } : { 'aria-expanded': String(open) }),
            onclick: (e) => (low ? list(card(), e.currentTarget) : press(card())),
          },
          !open && count ? el('b', {}, String(count)) : icon('back'),
        ),
      { top: `${top}px`, height: `${h}px` },
    );
    if (!open) for (const c of all) ends.set(c.name, tab);
    else {
      const middle = (c) => {
        const r = places.get(c.name);
        return r ? r.y + r.h / 2 : top + h + HIGH;
      };
      const sorted = tabs
        .map((c) => ({ c, y: middle(c) }))
        .sort((a, b) => a.y - b.y)
        .map(({ c, y }) => ({ c, y, h: wide(cords.get(c.name) || 0, c) }));
      if (rest.length) sorted.push({ y: sorted.at(-1)?.y ?? Math.min(high / 2, 200), h: wide(hidden) });
      if (more) sorted.push({ y: sorted.at(-1)?.y ?? 0, h: HIGH, plus: true });
      const at = stackSockets(
        sorted.map((x) => x.y),
        sorted.map((x) => x.h),
        top + h + APART,
        high - 6,
      );
      if (close) {
        // the others keep their places, for when they show again
        let y = top + h + APART;
        sorted.forEach((x, i) => {
          if (x.c ? !cords.has(x.c.name) : x.plus || !hidden) return;
          at[i] = Math.round(y + x.h / 2);
          y += x.h + APART;
        });
      }
      sorted.forEach(({ c, h: tall, plus }, i) => {
        const style = { top: `${at[i] - tall / 2}px`, height: `${tall}px` };
        if (plus) {
          put(
            'plus',
            '',
            () =>
              el(
                'button',
                {
                  type: 'button',
                  class: 'side-tab plus',
                  'aria-haspopup': 'dialog',
                  title: 'Add an output: a value this card always gives',
                  'aria-label': 'Add an output',
                  onclick: (e) => add(card())?.(e.currentTarget),
                },
                icon('plus'),
              ),
            style,
          );
          return;
        }
        if (!c) {
          const others = put(
            'more',
            JSON.stringify([rest.length, tabs.length, hidden]),
            () =>
              el(
                'button',
                {
                  type: 'button',
                  class: `side-tab more${hidden ? ' plugged' : ''}`,
                  'aria-haspopup': 'menu',
                  title: right ? 'All that its answer gives' : 'All its controls',
                  onclick: (e) => list(card(), e.currentTarget),
                },
                el('span', {}, tabs.length ? `${rest.length} more` : `${rest.length} ${some}`),
              ),
            style,
          );
          for (const x of rest) ends.set(x.name, others);
          return;
        }
        const node = put(
          `at ${c.name}`,
          `${c.type} ${isLive(c)} ${c.mark || ''} ${!!c.missing} ${c.kind === 'output'}`,
          () =>
            el(
              'button',
              {
                type: 'button',
                class: `port side${isLive(c) ? ' live' : ''}${c.missing ? ' missing' : ''}${c.kind === 'output' ? ' given' : ''}`,
                'aria-haspopup': 'menu',
                'data-side': way,
                'data-port': c.name,
                onclick: (e) => {
                  if (!e.detail) menu(e.currentTarget);
                },
                ...(point
                  ? {
                      onpointerenter: () => point(card().id, c.name),
                      onpointerleave: () => point(card().id, null),
                      onfocus: () => point(card().id, c.name),
                      onblur: () => point(card().id, null),
                    }
                  : {}),
              },
              c.mark ? icon(c.mark) : kindMark(c.type),
              el('span', { class: 'side-name' }),
            ),
          style,
        );
        const name = node.querySelector('.side-name'),
          full = right ? `${c.label}${c.missing ? ' (not in this answer)' : ''}` : `${c.label} (${c.type})`,
          spoken = `${full}: connections`;
        if (name.textContent !== (c.shown || c.label)) name.textContent = c.shown || c.label;
        // By the spoken name, which is always there: the title is put by in play mode (data-tip) and must stay so.
        if (node.getAttribute('aria-label') !== spoken) {
          node.setAttribute('aria-label', spoken);
          if (node.dataset.tip) node.dataset.tip = full;
          else node.title = full;
        }
        ends.set(c.name, node);
      });
    }
    const root = was?.root || el('div', { class: `side-sockets${right ? ' right' : ''}` }),
      now = [...parts.values()].map((x) => x.node);
    if (root.children.length !== now.length || now.some((x, i) => root.children[i] !== x)) root.replaceChildren(...now);
    if (!root.isConnected) node.append(root);
    use(root);
    drawn.set(node, { p, key, root, parts, ends });
    return true;
  }
  return {
    show,
    /** The socket a cord into this control ends at. */
    end: (node, name) => drawn.get(node)?.ends.get(name) || null,
    /** Every place a cord can end on this card's side. */
    ends: (node) => [...new Set(drawn.get(node)?.ends.values() || [])],
    /** A bump for each cord, where it goes in: at, how far from the middle. */
    bumps(end, at) {
      const key = at.join(' ');
      if (end.dataset.bumps === key) return;
      end.dataset.bumps = key;
      end.classList.toggle('plugged', at.length > 0);
      end.style.setProperty('--bump', `${bumpWidth(at).toFixed(1)}px`);
      putBumps(end, '--y', at);
      use(end.parentNode);
    },
  };
}
