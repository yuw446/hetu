// Boards and groups carried to another place among the tabs (tabs.js): with a mouse, with a finger that holds first, or with Alt and
// the arrows. The rules come first and know nothing of the page. rows: what inGroups gives (tab-tree.js).
// held: { boards: [ids] } or { group: id }. A place is { into, before }: in which group ('' for none) and before which board or
// group (null: at the end). { onto } is a folded group as a whole.
import { boardsOf, flat, holding, keyOf, levels, LEVELS, pruned } from './tab-tree.js';

const inHand = (held, id) => (held.group ? held.group === id : held.boards.includes(id));
/** The rows while something is held. A group whose boards are all held stays, so that they can go back. */
const without = (rows, held) =>
  rows.filter((r) => !inHand(held, keyOf(r))).map((r) => (r.board ? r : holding(r, without(r.rows, held))));

/** Every place where it can be let go, from the first. shut(id): whether a group is folded. onto: a folded group is a place too. A group goes in another as long as that makes no more than LEVELS. */
export function spots(rows, held, { shut = () => false, onto = false } = {}) {
  const tall = held.group ? levels(flat(rows).find((r) => r.group?.id === held.group)) : 0;
  const inside = (list, into, deep) => [
    ...list.flatMap((r) => {
      const at = { into, before: keyOf(r) };
      if (!r.group || deep + 1 + tall > LEVELS) return [at];
      const id = r.group.id;
      if (shut(id)) return onto ? [at, { onto: id }] : [at];
      return [at, ...inside(r.rows, id, deep + 1)];
    }),
    { into, before: null },
  ];
  return inside(without(rows, held), '', 0);
}
/** Where it is now: the place of the first that's held. */
export const spotOf = (rows, held) => found(rows, held, '') || { into: '', before: null };
function found(rows, held, into) {
  for (const [i, r] of rows.entries()) {
    if (inHand(held, keyOf(r))) {
      const next = rows.slice(i + 1).find((x) => !inHand(held, keyOf(x)));
      return { into, before: next ? keyOf(next) : null };
    }
    const at = r.group && found(r.rows, held, r.group.id);
    if (at) return at;
  }
  return null;
}
const same = (a, b) => a.onto === b.onto && a.into === b.into && a.before === b.before;
/** The place in the list for this one. In a folded group that's the group's own. */
const placeIn = (list, at) => {
  const i = list.findIndex((x) => same(x, at));
  return i >= 0
    ? i
    : Math.max(
        0,
        list.findIndex((x) => x.onto === at.into || x.before === at.into),
      );
};
/** The rows with what's held at that place. Several boards keep their order. A group that's left empty is gone. */
export function movedTo(rows, held, to) {
  const things = flat(rows).filter((r) => inHand(held, keyOf(r))),
    into = to.onto || to.into;
  const put = (list) => {
    const i = to.before == null ? -1 : list.findIndex((x) => keyOf(x) === to.before);
    return i < 0 ? [...list, ...things] : [...list.slice(0, i), ...things, ...list.slice(i)];
  };
  const fill = (list, id) =>
    (id === into ? put(list) : list)
      .map((r) => (r.board || things.includes(r) ? r : holding(r, fill(r.rows, r.group.id))))
      .filter((r) => r.board || r.rows.length);
  return fill(without(rows, held), '');
}
/** One place on (1) or back (-1), as Alt and an arrow go. null at either end. */
export function nudged(rows, held, by, shut) {
  const list = spots(rows, held, { shut });
  return list[placeIn(list, spotOf(rows, held)) + by] || null;
}
/** The rows as they're kept: { groups, order }. groups: those there were, for what the rows don't show (a board that is a card just now). */
export function asTabs(rows, groups, shown) {
  const mine = new Map(flat(rows).flatMap((r) => (r.group ? [[r.group.id, r.rows.map(keyOf)]] : [])));
  return {
    groups: pruned(
      groups.map((g) => ({
        ...g,
        boards: [...(mine.get(g.id) || []), ...g.boards.filter((id) => !shown.has(id) && !mine.has(id))],
      })),
    ),
    order: rows.map(keyOf),
  };
}

