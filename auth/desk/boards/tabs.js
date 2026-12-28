// The boards' tabs: down the side of the desk, along its top, or on a phone as a list under one button. Boards can be put in
// groups, which fold away. Where the tabs are and which boards go together is each person's own setting (src/boards/desk.js,
// settings.tabs: { top, groups: [{ id, name, boards, colour }], order }, tab-tree.js), so neither goes along when a board is shared. order: the ids of
// the boards and groups as they stand, once anything was moved. Which groups are folded, and whether the side bar is only its icons,
// is in tab-folds.js. Carrying them to another place is in carry.js.
import { makeCarry, nudged } from './carry.js';
import { makeShelfCarry } from './shelf-carry.js';
import { flat, inGroups, keyOf } from './tab-tree.js';
import { lettersOf } from './letters.js';
import { colourCss, isColour } from '../cards/dress.js';

const MAX_NAME = 60,
  MANY = 12; // MANY: with more boards than this, there's a way to find one
/** The colours groups get by themselves, in turn. The ones like the mark on chosen boards come last. */
const IN_TURN = ['blue', 'green', 'violet', 'gold', 'teal', 'pink', 'brown', 'grey', 'red', 'orange'];
/** The groups, each with a colour: its own, or else the first that no other has. */
export function coloured(groups) {
  const used = groups.map((g) => g.colour).filter(isColour);
  return groups.map((g, i) => {
    if (isColour(g.colour)) return g;
    const colour = IN_TURN.find((c) => !used.includes(c)) || IN_TURN[i % IN_TURN.length];
    used.push(colour);
    return { ...g, colour };
  });
}
/** The boards from one row to another, both in. rows: what the bar shows, from the top: [{ board }], or [{ boards }] for a folded group, whose boards aren't seen and so aren't chosen. */
export function between(rows, from, to) {
  const at = (id) => rows.findIndex((r) => r.board === id || r.boards?.includes(id)),
    z = at(to),
    a = at(from) < 0 ? z : at(from);
  return rows.slice(Math.min(a, z), Math.max(a, z) + 1).flatMap((r) => r.board || []);
}
/** Whether a press adds to what's chosen, or takes out of it: with ⌘, or Ctrl where that isn't a right-click. */
export const adds = (e) => e.metaKey || (e.ctrlKey && !/Mac|iP(hone|ad|od)/.test(globalThis.navigator?.platform || ''));

/** How long the bar takes to go narrow or wide, in ms (desk.css has it too), and its rows to get to their places. */
export const SLIDE = 220;
const MOVE = { duration: 200, easing: 'cubic-bezier(.3, 0, .2, 1)' },
  STILL = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)');

const FOLDED_UP = 'inset(0 0 100% 0 round 0 0 8px 8px)',
  OPENED = 'inset(0 0 0% 0 round 0 0 8px 8px)';

/**
 * nav: where the tabs are drawn. boards(): those with a tab; current(): the open one's id; groups(); waits(id): how many of its chains
 * wait for a yes; runs(id): whether it goes on in the background; fresh(id): whether an agent made it and it wasn't opened yet; by(id): who made it, or ''; mark(board): its icon; place(): 'side', 'top' or 'phone'. open(id), rename(id) and nameGroup(group, name) do what
 * they say. order(): the order of their own, or null; put(held, place): keep a board or group elsewhere (carry.js); menu(node, x, y): open its menu. drawn(): they were drawn anew. find(): look for a board by its name, offered once there are many. add(), remove() and move() answer what does it, (), (id) and (boards, group), or null while it can't be done. kept(id): removing it only closes it.
 * allWaits(): what a phone shows of all that waits for them (agents/all-waits.js): { nowWaits, listWaits }, or nothing.
 * foot(): the System board, or nothing: at the end of a phone's list, and elsewhere drawn by the desk itself. It's in no group and isn't carried.
 * routines(went): the row that opens the routines on a phone, or nothing (agents/routine-row.js).
 * folds: what's folded away, and keeping it (tab-folds.js).
 * shelf: what stands before them, the boards that run and the pinned ones (shelf.js).
 * choices(boards): the menu for several boards; newGroup(boards) puts them in a new one.
 */
