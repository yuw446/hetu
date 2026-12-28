// Right-click menus. One menu at a time, opened by a right-click, the keyboard's menu key (or Shift+F10), or a
// long press on a touch screen. Shift+right-click still gives the browser's own menu.
//
// Items: { label, icon, onSelect, danger, checked, disabled } | 'sep' | { label, row: [{ label, title, onSelect, on, cls }] }
//        | { label, icon, items: () => [...] } (a submenu: beside the menu with a mouse, or in its place, with a way back)
//        | { label, icon, checked, onSelect, stays: true } (a switch: pressing it leaves the menu open. In a plain list, checked is a getter, so it's read again)
//        | { label, hint: true } (a line that only tells something; strong: what the menu is about). Any item can have a key, the keyboard's way to it, or says: how it stands, in a few words.
//        one: with checked, it's one of several of which one is on.
// The menu is drawn inside the page, so in a Hetu pane it stays inside the pane.

import { makeGuard, makeStood } from '../custom/asked.js';
import { fadeAway } from './fading.js';

let open = null; // { root, restore, panels }: the menu, and the submenus beside it
/** What pressed last. Fingers can't point at something without pressing it, so they get submenus in the menu's place. */
let finger = false;
addEventListener(
  'pointerdown',
  (e) => {
    finger = e.pointerType === 'touch';
  },
  true,
);
const REST = 140,
  LEAVE = 320; // ms on an item before its submenu opens, and on another one before it closes, so the pointer can cross

function make(tag, props = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v === undefined || v === null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of kids.flat()) if (c !== null && c !== undefined && c !== false) el.append(c);
  return el;
}

/** True while a menu is open (a long press that opened one shouldn't also open what was pressed). */
export const isMenuOpen = () => !!open;

/** The open menu again, after something it shows changed. Only one whose items are a function has more to say. */
export function redrawMenu() {
  open?.again?.();
}

export function closeMenu({ refocus = true } = {}) {
  if (!open) return;
  const { restore, panels, stop, closed, chosen } = open;
  open = null;
  stop();
  for (const p of panels) fadeAway(p.root);
  removeEventListener('pointerdown', outside, true);
  removeEventListener('blur', onBlur);
  removeEventListener('wheel', onScroll, true);
  removeEventListener('resize', onBlur);
  document.removeEventListener('scroll', onScroll, true);
  closed?.(chosen);
  if (refocus && restore?.isConnected) restore.focus({ preventScroll: true });
}
const within = (e) => open.panels.some((p) => p.root.contains(e.target));
const outside = (e) => {
  if (open && !within(e)) closeMenu({ refocus: false });
};
const onBlur = () => closeMenu({ refocus: false });
const onScroll = (e) => {
  if (!open || within(e)) return;
  if (e.type === 'scroll' && open.by && !e.target.contains(open.by)) return; // what it stands by hasn't moved
  closeMenu({ refocus: false });
};

// In a Hetu pane the app is a page in a frame, so a click on the desk or another pane never reaches it.
// The desk says so: it posts { type: 'fran-menu-close' } to every pane when you press anywhere on it.
// Only the page that frames this one can send it, and all it can do is close an open menu.
addEventListener('message', (e) => {
  if (open && e.source === window.parent && window.parent !== window && e.data?.type === 'fran-menu-close')
    closeMenu({ refocus: false });
});
document.addEventListener('visibilitychange', () => {
  if (document.hidden) closeMenu({ refocus: false });
});

/**
 * Opens a menu at a point (client coordinates). `icon` draws an item's icon; `title` names the menu for screen
 * readers. `size` draws it smaller than usual (1), for a menu about something that is itself drawn small. Returns the
 * menu element. items: a list, or a function that gives it, for redrawMenu(). quiet: what has the focus keeps it, as a
 * text field does, which would otherwise think they're done with it. The arrow keys still go into the menu.
 * asked: a custom card asked for it, so only what's plainly meant counts as a press (asked.js), in its submenus too. 'stood': a finger's press
 * counts as well, once the menu has stood a moment. closed(chosen): it's gone.
 * up: it stands on that point, for a button at the bottom of the window. by: what it stands by, so something else that scrolls by itself, as a chat does
 * while an answer comes in, leaves it open.
 */