/**
 * Which place the middle of what's carried is at. places: [{ y }] in order, y being where a gap there begins while there's none, and
 * { onto, y, size } for a folded group. now: { i, from } (from: whether the gap was before or after the folded group it's on). room: the gap's
 * size. The gap stays as long as the middle is in it, so a hand that shakes a little changes nothing.
 */
export function placeAt(places, now, p, room) {
  let { i, from } = now;
  const OFF = 4;
  for (let n = places.length * 2; n > 0; n--) {
    const s = places[i],
      next = places[i + 1],
      last = places[i - 1];
    if (s.onto) {
      const before = from === 'before';
      if (p < (before ? s.y + room - OFF : s.y + s.size * 0.25)) i--;
      else if (p > (before ? s.y + room + s.size * 0.75 : next.y + OFF)) i++;
      else break;
    } else if (next && p > (next.onto ? s.y + room : Math.max((s.y + next.y + room) / 2, s.y + room)) + OFF) {
      i++;
      if (next.onto) from = 'before';
    } else if (last && p < (last.onto ? s.y : Math.min((last.y + s.y + room) / 2, s.y)) - OFF) {
      i--;
      if (last.onto) from = 'after';
    } else break;
  }
  return { i, from };
}

const HOLD = 320,
  OPENS = 550,
  AWAY = 72,
  NEAR = 48,
  RAISED = 44,
  MOST = 3;
const LAND = { duration: 180, easing: 'cubic-bezier(.2, 0, 0, 1)' },
  STILL = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)');

/**
 * nav: where the tabs are. rows(), place() and shut(id) are as in tabs.js; can(): whether anything may be moved; chosen(): the ids of the chosen
 * boards; unfold(id): open a folded group where it stands, and fold(id): shut it again; listOf(id): its rows, for the bar along the top;
 * drop(held, place): keep it there; fresh(ids): a new group of them; menu(node, x, y): what a finger's hold opens when it didn't move;
 * draw(): draw the tabs anew.
 */