export function makeTabs({
  el,
  fill,
  icon,
  iconButton,
  openMenu,
  nav,
  boards,
  current,
  groups,
  waits,
  runs = () => false,
  fresh = () => false,
  by = () => '',
  mark,
  place,
  open,
  rename,
  add,
  find = null,
  remove,
  kept = () => false,
  move,
  choices,
  newGroup,
  nameGroup,
  order = () => null,
  put,
  menu,
  foot = () => null,
  routines = null,
  allWaits = () => null,
  folds,
  shelf,
  drawn = () => {},
}) {
  // Read again only when what's kept changed, also on another device: while something is carried a group can stand open for a moment.
  const folded = new Set();
  let asKept = '';
  function readFolded() {
    const ids = folds.folded(),
      now = ids.join(' ');
    if (now === asKept) return;
    asKept = now;
    folded.clear();
    for (const id of ids) folded.add(id);
  }
  const keepFolded = () => folds.setFolded([...folded]);
  let listed = false; // on a phone: whether the list is open
  // Choosing several boards: Shift-press for all from the last one to this one, ⌘ or Ctrl for one more or less. The open board counts
  // as the first. `picking` is the way without a keyboard (New group, or "Choose several" in a board's menu): each press chooses.
  const chosen = new Set();
  let last = null,
    picking = ''; // '', 'some' or 'group' (for a new group)
  const choosing = () => chosen.size > 0 || !!picking;
  const drop = () => {
    chosen.clear();
    last = null;
    picking = '';
  };
  const rows = () =>
    [...nav.querySelectorAll('.tab-list :is([data-board], [data-boards])')].map((x) =>
      x.dataset.board ? { board: x.dataset.board } : { boards: x.dataset.boards.split(' ') },
    );
  function choose(id, e) {
    const from = last ?? (picking ? id : current()),
      add = adds(e);
    if (e.shiftKey) {
      if (!add && !picking) chosen.clear();
      for (const x of between(rows(), from, id)) chosen.add(x);
      last = from;
    } else {
      if (!choosing() && id !== current() && rows().some((r) => r.board === current())) chosen.add(current());
      if (!chosen.delete(id)) chosen.add(id);
      last = id;
    }
    draw();
    if (!e.detail) nav.querySelector(`[data-board="${id}"]`)?.focus({ preventScroll: true }); // from the keyboard: it was drawn anew
  }
  /** Begin choosing by presses alone. */
  function pick(id = '', what = 'some') {
    if (!choosing()) drop();
    picking = what;
    if (id) {
      chosen.add(id);
      last = id;
    }
    if (place() === 'phone') listed = true;
    draw();
  }
  function stopChoosing() {
    if (choosing()) {
      drop();
      draw();
    }
  }
  const group = (ids) => {
    drop();
    newGroup(ids);
  };
  /** What stands in New group's place while boards are chosen: how many, what to do with them, and a way out. */
  function strip() {
    const n = chosen.size,
      ids = [...chosen],
      fresh = picking === 'group' || !groups().length;
    const go = el(
      'button',
      {
        type: 'button',
        class: 'tab-go',
        disabled: !n || null,
        title: fresh ? 'Put them in a new group' : 'Put them in a group…',
        'aria-haspopup': fresh ? null : 'menu',
        onclick: () => {
          if (fresh) return group(ids);
          const r = go.getBoundingClientRect();
          openMenu(r.left, r.bottom + 4, choices(ids), { title: many(n), icon: (x) => x && icon(x), restore: go });
        },
      },
      icon('folder'),
      el('span', {}, 'Group'),
    );
    return el(
      'div',
      { class: 'tab-picked', role: 'group', 'aria-label': 'Chosen boards' },
      el('span', { class: 'tab-name', role: 'status' }, n ? many(n) : 'Choose boards'),
      go,
      iconButton('close', 'Stop choosing', stopChoosing, { class: 'icon tab-delete' }),
    );
  }
  const many = (n) => `${n} board${n === 1 ? '' : 's'}`;
  const waiting = (ids) => {
    const n = ids.reduce((sum, id) => sum + (waits(id) || 0), 0);
    return n ? el('span', { class: 'waits', title: 'Chains waiting for your yes' }, String(n)) : null;
  };
  /** A spark for a board an agent made that wasn't opened yet. A folded group carries it for the boards in it. */
  const news = (ids) => {
    const id = ids.find(fresh);
    return id ? el('span', { class: 'tab-new', role: 'img', 'aria-label': `New. ${by(id)}` }, icon('spark')) : null;
  };
  /** A mark for a board that goes on running while another one is open. */
  const going = (ids) =>
    ids.some(runs)
      ? el(
          'span',
          {
            class: 'tab-runs',
            role: 'img',
            'aria-label': 'Running in the background',
            title: 'Running in the background',
          },
          icon('keeps'),
        )
      : null;
  const name = (...text) => el('span', { class: 'tab-name' }, ...text);
  /** What the narrow bar has for a name (letters.js). */
  const letters = (x, group) =>
    el('span', { class: 'tab-letters', 'aria-hidden': 'true' }, lettersOf(x.name, group?.name));
  const caret = (on) => el('span', { class: `tab-caret${on ? ' on' : ''}`, 'aria-hidden': 'true' }, icon('unfold'));

  /** A press on a board's row: opens it, or chooses it. */
  function press(id, e) {
    if (move() && (picking || e.shiftKey || adds(e))) return choose(id, e);
    drop();
    listed = false;
    open(id);
  }
  function tab(b, group) {
    const on = b.id === current(),
      side = place() === 'side';
    const node = el(
      'button',
      {
        class: `tab${fresh(b.id) ? ' fresh' : ''}${chosen.has(b.id) ? ' chosen' : ''}`,
        type: 'button',
        'data-board': b.id,
        'aria-pressed': choosing() ? String(chosen.has(b.id)) : null,
        'aria-current': on ? 'page' : null,
        title:
          [side ? b.name : '', by(b.id), !side && on ? 'Double-click to rename' : ''].filter(Boolean).join('. ') ||
          null,
        onclick: (e) => press(b.id, e),
        ondblclick: (e) => {
          if (!picking && !e.shiftKey && !adds(e)) rename(b.id);
        },
      },
      mark(b),
      b.layout.icon ? null : letters(b, group),
      name(b.name),
      going([b.id]),
      news([b.id]),
      waiting([b.id]),
    );
    // The open board's tab holds a quiet ×, once there's more than one board. It asks before deleting.
    return on && remove() && !choosing()
      ? el(
          'span',
          { class: 'tab-group' },
          node,
          iconButton('close', `${kept(b.id) ? 'Close' : 'Delete'} the board ${b.name}`, () => remove()(b.id), {
            class: 'icon tab-delete',
          }),
        )
      : node;
  }
  /** What stands for a whole group: its name, and the open board's when that one is folded away in it. */
  const named = (g, mine, shut) => {
    const on = shut && mine.find((b) => b.id === current());
    return on ? name(el('span', { class: 'tab-in' }, `${g.name} / `), on.name) : name(g.name);
  };
  const tint = (g) => ({ '--set': colourCss(g.colour) });
  const row = (x, group) => (x.board ? tab(x.board, group) : section(x));
  function section({ group: g, boards: mine, rows }, shut = folded.has(g.id)) {
    const on = shut && mine.some((b) => b.id === current());
    return el(
      'div',
      { class: 'tab-set', role: 'group', 'aria-label': g.name, 'data-set': g.id },
      el(
        'button',
        {
          class: 'tab-head',
          style: tint(g),
          type: 'button',
          'data-group': g.id,
          'data-boards': shut ? mine.map((b) => b.id).join(' ') : null,
          'aria-expanded': String(!shut),
          'aria-current': on ? 'page' : null,
          title: shut ? `Open ${g.name}, ${many(mine.length)}` : `Collapse ${g.name}`,
          onclick: () => fold(g.id),
        },
        caret(!shut),
        letters(g),
        named(g, mine, shut),
        shut ? going(mine.map((b) => b.id)) : null,
        shut ? news(mine.map((b) => b.id)) : null,
        shut ? waiting(mine.map((b) => b.id)) : null,
        shut ? el('span', { class: 'tab-count' }, String(mine.length)) : null,
      ),
      shut
        ? null
        : el(
            'div',
            { class: 'tab-rows', style: tint(g) },
            rows.map((x) => row(x, g)),
          ),
    );
  }
  const setMark = (g) =>
    el(
      'span',
      { class: 'tab-mark', 'aria-hidden': 'true', style: { ...tint(g), '--theme': 'var(--set)' } },
      icon('folder'),
    );
  /** Along the top, a group is one tab with a list under it, so opening it moves nothing. */
  function dropdown({ group: g, boards: mine, rows }) {
    const on = mine.find((b) => b.id === current());
    const item = ({ board: b, ...x }) =>
      b
        ? {
            label: waits(b.id) ? `${b.name} (${waits(b.id)})` : b.name,
            icon: b,
            checked: b.id === current(),
            onSelect: () => open(b.id),
          }
        : { label: x.group.name, icon: x.group, items: () => x.rows.map(item) };
    const node = el(
      'button',
      {
        class: 'tab tab-drop',
        style: tint(g),
        type: 'button',
        'data-group': g.id,
        'data-boards': mine.map((b) => b.id).join(' '),
        'aria-haspopup': 'menu',
        'aria-current': on ? 'page' : null,
        onclick: () => {
          const r = node.getBoundingClientRect();
          openMenu(r.left, r.bottom + 4, rows.map(item), {
            title: g.name,
            icon: (x) => x && (x.boards ? setMark(x) : mark(x)),
            restore: node,
          });
        },
      },
      on ? mark(on) : setMark(g),
      named(g, mine, true),
      going(mine.map((b) => b.id)),
      news(mine.map((b) => b.id)),
      waiting(mine.map((b) => b.id)),
      el('span', { class: 'tab-count' }, String(mine.length)),
      caret(true),
    );
    return node;
  }
  function fold(id, shut = !folded.has(id)) {
    if (shut) folded.add(id);
    else folded.delete(id);
    keepFolded();
    draw();
    nav.querySelector(`[data-group="${id}"]`)?.focus({ preventScroll: true });
  }
  /** The rows of a column as they are on the screen now, on their way or not, by what they stand for. */
  function seen() {
    const list = nav.querySelector('.tab-list'),
      out = new Map();
    if (!list || STILL.matches || place() === 'top') return out;
    for (const x of list.querySelectorAll('[data-board], [data-group], .tab-add, .tab-picked')) {
      if (x.closest('.lifted')) continue;
      const node = x.closest('.tab-group') || x,
        moving = node.getAnimations().length;
      out.set(
        x.dataset.board ||
          x.dataset.group ||
          (x.matches('.tab-new-set, .tab-picked') ? 'set' : x.matches('.tab-find') ? 'find' : 'add'),
        {
          node,
          top: node.getBoundingClientRect().top,
          seen: moving ? +getComputedStyle(node).opacity : 1,
          open: x.getAttribute('aria-expanded'),
          set: x.matches('.tab-head') ? x.parentNode : null,
        },
      );
    }
    return out;
  }
  /** The rows of each open group, by the group, and how much of them shows while it's opening. */
  const opened = () =>
    new Map(
      [...nav.querySelectorAll('.tab-list .tab-rows')].map((node) => [
        node.parentNode.dataset.set,
        {
          node,
          top: node.getBoundingClientRect().top,
          ids: [...node.querySelectorAll('[data-board], [data-group]')].map((x) => x.dataset.board || x.dataset.group),
          clip: node.getAnimations().length ? getComputedStyle(node).clipPath : OPENED,
        },
      ]),
    );
  /** After they're drawn anew: each row goes from where it was to its place, a new one fades in, and one that's gone fades out where it was. The rows of a group that opens or folds are uncovered, or covered, by the edge of what's under them. */
  function settleRows(was, sets, typed) {
    if (!was.size) return;
    const now = seen(),
      list = nav.querySelector('.tab-list');
    if (!now.size) return;
    const after = opened(),
      whole = new Set(); // what comes or go with their group
    for (const [id, s] of after)
      if (!sets.has(id) && s.ids.every((x) => !was.has(x) && !whole.has(x))) {
        s.ids.forEach((x) => whole.add(x));
        s.node.animate([{ clipPath: FOLDED_UP }, { clipPath: OPENED }], MOVE);
      }
    const top = list.getBoundingClientRect().top - list.scrollTop;
    const leave = (node, at, frames, how) => {
      // only a picture of it: nothing finds it or presses it
      const x = node.cloneNode(true);
      for (const n of [x, ...x.querySelectorAll('*')])
        for (const a of ['data-board', 'data-group', 'data-boards', 'aria-current', 'id']) n.removeAttribute(a);
      x.classList.add('tab-gone');
      x.inert = true;
      x.setAttribute('aria-hidden', 'true');
      x.style.top = `${at - top}px`;
      list.append(x);
      x.animate(frames, { ...how, fill: 'forwards' }).finished.then(
        () => x.remove(),
        () => {},
      );
    };
    for (const [id, s] of sets)
      if (!after.has(id) && s.ids.every((x) => !now.has(x) && !whole.has(x))) {
        s.ids.forEach((x) => whole.add(x));
        leave(s.node, s.top, [{ clipPath: s.clip }, { clipPath: FOLDED_UP }], MOVE);
      }
    // A group that was there goes as one, on its colour; a board in it only as far as it moved within.
    const shift = new Map(
      [...now].filter(([id, r]) => r.set && was.has(id)).map(([id, r]) => [r.set, was.get(id).top - r.top]),
    );
    /** How far the group a row is in takes it already. */
    const taken = (node) => {
      const set = node?.closest('.tab-set');
      return set ? (shift.get(set) ?? taken(set.parentNode)) : 0;
    };
    for (const [set, all] of shift) {
      const by = all - taken(set.parentNode);
      if (Math.abs(by) > 0.5) set.animate([{ transform: `translateY(${by}px)` }, { transform: 'none' }], MOVE);
    }
    for (const [id, s] of after)
      if (!was.has(id) && !typed)
        s.node.animate(
          [{ backgroundColor: 'transparent' }, { backgroundColor: getComputedStyle(s.node).backgroundColor }],
          MOVE,
        );
    for (const [id, r] of now) {
      const old = was.get(id),
        by = old ? old.top - r.top - taken(r.node) : 0,
        from = old ? old.seen : typed || whole.has(id) ? 1 : 0;
      if (Math.abs(by) > 0.5 || from < 1)
        r.node.animate(
          [
            { transform: `translateY(${by}px)`, opacity: from },
            { transform: 'none', opacity: 1 },
          ],
          MOVE,
        );
      if (old?.open && old.open !== r.open)
        r.node
          .querySelector('.tab-caret svg')
          ?.animate(
            [{ rotate: r.open === 'true' ? '-90deg' : '0deg' }, { rotate: r.open === 'true' ? '0deg' : '-90deg' }],
            MOVE,
          );
    }
    for (const [id, old] of was)
      if (!now.has(id) && !typed && !whole.has(id))
        leave(old.node, old.top, [{ opacity: old.seen }, { opacity: 0 }], { duration: 120, easing: 'ease-out' });
  }
  const all = () => inGroups(boards(), groups(), order());
  const rowOf = (id) => flat(all()).find((r) => keyOf(r) === id);
  const shutAt = (id) => place() === 'top' || folded.has(id);
  function draw() {
    if (carry.on() || shelfCarry.on()) return; // something is in hand: they're drawn when it's let go
    readFolded();
    const was = seen(),
      sets = opened(),
      typed = !!nav.querySelector('.tab-input');
    for (const id of chosen) if (!boards().some((b) => b.id === id)) chosen.delete(id);
    if (!move()) drop();
    const where = place(),
      top = nav.querySelector('.tab-list')?.scrollTop || 0,
      shelfTop = nav.querySelector('.tab-shelf')?.scrollTop || 0,
      sys = foot(),
      on = [...boards(), ...(sys ? [sys] : [])].find((b) => b.id === current());
    const first = shelf.node({ press, signs: (id) => [news([id]), waiting([id])] });
    const list = all().map((x) => (x.group && where === 'top' ? dropdown(x) : row(x)));
    const plus = !add()
      ? null
      : where === 'top'
        ? iconButton('plus', 'New board', () => add()(), { class: 'icon tab-add' })
        : el(
            'button',
            {
              class: 'tab tab-add',
              type: 'button',
              title: 'New board',
              onclick: () => {
                listed = false;
                add()();
              },
            },
            icon('plus'),
            name('New board'),
          );
    const set =
      !move() || boards().length < 2
        ? null
        : choosing()
          ? strip()
          : where === 'top'
            ? iconButton('folder', 'New group', () => pick('', 'group'), { class: 'icon tab-add tab-new-set' })
            : el(
                'button',
                {
                  class: 'tab tab-add tab-new-set',
                  type: 'button',
                  title: 'New group',
                  onclick: () => pick('', 'group'),
                },
                icon('folder'),
                name('New group'),
              );
    const seek =
      !find || boards().length <= MANY
        ? null
        : where === 'top'
          ? iconButton('search', 'Find a board (⌘K or Ctrl K)', () => find(), { class: 'icon tab-add tab-find' })
          : el(
              'button',
              {
                class: 'tab tab-add tab-find',
                type: 'button',
                title: 'Find a board (⌘K or Ctrl K)',
                onclick: () => find(),
              },
              icon('search'),
              name('Find a board'),
            );
    nav.classList.toggle('choosing', choosing());
    if (where !== 'phone') {
      listed = false;
      fill(
        nav,
        where === 'top' ? seek : null,
        first,
        el('div', { class: 'tab-list' }, list),
        where === 'top' ? null : seek,
        plus,
        set,
      );
    } // along the top the tabs scroll, so it's before them
    else {
      const now = el(
        'button',
        {
          class: 'tab tab-now',
          type: 'button',
          'aria-current': 'page',
          'aria-expanded': String(listed),
          'aria-label': `Boards. Open now: ${on?.name}`,
          onclick: () => {
            listed = !listed;
            draw();
            nav.querySelector('.tab-now').focus();
          },
        },
        on && mark(on),
        name(on?.name || ''),
        listed ? null : news(boards().map((b) => b.id)),
        waiting(boards().map((b) => b.id)),
        allWaits()?.nowWaits,
        caret(true),
      );
      fill(
        nav,
        now,
        listed
          ? el(
              'div',
              { class: 'tab-list' },
              seek,
              first,
              list,
              plus,
              set,
              allWaits()?.listWaits,
              routines?.(() => {
                drop();
                listed = false;
                draw();
              }),
              sys
                ? el(
                    'button',
                    {
                      class: 'tab tab-foot',
                      type: 'button',
                      'aria-current': sys === on ? 'page' : null,
                      onclick: () => {
                        drop();
                        listed = false;
                        open(sys.id);
                        if (sys === on) draw();
                      },
                    },
                    mark(sys),
                    name(sys.name),
                    waiting([sys.id]),
                  )
                : null,
            )
          : null,
      );
    }
    const column = nav.querySelector('.tab-list');
    if (column) column.scrollTop = top;
    if (first) first.scrollTop = shelfTop;
    settleRows(was, sets, typed);
    drawn();
  }
  /** Type a group's name where it stands. */
  function renameGroup(id) {
    const g = groups().find((x) => x.id === id);
    if (!g) return;
    if (place() === 'phone' && !listed) {
      listed = true;
      draw();
    }
    const input = el('input', {
      class: 'tab-input',
      value: g.name,
      'aria-label': 'Group name',
      maxlength: String(MAX_NAME),
    });
    let over = false;
    const done = (save) => {
      if (over) return;
      over = true;
      const text = input.value.trim();
      if (save && text && text !== g.name) nameGroup(id, text);
      draw();
    };
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') done(true);
      if (e.key === 'Escape') done(false);
      e.stopPropagation();
    });
    input.addEventListener('blur', () => done(true));
    nav.querySelector(`[data-group="${id}"]`)?.replaceWith(input);
    input.select();
  }
  document.addEventListener('pointerdown', (e) => {
    if ((listed || choosing()) && !nav.contains(e.target) && !e.target.closest('.ctx')) {
      listed = false;
      drop();
      draw();
    }
  });
  // Escape lets go of the chosen boards, and does nothing else on the board then.
  document.addEventListener(
    'keydown',
    (e) => {
      if (
        e.key === 'Escape' &&
        choosing() &&
        !document.querySelector('.ctx:not(.fading), dialog[open]') &&
        !e.target.closest?.('input, textarea')
      ) {
        e.stopPropagation();
        stopChoosing();
      }
    },
    true,
  );
  nav.addEventListener('mousedown', (e) => {
    if (e.shiftKey) e.preventDefault();
  }); // no selecting of the names' text
  document.addEventListener('keydown', (e) => {
    if (listed && e.key === 'Escape') {
      listed = false;
      draw();
      nav.querySelector('.tab-now')?.focus();
    }
  });

  // Boards and groups can be carried to another place; the chosen ones go together. Alt and the arrows do the same.
  const carry = makeCarry({
    el,
    nav,
    rows: all,
    place,
    shut: shutAt,
    can: () => !!move(),
    chosen: () => [...chosen],
    adds,
    menu,
    draw: () => draw(),
    unfold: (id) => {
      folded.delete(id);
      const node = nav.querySelector(`[data-set="${id}"]`),
        x = section(rowOf(id));
      node.replaceWith(x);
      if (!STILL.matches) x.querySelector('.tab-rows').animate([{ clipPath: FOLDED_UP }, { clipPath: OPENED }], MOVE);
      drawn();
    },
    fold: (id) => {
      folded.add(id);
    },
    listOf: (id) => {
      const r = rowOf(id);
      return el(
        'div',
        { class: 'tab-list', style: tint(r.group) },
        r.rows.map((x) => (x.board ? tab(x.board) : section(x, true))),
      );
    },
    drop: (held, to) => {
      keepFolded();
      if (chosen.size) drop();
      if (!put(held, to)) draw();
    },
    fresh: (ids) => group(ids),
  });
  const shelfCarry = makeShelfCarry({
    nav,
    across: () => place() === 'top',
    ids: () => shelf.pinned(),
    can: () => !!move() && !choosing(),
    move: (id, before) => shelf.put({ board: id, on: true, before }),
    menu,
    still: () => STILL.matches,
    draw: () => draw(),
  });
  const said = el('p', { class: 'sr-only', role: 'status' });
  document.body.append(said);
  nav.addEventListener('keydown', (e) => {
    const [less, more] = place() === 'top' ? ['ArrowLeft', 'ArrowRight'] : ['ArrowUp', 'ArrowDown'],
      x = e.target.closest('[data-board], [data-group]');
    if (!e.altKey || e.metaKey || e.ctrlKey || (e.key !== less && e.key !== more) || !x || !move()) return;
    e.preventDefault();
    e.stopPropagation();
    const id = x.dataset.board || x.dataset.group,
      held = x.dataset.group ? { group: id } : { boards: chosen.has(id) ? [...chosen] : [id] },
      to = nudged(all(), held, e.key === more ? 1 : -1, shutAt);
    if (!to || !put(held, to)) return;
    nav.querySelector(`[data-board="${id}"], [data-group="${id}"]`)?.focus();
    const now = all(),
      g = flat(now).findLast((r) => r.rows?.some((x) => keyOf(x) === id)),
      list = (g?.rows || now).map(keyOf);
    said.textContent = `${list.indexOf(id) + 1} of ${list.length}${g ? ` in ${g.group.name}` : ''}`;
  });

  /** On a phone: puts the list away. */
  const shut = () => {
    if (listed) {
      listed = false;
      draw();
    }
  };
  /** Bring the open board's tab, or that of the folded group it's in, into view. */
  const showOpen = () =>
    nav.querySelector('.tab-list [aria-current="page"]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  return {
    draw,
    shut,
    showOpen,
    fold,
    carrying: () => carry.on() || shelfCarry.on(),
    renameGroup,
    pick,
    stopChoosing,
    chosen: () => [...chosen],
    narrow: folds.narrow,
    setNarrow: folds.setNarrow,
  };
}