export function openMenu(
  x,
  y,
  items,
  {
    title = 'Actions',
    icon = () => null,
    restore = document.activeElement,
    into = document.body,
    size = 1,
    quiet = false,
    asked = false,
    closed = null,
    up = false,
    by = null,
  } = {},
) {
  closeMenu({ refocus: false });
  const panels = []; // the menu, then the submenu beside it, then that one's
  let timer = 0;
  const later = (fn, ms) => {
    clearTimeout(timer);
    timer = setTimeout(fn, ms);
  };
  const me = (open = { root: null, restore, panels, by, stop: () => clearTimeout(timer), closed, chosen: false }),
    guard = asked === 'stood' ? makeStood() : asked ? makeGuard() : null;
  const first = (el) => el.querySelector('button:not([disabled])')?.focus({ preventScroll: true });
  /** Close the submenus after this one. */
  const only = (panel) => {
    if (!panels.includes(panel)) return;
    while (panels.at(-1) !== panel) fadeAway(panels.pop().root);
    panel.on?.setAttribute('aria-expanded', 'false');
    panel.on?.classList.remove('ctx-on');
    panel.on = null;
  };

  /** One list of items. from: the item it's the submenu of, with the list that one is in. */
  function panelOf(items, name, from) {
    const root = make('div', { class: 'ctx', role: 'menu', 'aria-label': name, tabindex: '-1' }),
      panel = { root, from, on: null, over: null, back: null }; // on: the item whose submenu is open. over: the one the pointer is on
    if (size !== 1) root.style.setProperty('scale', String(size));
    // The tap that opened the menu ends in a click, which lands on whatever is there by then. An item takes only one that began on the menu.
    root.addEventListener(
      'pointerdown',
      () => {
        me.pressed = true;
      },
      true,
    );
    root.addEventListener(
      'click',
      (e) => {
        if (finger && e.detail && !me.pressed) {
          e.stopPropagation();
          e.preventDefault();
        }
      },
      true,
    );
    /** Open an item's submenu: beside this menu, or in its place where there's no room or a finger pressed. */
    const enter = (it, btn, { keys = false, hover = false } = {}) => {
      clearTimeout(timer);
      if (panel.on === btn) return keys ? first(panels[panels.indexOf(panel) + 1].root) : undefined;
      only(panel);
      if (!finger) {
        const next = panelOf(() => it.items(), it.label, { btn, panel });
        if (next) {
          panel.on = btn;
          btn.classList.add('ctx-on');
          btn.setAttribute('aria-expanded', 'true');
          if (keys) first(next.root);
          return;
        }
      }
      if (hover) return; // in the menu's place only when it's pressed
      draw(() => it.items(), { label: it.label, items: panel.list, back: panel.back });
      if (keys || !(quiet || guard)) first(root);
      place();
    };
    function draw(what, back = null) {
      only(panel);
      panel.back = back;
      panel.list = what;
      panel.over = null;
      if (!from || panels.includes(panel)) guard?.redrawn();
      const now = typeof what === 'function' ? what() : what;
      root.replaceChildren();
      if (back)
        root.append(
          make(
            'button',
            {
              class: 'ctx-item ctx-back',
              role: 'menuitem',
              type: 'button',
              'aria-label': `${back.label}, back`,
              onclick: () => {
                draw(back.items, back.back);
                if (!quiet && !guard) first(root);
                place();
              },
            },
            icon('back'),
            make('span', {}, back.label),
          ),
          make('div', { class: 'ctx-sep', role: 'separator' }),
        );
      for (const it of now) {
        if (!it) continue;
        if (it === 'sep') {
          if (root.lastChild && !root.lastChild.classList.contains('ctx-sep'))
            root.append(make('div', { class: 'ctx-sep', role: 'separator' }));
          continue;
        }
        if (it.hint) {
          root.append(make('p', { class: `ctx-hint${it.strong ? ' strong' : ''}` }, it.label));
          continue;
        }
        if (it.row) {
          root.append(
            make(
              'div',
              { class: 'ctx-row', role: 'group', 'aria-label': it.label },
              make('span', { class: 'ctx-row-label' }, it.label),
              make(
                'span',
                { class: 'ctx-row-btns' },
                it.row.map((b) =>
                  make(
                    'button',
                    {
                      class: `ctx-chip${b.on ? ' on' : ''}${b.cls ? ` ${b.cls}` : ''}`,
                      role: 'menuitemradio',
                      type: 'button',
                      'aria-checked': b.on ? 'true' : 'false',
                      'aria-label': b.title || b.label,
                      title: b.title,
                      onclick: () => {
                        me.chosen = true;
                        closeMenu();
                        b.onSelect();
                      },
                    },
                    b.label,
                  ),
                ),
              ),
            ),
          );
          continue;
        }
        const btn = make(
          'button',
          {
            class: `ctx-item${it.danger ? ' ctx-danger' : ''}`,
            type: 'button',
            title: it.title,
            disabled: it.disabled,
            role: it.checked === undefined ? 'menuitem' : it.one ? 'menuitemradio' : 'menuitemcheckbox',
            'aria-checked': it.checked !== undefined ? String(!!it.checked) : null,
            'aria-haspopup': it.items ? 'menu' : null,
            'aria-expanded': it.items ? 'false' : null,
            onclick: (e) => {
              if (it.items) return enter(it, btn, { keys: !e.detail }); // detail: 0 when a key pressed it
              if (it.stays) {
                it.onSelect?.();
                if (it.checked !== undefined) btn.setAttribute('aria-checked', String(!!it.checked)); // a menu given as a list isn't drawn again
                return redrawMenu();
              }
              me.chosen = true;
              closeMenu();
              it.onSelect?.();
            },
            // The pointer on an item opens its submenu, and leaves another one's.
            onpointermove: (e) => {
              if (e.pointerType === 'touch') return;
              if (panel.on === btn) {
                panel.over = null;
                return clearTimeout(timer);
              }
              if (panel.over === btn) return;
              panel.over = btn;
              if (!it.disabled && !quiet && !guard) btn.focus({ preventScroll: true }); // one item is lit, also after the keys were used
              later(
                () => {
                  if (panel.over !== btn || !btn.isConnected) return;
                  if (it.items && !it.disabled) enter(it, btn, { hover: true });
                  else only(panel);
                },
                panel.on ? LEAVE : REST,
              );
            },
            onpointerleave: () => {
              if (panel.over === btn) panel.over = null;
            },
          },
          icon(it.icon) || make('span', { class: 'ctx-gap' }),
          make('span', {}, it.label),
          it.says ? make('span', { class: 'ctx-key ctx-says' }, it.says) : null,
          it.key ? make('span', { class: 'ctx-key', 'aria-hidden': 'true' }, it.key) : null,
          it.items || it.goes
            ? make('span', { class: 'ctx-more', 'aria-hidden': 'true' }, '›')
            : it.stays && it.checked !== undefined
              ? make('i', { class: `ctx-switch${it.busy ? ' busy' : ''}`, 'aria-hidden': 'true' })
              : null,
        );
        if (it.items) btn.enter = () => enter(it, btn, { keys: true });
        root.append(btn);
      }
      if (root.lastChild?.classList?.contains('ctx-sep')) root.lastChild.remove();
    }
    /** Stays inside the window (or the pane): flips left or up when it would spill over. A submenu has no room there: then it answers false. */
    function place() {
      const W = innerWidth,
        H = innerHeight,
        m = 6;
      root.style.setProperty('max-height', `${(H - 2 * m) / size}px`);
      const r = root.getBoundingClientRect();
      let left, top;
      if (from) {
        const menu = from.panel.root.getBoundingClientRect(),
          at = from.btn.getBoundingClientRect();
        left = menu.right + 2;
        if (left + r.width + m > W) return false;
        top = at.top - 5 * size;
      } else {
        left = x + r.width + m > W ? Math.max(m, x - r.width) : x;
        top = up ? Math.max(m, y - r.height) : y;
      }
      if (top + r.height + m > H) top = Math.max(m, H - r.height - m);
      root.style.setProperty('left', `${left}px`);
      root.style.setProperty('top', `${top}px`);
      return true;
    }
    panel.again = () => {
      if (typeof panel.list !== 'function') return;
      const at = [...root.children].indexOf(document.activeElement);
      draw(panel.list, panel.back);
      // The same row keeps the focus. One that can't be pressed any more gives it to the first.
      if (at >= 0) {
        root.children[at]?.focus({ preventScroll: true });
        if (!root.contains(document.activeElement)) first(root);
      }
    };
    root.addEventListener('keydown', (e) => {
      const btns = [...root.querySelectorAll('button:not([disabled])')],
        i = btns.indexOf(document.activeElement);
      if (guard) {
        // no key chooses anything here: each only closes the menu, back to the card
        e.stopPropagation();
        if (guard.key(e.key) === 'wait') return;
        if (!e.ctrlKey && !e.metaKey && !e.altKey) e.preventDefault();
        return closeMenu();
      }
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        const n = btns.length;
        btns[i < 0 ? (e.key === 'ArrowDown' ? 0 : n - 1) : (i + (e.key === 'ArrowDown' ? 1 : -1) + n) % n]?.focus();
      } else if (e.key === 'Home') {
        e.preventDefault();
        btns[0]?.focus();
      } else if (e.key === 'End') {
        e.preventDefault();
        btns.at(-1)?.focus();
      } else if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        closeMenu();
      } else if (e.key === 'Tab') {
        e.preventDefault();
        closeMenu();
      } else if (e.key === 'ArrowRight' && btns[i]?.enter) {
        e.preventDefault();
        btns[i].enter();
      } else if (e.key === 'ArrowLeft' && panel.back) {
        e.preventDefault();
        root.querySelector('.ctx-back').click();
      } else if (e.key === 'ArrowLeft' && from) {
        e.preventDefault();
        only(from.panel);
        from.btn.focus({ preventScroll: true });
      }
      e.stopPropagation(); // the page's own shortcuts (quick add, zoom) wait while the menu is open
    });
    root.addEventListener('contextmenu', (e) => e.preventDefault());
    if (guard) {
      // before anything in the menu hears of it
      const at = (e) => e.target.closest('button');
      root.addEventListener(
        'pointermove',
        (e) => {
          if (e.pointerType === 'mouse') guard.move(at(e), e.screenX, e.screenY);
        },
        true,
      );
      root.addEventListener('pointerleave', (e) => {
        if (e.pointerType === 'mouse') guard.left(e.screenX, e.screenY);
      });
      root.addEventListener(
        'pointerdown',
        (e) => {
          guard.down(at(e), e.pointerType);
          if (e.pointerType !== 'mouse' && !guard.fingers) closeMenu();
        },
        true,
      );
      root.addEventListener(
        'click',
        (e) => {
          if (!guard.click(at(e), !e.detail)) {
            e.preventDefault();
            e.stopImmediatePropagation();
          }
        },
        true,
      );
    }
    if (quiet || guard) root.addEventListener('mousedown', (e) => e.preventDefault());
    // On the way over to a submenu the pointer crosses other items: once it's here, those don't count.
    root.addEventListener('pointerenter', () => {
      clearTimeout(timer);
      for (const p of panels) p.over = null;
    });
    draw(items);
    into.append(root); // into: an open dialog, when the menu is for something in it
    if (!place()) {
      root.remove();
      return null;
    }
    panels.push(panel);
    return panel;
  }
  const { root } = panelOf(items, title);
  me.root = root;
  me.again = () => {
    if (panels.some((p) => p.root.querySelector(':active'))) return setTimeout(redrawMenu, 100); // a press that's on the way isn't lost
    (panels.find((p) => p.root.contains(document.activeElement)) || panels[0]).again();
  };
  if (guard) root.focus({ preventScroll: true });
  else if (!quiet) first(root);
  else {
    // The keys go to the field, so the menu hears them first: arrows go into it, Escape closes it, and typing goes on without it.
    const key = (e) => {
      if (panels.some((p) => p.root.contains(e.target)) || ['Shift', 'Control', 'Alt', 'Meta'].includes(e.key)) return;
      if (['ArrowDown', 'ArrowUp', 'Escape'].includes(e.key)) {
        e.preventDefault();
        e.stopPropagation();
        if (e.key === 'Escape') closeMenu();
        else first(root);
      } else closeMenu();
    };
    addEventListener('keydown', key, true);
    const { stop } = me;
    me.stop = () => {
      stop();
      removeEventListener('keydown', key, true);
    };
  }
  addEventListener('pointerdown', outside, true);
  addEventListener('blur', onBlur);
  addEventListener('wheel', onScroll, true); // a board that pans by wheel sends no scroll
  addEventListener('resize', onBlur);
  document.addEventListener('scroll', onScroll, true);
  return root;
}