export function makeCarry({
  el,
  nav,
  rows,
  place,
  shut,
  can,
  chosen,
  adds,
  unfold,
  fold,
  listOf,
  drop,
  fresh,
  menu,
  draw,
}) {
  let c = null,
    ate = false; // c: what's in hand, or may be soon. ate: a finger's press that isn't a tap any more
  const across = () => place() === 'top';
  const start = (r) => (c.across ? r.left : r.top),
    end = (r) => (c.across ? r.right : r.bottom);
  /** What takes room for a board or a group: a row with its ×, or a group with its rows. */
  const rowOf = (id) => flat(rows()).find((r) => keyOf(r) === id);
  const whole = (x) => (x.dataset.board ? x.closest('.tab-group') || x : x.closest('.tab-set') || x);
  const find = (root, key) => root.querySelector(`[data-board="${key}"], [data-group="${key}"]`);

  // ---- places on the screen: a lane is the bar, or the list a group opens under the top one ----
  /** Where each place is, without a gap anywhere. */
  function measure(lane) {
    for (const g of lane.root.querySelectorAll('.tab-gap')) g.remove();
    const r0 = lane.scroller.getBoundingClientRect(),
      side = lane.across,
      from = side ? r0.left - lane.scroller.scrollLeft : r0.top - lane.scroller.scrollTop;
    const a = (r) => (side ? r.left : r.top) - from,
      z = (r) => (side ? r.right : r.bottom) - from,
      shows = (x) => x.getClientRects().length > 0;
    const all = lane.group
      ? spots(rows(), c.held).filter((s) => s.into === lane.group)
      : spots(rows(), c.held, { shut, onto: true });
    lane.places = all.map((s) => {
      if (s.onto) {
        const r = find(lane.root, s.onto).getBoundingClientRect();
        return { ...s, y: a(r), size: z(r) - a(r) };
      }
      const list = lane.group
        ? lane.root
        : s.into
          ? find(lane.root, s.into).closest('.tab-set').querySelector('.tab-rows')
          : lane.root;
      if (s.before) {
        const node = whole(find(lane.root, s.before));
        return { ...s, list, ref: node, y: a(node.getBoundingClientRect()) };
      }
      const last = [...list.children]
        .filter((x) => shows(x) && x.matches('.tab-set, .tab-group, [data-board], [data-group]'))
        .at(-1);
      return {
        ...s,
        list,
        ref: last ? last.nextSibling : list.firstChild,
        y: last ? z(last.getBoundingClientRect()) + 2 : a(list.getBoundingClientRect()) + 2,
      };
    });
    lane.gap = null;
  }
  /** The gap closes where it was and opens at that place, and what's between makes way. at once: without the movement. */
  function gapAt(lane, i, once = false) {
    const s = lane.places[i],
      old = lane.gap;
    if (s && old?.at === i) return;
    if (old) {
      old.node.classList.remove('open');
      const x = old.node;
      setTimeout(() => x.remove(), STILL.matches ? 0 : 200);
      lane.gap = null;
    }
    for (const x of lane.root.querySelectorAll('.taking')) x.classList.remove('taking');
    if (!s) return;
    const node = el('div', {
      class: `tab-gap${once ? ' once' : ''}`,
      'aria-hidden': 'true',
      style: { '--room': `${lane.room}px` },
    });
    s.list.insertBefore(node, s.ref?.parentNode === s.list ? s.ref : null);
    if (!once) node.getBoundingClientRect();
    node.classList.add('open');
    lane.gap = { node, at: i };
    if (s.into) node.closest('.tab-set, .tab-spill')?.classList.add('taking');
  }

  // ---- picking up ----
  nav.addEventListener('pointerdown', (e) => {
    if (c) {
      if (!e.isPrimary) back();
      return;
    }
    const row = e.target.closest('[data-board], [data-group]');
    if (!row || e.button || !e.isPrimary || e.shiftKey || adds(e) || !can()) return;
    ate = false;
    c = {
      pointer: e.pointerId,
      row,
      key: row.dataset.board || row.dataset.group,
      x0: e.clientX,
      y0: e.clientY,
      x: e.clientX,
      y: e.clientY,
      finger: e.pointerType !== 'mouse',
      on: false,
      moved: false,
    };
    if (!c.finger) return;
    c.timer = setTimeout(lift, HOLD);
    // The touch ends on what it began on, which may be drawn anew by then: without this a click comes after it.
    e.target.addEventListener(
      'touchend',
      (t) => {
        if (ate && t.cancelable) t.preventDefault();
        ate = false;
      },
      { passive: false, once: true },
    );
  });
  function lift() {
    if (!c.row.isConnected || !can()) {
      clearTimeout(c.timer);
      c = null;
      return;
    }
    const { row, key } = c,
      all = chosen(),
      group = row.dataset.group;
    c.across = across();
    c.on = true;
    c.held = group
      ? { group }
      : {
          boards: all.includes(key)
            ? rows()
                .flatMap((r) => boardsOf(r).map((b) => b.id))
                .filter((id) => all.includes(id))
            : [key],
        };
    const scroller = c.across ? nav : nav.querySelector('.tab-list'),
      r = group ? row.getBoundingClientRect() : whole(row).getBoundingClientRect(),
      n = c.held.boards?.length || 1;
    c.home = r;
    c.float = picture(row, r, n);
    c.spring = [];
    const size = end(r) - start(r),
      high = r.height * Math.min(n, MOST) + 2 * (Math.min(n, MOST) - 1);
    c.high = high;
    c.bar = c.lane = { room: c.across ? size : high, root: nav.querySelector('.tab-list'), scroller, across: c.across };
    for (const k of c.held.boards || [group]) {
      const x = find(nav, k);
      if (x) whole(x).classList.add('lifted');
    }
    measure(c.bar);
    c.from = placeIn(c.bar.places, spotOf(rows(), c.held));
    Object.assign(c, { i: c.from, side: 'before' });
    if (!c.bar.places[c.i].onto) gapAt(c.bar, c.i, true);
    document.body.append(c.float);
    nav.classList.add('tab-dragging');
    try {
      nav.setPointerCapture(c.pointer);
    } catch {}
    if (c.finger) navigator.vibrate?.(10);
    requestAnimationFrame(scrolls);
  }
  /** What goes along with the pointer: a picture of the row, with how many when there are more, and its name where only icons show. */
  function picture(row, r, n) {
    const group = row.dataset.group,
      x = (group ? row : whole(row)).cloneNode(true),
      name = row.querySelector('.tab-name')?.textContent || '';
    for (const y of [x, ...x.querySelectorAll('*')])
      for (const a of ['data-board', 'data-group', 'data-boards', 'aria-current', 'id', 'title']) y.removeAttribute(a);
    for (const y of [x, ...x.querySelectorAll('button')]) y.tabIndex = -1;
    if (group && !across()) {
      // it goes folded, however it stood
      const g = rowOf(group);
      x.setAttribute('aria-expanded', 'false');
      x.querySelector('.tab-caret')?.classList.remove('on');
      if (!x.querySelector('.tab-count')) x.append(el('span', { class: 'tab-count' }, String(g.boards.length)));
    }
    return el(
      'div',
      {
        class: `tab-float${n > 1 ? ' many' : ''}`,
        'aria-hidden': 'true',
        inert: true,
        style: { left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px` },
      },
      el(
        'div',
        { class: 'tab-float-in' },
        el('div', { class: 'tab-list' }, group ? el('div', { class: 'tab-set' }, x) : x),
        n > 1 ? el('span', { class: 'tab-float-more' }, String(n)) : null,
        el('span', { class: 'tab-float-name' }, n > 1 ? `${name} and ${n - 1} more` : name),
      ),
    );
  }

  // ---- in hand ----
  addEventListener('pointermove', (e) => {
    if (!c || e.pointerId !== c.pointer) return;
    c.x = e.clientX;
    c.y = e.clientY;
    const far = Math.hypot(c.x - c.x0, c.y - c.y0);
    if (!c.on) {
      if (c.finger) {
        if (far > 8) {
          clearTimeout(c.timer);
          c = null;
        }
        return;
      } // it scrolls the list
      if (far < 4) return;
      lift();
      if (!c) return;
    }
    if (c.finger && !c.moved && far < 8) return;
    c.moved = true;
    follow();
  });
  /** A finger hides what's under it, so there the row goes above it, bit by bit as it leaves its place. */
  function follow() {
    const dx = c.x - c.x0,
      dy = c.y - c.y0,
      up = !c.finger ? 0 : c.across ? 70 : Math.min(RAISED, Math.hypot(dx, dy));
    c.dx = dx;
    c.dy = c.across && c.finger ? Math.max(0, dy - up) : dy - up;
    c.float.style.transform = `translate3d(${c.dx}px, ${c.dy}px, 0)`;
    aim();
  }
  const middle = (lane) => {
    const h = c.home;
    return lane.across ? h.left + c.dx + h.width / 2 : h.top + c.dy + h.height / 2;
  };
  const along = (lane) => {
    const r = lane.scroller.getBoundingClientRect();
    return middle(lane) - (lane.across ? r.left - lane.scroller.scrollLeft : r.top - lane.scroller.scrollTop);
  };
  function aim() {
    const r = c.bar.scroller.getBoundingClientRect(),
      { x, y } = c,
      low = c.finger ? 2 * AWAY : AWAY,
      box = c.spill?.root.getBoundingClientRect();
    const under = c.held.boards && document.elementFromPoint(x, y)?.closest('.tab-new-set, .tab-picked'),
      onNew = under && nav.contains(under) ? under : null;
    const inSpill =
      box &&
      c.home.top + c.dy + c.home.height / 2 > r.bottom &&
      x > box.left - AWAY &&
      x < box.right + AWAY &&
      y < box.bottom + low;
    const away =
      !onNew &&
      !inSpill &&
      (c.across
        ? y < r.top - AWAY || y > r.bottom + low || x < r.left - AWAY || x > r.right + AWAY
        : x < r.left - AWAY || x > r.right + AWAY || y < r.top - AWAY || y > r.bottom + low);
    c.new = !!onNew;
    c.away = away;
    c.float.classList.toggle('away', away);
    for (const n of nav.querySelectorAll('.tab-new-set, .tab-picked')) n.classList.toggle('onto', n === onNew);
    c.float.classList.toggle('over', !!c.marked && !inSpill);
    if (inSpill) {
      const s = c.spill;
      c.lane = s;
      clearTimeout(c.opens);
      if (s.i === undefined) s.i = s.places.length - 1;
      s.i = placeAt(s.places, { i: s.i }, along(s), s.room).i;
      return gapAt(s, s.i);
    }
    if (c.lane !== c.bar) {
      gapAt(c.lane, -1);
      c.lane.i = undefined;
      c.lane = c.bar;
    }
    if (onNew || away) {
      c.i = c.from;
      mark(null);
      return c.bar.places[c.i].onto ? null : gapAt(c.bar, c.i);
    }
    const p = along(c.bar);
    if (c.just !== undefined) {
      if (Math.abs(p - c.just) < 14) return;
      c.just = undefined;
    } // a group opened under it just now
    const now = placeAt(c.bar.places, { i: c.i, from: c.side }, p, c.bar.room),
      s = c.bar.places[now.i];
    if (now.i === c.i && (c.marked || !s.onto)) return s.onto ? null : gapAt(c.bar, c.i);
    c.i = now.i;
    c.side = now.from;
    mark(s.onto || null);
    if (!s.onto) gapAt(c.bar, c.i);
  }
  /** A folded group that would take it, which opens when they stay on it. */
  function mark(id) {
    if ((c.marked || null) === id) return;
    clearTimeout(c.opens);
    if (c.marked) find(nav, c.marked)?.classList.remove('onto');
    c.float.classList.toggle('over', !!id);
    if (c.spill) {
      c.spill.root.remove();
      c.spill = null;
    }
    c.marked = id;
    if (!id) return;
    find(nav, id).classList.add('onto');
    c.opens = setTimeout(() => opens(id), OPENS);
  }
  function opens(id) {
    if (c?.marked !== id) return;
    const head = find(nav, id);
    if (c.across) {
      const r = head.getBoundingClientRect(),
        root = listOf(id);
      root.classList.add('tab-spill');
      document.body.append(root);
      root.style.left = `${Math.max(6, Math.min(r.left, innerWidth - root.offsetWidth - 6))}px`;
      root.style.top = `${r.bottom + 6}px`;
      for (const k of c.held.boards || [c.held.group]) {
        const x = find(root, k);
        if (x) whole(x).classList.add('lifted');
      }
      c.spill = { root, scroller: root, across: false, group: id, room: c.high };
      return measure(c.spill);
    }
    c.marked = null;
    c.float.classList.remove('over');
    c.spring.push(id);
    unfold(id);
    for (const k of c.held.boards || [c.held.group]) {
      const x = find(nav, k);
      if (x) whole(x).classList.add('lifted');
    }
    measure(c.bar);
    c.from = placeIn(c.bar.places, spotOf(rows(), c.held));
    c.i = c.bar.places.findIndex((s) => s.into === id);
    c.just = along(c.bar);
    gapAt(c.bar, c.i);
  }
  /** Near an end of the bar, it scrolls, faster the nearer. */
  function scrolls() {
    if (!c?.on) return;
    requestAnimationFrame(scrolls);
    if (!c.moved || c.away || c.new) return;
    const { scroller: s, across: side } = c.lane,
      r = s.getBoundingClientRect(),
      p = middle(c.lane),
      a = (side ? r.left : r.top) + NEAR - p,
      z = p - (side ? r.right : r.bottom) + NEAR,
      by = Math.min(1, Math.max(a, z, 0) / NEAR) ** 2 * 12 * (a > z ? -1 : 1);
    if (!by) return;
    const was = side ? s.scrollLeft : s.scrollTop;
    s.scrollBy(side ? by : 0, side ? 0 : by);
    if ((side ? s.scrollLeft : s.scrollTop) !== was) aim();
  }
  nav.addEventListener(
    'scroll',
    () => {
      if (c?.on && c.moved) aim();
    },
    { capture: true, passive: true },
  );

  // ---- letting go ----
  /** Put everything back as the tabs draw it, and answer what was in hand. */
  function done(into = '') {
    const was = c;
    c = null;
    clearTimeout(was.timer);
    clearTimeout(was.opens);
    was.spill?.root.remove();
    nav.classList.remove('tab-dragging');
    for (const id of was.spring) if (id !== into) fold(id);
    return was;
  }
  /** What was carried goes to its row, or into the folded group that took it. */
  function land(was, into) {
    const node = into ? null : find(nav, was.key),
      head = node || (into && find(nav, into)) || nav.querySelector(`[data-boards~="${was.key}"]`),
      { float } = was;
    if (!head || STILL.matches) return float.remove();
    const to = (node ? (node.dataset.group ? node : whole(node)) : head).getBoundingClientRect(),
      row = node && whole(node),
      at = `translate3d(${to.left - was.home.left}px, ${to.top - was.home.top}px, 0)`;
    row?.classList.add('landing');
    float.classList.add('lands');
    const over = () => {
      float.remove();
      row?.classList.remove('landing');
    };
    float
      .animate(
        [
          { transform: float.style.transform || 'none', opacity: 1 },
          { transform: at, opacity: node ? 1 : 0 },
        ],
        { ...LAND, fill: 'forwards' },
      )
      .finished.then(over, over);
  }
  function back() {
    if (!c) return;
    if (!c.on) {
      clearTimeout(c.timer);
      c = null;
      return;
    }
    const was = done();
    draw();
    land(was);
  }
  const stop = (e) => {
    e.stopPropagation();
    e.preventDefault();
  };
  addEventListener('pointerup', (e) => {
    if (!c || e.pointerId !== c.pointer) return;
    if (!c.on) {
      clearTimeout(c.timer);
      c = null;
      return;
    }
    ate = c.finger;
    addEventListener('click', stop, { capture: true, once: true });
    setTimeout(() => removeEventListener('click', stop, true)); // letting go isn't a press
    if (!c.moved) {
      // a finger that only held: its menu
      const { key, x, y, float } = done();
      draw();
      float.remove();
      const node = find(nav, key);
      if (node) menu(node, x, y);
      return;
    }
    if (c.away || !can()) return back();
    if (c.new) {
      const was = done();
      was.float.remove();
      draw();
      return fresh(was.held.boards);
    }
    const { places } = c.lane,
      { into, before, onto } = places[c.lane === c.bar ? c.i : c.lane.i],
      to = onto ? { onto } : { into, before },
      was = done(into);
    drop(was.held, to);
    land(was, onto || (was.across && into) || '');
  });
  addEventListener('pointercancel', (e) => {
    if (c && e.pointerId === c.pointer) back();
  });
  addEventListener('blur', () => {
    if (c?.on) back();
  });
  document.addEventListener(
    'keydown',
    (e) => {
      if (c?.on && e.key === 'Escape') {
        stop(e);
        back();
      }
    },
    true,
  );
  // Once a finger has picked something up it no longer scrolls, and the browser's own menu for a hold stays away.
  nav.addEventListener(
    'touchmove',
    (e) => {
      if (c?.on && e.cancelable) e.preventDefault();
    },
    { passive: false },
  );
  nav.addEventListener(
    'contextmenu',
    (e) => {
      if (c?.on || c?.finger) stop(e);
    },
    true,
  );

  return { on: () => !!c?.on, back };
}
