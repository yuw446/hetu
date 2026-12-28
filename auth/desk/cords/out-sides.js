// The sockets of the parts taken out of an answer, on their card's right side: each level with the row it belongs to, and at the edge of the
// list once that row is scrolled out of sight, with an arrow that says where it is. Else they show the mark of what they carry; the row has the name.
import { openMenu } from '../shared/menu.js';
import { icon, kindMark } from '../shared/icons.js';
import { isLive, portsOf } from './patch.js';
import { portWidth } from './route.js';
import { HIGH, heldTo, stackSockets } from './sides.js';

const BAR = 19; // the middle of a card that's only its bar

/**
 * desk: what the desk hands over, by the names it has there. A card marks the box its rows are in with data-outlets, which lies right in the
 * box that scrolls, and each row with data-outlet, its outlet's name.
 */
export function makeOutSides(desk) {
  const { el, board, barOnly, drawCordsNext, showPortMenu, portItems } = desk;
  const drawn = new WeakMap(); // a card's node → { root, ends: name → its socket, rows: name → where its row was last }
  const sized = new ResizeObserver(() => drawCordsNext()),
    redrawn = new MutationObserver(() => drawCordsNext()),
    watched = new WeakSet();
  function watch(node, box) {
    if (!watched.has(node)) {
      watched.add(node);
      node.addEventListener('scroll', () => drawn.has(node) && drawCordsNext(), { capture: true, passive: true });
    }
    for (const b of [box, box.parentNode, ...box.parentNode.children])
      if (!watched.has(b)) {
        watched.add(b);
        sized.observe(b);
        if (b === box) redrawn.observe(b, { childList: true });
      }
  }
  /** The middle of each row that shows, from the card's top, held to the list it's in. */
  function rowsIn(node, last) {
    const box = node.querySelector('[data-outlets]');
    if (!box) return last;
    watch(node, box);
    const card = node.getBoundingClientRect(),
      k = card.height / node.offsetHeight || 1,
      y = (v) => (v - card.top) / k - node.clientTop,
      view = box.parentNode.getBoundingClientRect();
    if (!box.offsetHeight) return last; // a question is there instead: they stay where they were
    const top = y(Math.max(view.top, box.getBoundingClientRect().top)) + HIGH / 2,
      bottom = y(view.bottom) - HIGH / 2,
      rows = new Map();
    for (const row of box.querySelectorAll('[data-outlet]')) {
      const r = row.getBoundingClientRect();
      rows.set(row.dataset.outlet, heldTo(y((r.top + r.bottom) / 2), Math.min(top, bottom), bottom));
    }
    return rows;
  }
  /** Draw a card's sockets again if something about them changed. Answers whether it did. */
  function show(node, p) {
    const all = portsOf(p).out.filter((o) => o.side),
      was = drawn.get(node);
    if (!all.length) {
      was?.root.remove();
      drawn.delete(node);
      return !!was;
    }
    const low = barOnly(p),
      count = (o) => board().layout.cables.filter((c) => c.from === p.id && c.out === o.name).length,
      rows = low ? was?.rows || new Map() : rowsIn(node, was?.rows || new Map());
    const key = JSON.stringify([low, p.w, p.h, all.map((o) => [o.name, o.label, o.type, count(o)]), [...rows]]);
    if (was?.key === key) return false;
    const root = was?.root || el('div', { class: 'side-sockets side-outs' }),
      ends = new Map(),
      list = [];
    const put = (name, make, at, high) => {
      const end = was?.ends.get(name)?.dataset.port === name ? was.ends.get(name) : make();
      Object.assign(end.style, { top: `${at - high / 2}px`, height: `${high}px` });
      list.push(end);
      return end;
    };
    if (low) {
      const high = Math.max(HIGH, portWidth(all.reduce((n, o) => n + count(o), 0))),
        one = put('parts', () => tabOf(p), BAR, high);
      for (const o of all) ends.set(o.name, one);
      ends.set('parts', one);
    } else {
      const sorted = all
          .map((o) => ({ o, at: rows.get(o.name)?.at ?? p.h / 2, h: Math.max(HIGH, portWidth(count(o), isLive(o))) }))
          .sort((a, b) => a.at - b.at),
        places = stackSockets(
          sorted.map((s) => s.at),
          sorted.map((s) => s.h),
          44,
          p.h - 28,
        );
      sorted.forEach(({ o, h }, i) => {
        const away = rows.get(o.name)?.away || '',
          end = put(o.name, () => socketOf(o), places[i], h),
          full = `${o.label} (${o.type})${away ? `, further ${away} the list` : ''}`;
        if (end.getAttribute('aria-label') !== `${full}: connections`)
          end.setAttribute('aria-label', `${full}: connections`);
        if ((end.dataset.away || '') !== away) {
          end.dataset.away = away;
          end.querySelector('svg').replaceWith(away ? icon(away) : kindMark(o.type));
        }
        ends.set(o.name, end);
      });
    }
    if (root.children.length !== list.length || list.some((e, i) => root.children[i] !== e))
      root.replaceChildren(...list);
    if (!root.isConnected) node.append(root);
    drawn.set(node, { key, root, ends, rows });
    return true;
  }
  const socketOf = (o) =>
    el(
      'button',
      {
        type: 'button',
        class: `port side${isLive(o) ? ' live' : ''}`,
        'aria-haspopup': 'menu',
        'data-side': 'out',
        'data-port': o.name,
        // A press of the mouse is pullCord's; this is the keyboard's.
        onclick: (e) => {
          if (!e.detail) showPortMenu(e.currentTarget);
        },
      },
      kindMark(o.type),
    );
  /** On a card that's only its bar: one for all the parts, which lists them. */
  const tabOf = (p) =>
    el(
      'button',
      {
        type: 'button',
        class: 'side-tab slim',
        title: 'What’s taken out of its answer',
        'aria-label': 'What’s taken out of its answer: connections',
        'aria-haspopup': 'menu',
        'data-side': 'out',
        'data-port': 'parts',
        onclick: (e) => {
          const r = e.currentTarget.getBoundingClientRect(),
            now = board().layout.panes.find((q) => q.id === p.id);
          openMenu(
            r.left,
            r.bottom + 4,
            portsOf(now)
              .out.filter((o) => o.side)
              .map((o) => ({ label: o.short, icon: `kind:${o.type}`, items: () => portItems(p.id, 'out', o.name) })),
            { title: 'Taken out of the answer', icon: desk.menuIcon, size: desk.menuSize(), restore: e.currentTarget },
          );
        },
      },
      el('b', {}, '›'),
    );
  return {
    show,
    end: (node, name) => drawn.get(node)?.ends.get(name) || null,
    ends: (node) => [...new Set(drawn.get(node)?.ends.values() || [])],
  };
}

/** The sockets on both sides of a card as one: those of its controls (ins, sides.js) and those of its parts (outs). */
export const bothSides = (ins, outs) => ({
  show: (node, p) => [ins.show(node, p), outs.show(node, p)].some(Boolean),
  end: (node, side, name) => (side === 'in' ? ins : outs).end(node, name),
  ends: (node) => [...ins.ends(node), ...outs.ends(node)],
  bumps: ins.bumps,
  /** Which cords end here, and which end of a drawn one says how far from the middle: [whether a cord does, 'inAt' or 'outAt']. */
  atEnd: (node, id, end) =>
    end.dataset.side === 'out'
      ? [(c) => c.from === id && outs.end(node, c.out) === end, 'outAt']
      : [(c) => c.to === id && ins.end(node, c.in) === end, 'inAt'],
});