/**
 * Wires right-click menus on `scope`. `pick(target)` returns { items, title, size } for what was right-clicked, or null to
 * leave the browser's own menu. Also opens on a long press on a touch screen. opts.text(field): the same for a text field
 * (textmenu.js). A finger's long press there goes on choosing text, and Shift gives the browser's menu, with its spelling.
 */
export function contextMenus(scope, pick, opts = {}) {
  let fired = false; // a long press opened the menu: its tap mustn't also open what was pressed
  const show = (target, x, y, e, m = pick(target)) => {
    if (!m) return false;
    e?.preventDefault();
    openMenu(x, y, m.items, {
      ...opts,
      title: m.title,
      size: m.size,
      into: m.into,
      quiet: m.quiet,
      restore: m.restore || target.closest('button, a, [tabindex]') || document.activeElement,
    });
    return true;
  };
  let before = null; // what had focus before the press, to tell editing text from clicking a title
  scope.addEventListener(
    'pointerdown',
    (e) => {
      before = document.activeElement;
      fired = false;
    },
    true,
  );
  scope.addEventListener('contextmenu', (e) => {
    const keyboard = !e.clientX && !e.clientY;
    if (e.shiftKey && !keyboard) return; // Shift+right-click: the browser's own menu
    if (fired && open) {
      e.preventDefault();
      return;
    } // Android after a long press: already open
    const editable = e.target.closest?.('[contenteditable]:not([contenteditable="false"])');
    let field = e.target.closest?.('input, textarea, select');
    if (!field && editable && (keyboard || editable.contains(before))) field = editable; // typing in it
    if (field && (finger || !opts.text)) return;
    let x = e.clientX,
      y = e.clientY;
    // From the keyboard there's no pointer: open at the focused thing.
    if (!x && !y && e.target.getBoundingClientRect) {
      const r = e.target.getBoundingClientRect();
      x = r.left + 16;
      y = r.bottom - 4;
    }
    if (!field) show(e.target, x, y, e);
    else {
      const m = opts.text(field);
      if (m) show(field, x, y, e, m);
    }
  });
  // A long press on touch. iPhones don't send contextmenu, so this covers them; on Android it may already have
  // fired, and the menu opens once either way.
  let timer = 0,
    start = null;
  scope.addEventListener('pointerdown', (e) => {
    if (!e.isPrimary) return cancel(); // a second finger: a pinch
    if (e.pointerType !== 'touch' || e.target.closest?.('input, textarea, select, [contenteditable], [data-holds]'))
      return; // the last has something of its own for a finger that rests (cards/hold.js)
    start = { x: e.clientX, y: e.clientY, target: e.target };
    clearTimeout(timer);
    timer = setTimeout(() => {
      // A link that shows its quick view when it's held (notes/quick-look.js) has no menu that way.
      if (start && !open && !start.target.closest?.('[data-quick]')) {
        fired = show(start.target, start.x, start.y);
        if (fired) navigator.vibrate?.(10);
      }
    }, 500);
  });
  const cancel = () => {
    clearTimeout(timer);
    start = null;
  };
  scope.addEventListener('pointermove', (e) => {
    if (start && Math.hypot(e.clientX - start.x, e.clientY - start.y) > 8) cancel();
  });
  scope.addEventListener('pointerup', cancel);
  scope.addEventListener('pointercancel', cancel);
  // The tap that ends a long press doesn't also open the task.
  scope.addEventListener(
    'click',
    (e) => {
      if (fired) {
        e.preventDefault();
        e.stopPropagation();
        fired = false;
      }
    },
    true,
  );
}
