// Shift and ⌘ for fingers: a small pad at the edge of a screen that has no keyboard. Hold a key and use the other hand, or tap
// it to keep it on until the next tap. What's pressed meanwhile carries the key as it does from a keyboard, so the desk's own
// code (choosing cards and boards, the box, the sockets' marks) has one thing to hear, and nothing to know of the pad.
const TAP = 350; // ms: a shorter press, with nothing else pressed during it, keeps the key on
const REST = 450; // ms a finger rests before that's a menu's press, not a tap
const SLIP = 10; // px a tap may slip
const QUIET = 5 * 60e3; // ms without a real keyboard's key, after which a finger brings the pad back
const PLACE = 'hetu-desk:hold-keys';
const PRESSES = ['pointerdown', 'pointermove', 'pointerup', 'mousedown', 'mouseup', 'click'];

/** What a press on a key leads to, when it's let go of: whether the key stays on. was: it was on before; used: something else was pressed meanwhile. */
export const staysOn = ({ was, used, ms }) => !was && !used && ms < TAP;
/** Whether the keys do something now. locked() asks about the open board, so it's asked only once there is one: the page's first looks come before that. */
export const keysWork = ({ board, away, locked }) => !!board && !away && !locked();
/** Where the pad's top goes: a share of the room between the bars, kept inside it. */
export const topFor = (at, from, room) => from + Math.round(Math.min(1, Math.max(0, at)) * Math.max(0, room));

/**
 * stage: the board's element. can(): whether the keys do something now. folded: whether it begins folded, for someone who never
 * set it. typing(node): whether that's a field. Answers { root, check, letGo }: check() after anything that changes can().
 */
export function makeHoldKeys({ el, icon, iconButton, stage, can, typing, folded = false }) {
  const apple = /Mac|iP(hone|ad|od)/.test(navigator.platform || '');
  const keys = new Map(); // 'shiftKey' and 'metaKey', what an event calls them: { node, on, finger, since, used, was }
  const kept = (() => {
    try {
      return JSON.parse(localStorage.getItem(PLACE)) || {};
    } catch {
      return {};
    }
  })();
  let { right = false, at = 0.4, shut = folded } = kept,
    fingers = matchMedia('(pointer: coarse)').matches,
    typed = -QUIET;
  const save = () => {
    try {
      localStorage.setItem(PLACE, JSON.stringify({ right, at, shut }));
    } catch {}
  };

  function key(name, sign, word, says) {
    const node = el(
      'button',
      { type: 'button', class: 'hold-key', 'aria-label': word, title: says, 'aria-pressed': 'false' },
      el('span', { class: 'hold-sign', 'aria-hidden': 'true' }, sign),
      el('span', { class: 'hold-word' }, word),
    );
    const k = { node, on: false, finger: null, since: 0, used: false, was: false };
    keys.set(name, k);
    node.addEventListener('pointerdown', (e) => {
      if (e.button || k.finger !== null) return;
      Object.assign(k, { finger: e.pointerId, since: performance.now(), used: false, was: k.on });
      node.setPointerCapture(e.pointerId);
      set(name, true);
    });
    const over = (e) => {
      if (e.pointerId !== k.finger) return;
      const stays = e.type === 'pointerup' && staysOn({ was: k.was, used: k.used, ms: performance.now() - k.since });
      k.finger = null;
      set(name, stays);
    };
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) node.addEventListener(type, over);
    node.addEventListener('click', (e) => {
      if (!e.detail) set(name, !k.on);
    }); // from a screen reader or the keyboard: a finger's was heard already
    return node;
  }
  const head = iconButton('keyboard', 'Fold the keys', () => {}, { class: 'icon hold-head' });
  const root = el(
    'div',
    { class: 'hold-keys', role: 'group', 'aria-label': 'Keys to hold', hidden: true },
    head,
    key(
      'shiftKey',
      '⇧',
      'Shift',
      'Hold it, or tap to keep it on. Then tap title bars, or drag across cards, to choose several, or drag a corner to resize in proportion',
    ),
    key(
      'metaKey',
      apple ? '⌘' : '⌃',
      apple ? 'Command' : 'Ctrl',
      'Hold it, or tap to keep it on. Then tap title bars or boards to choose them one by one',
    ),
  );

  function set(name, on) {
    const k = keys.get(name);
    k.node.setAttribute('aria-pressed', String(on));
    k.node.classList.toggle('kept', on && k.finger === null);
    if (on === k.on) return;
    k.on = on;
    // The marks in the sockets show while Shift is down, and only a key itself says that.
    if (name === 'shiftKey')
      document.body.dispatchEvent(
        new KeyboardEvent(on ? 'keydown' : 'keyup', { key: 'Shift', shiftKey: on, bubbles: true }),
      );
  }
  function letGo() {
    for (const [name, k] of keys) {
      k.finger = null;
      set(name, false);
    }
  }

  // ---------- where it is ----------
  function put() {
    root.classList.toggle('right', right);
    root.classList.toggle('shut', shut);
    head.setAttribute('aria-expanded', String(!shut));
    head.title = shut ? 'Show the keys to hold. Drag to move them' : 'Fold the keys. Drag to move them';
    head.setAttribute('aria-label', shut ? 'Show the keys' : 'Fold the keys');
    const r = stage.getBoundingClientRect(),
      from = r.top + 64; // clear of the board's buttons above, and of the zoom and + below
    root.style.top = `${topFor(at, from, r.bottom - 64 - from - root.offsetHeight)}px`;
    dispatchEvent(new Event('hetu:moved')); // what floats there makes way (shared/floats.js)
  }
  function check() {
    const show = fingers && can();
    if (!show) letGo();
    if (root.hidden === show) {
      root.hidden = !show;
      if (show) put();
    }
  }
  let carried = null;
  head.addEventListener('pointerdown', (e) => {
    if (e.button || carried) return;
    const r = root.getBoundingClientRect();
    carried = { id: e.pointerId, x: e.clientX, y: e.clientY, left: r.left, top: r.top, far: false };
    head.setPointerCapture(e.pointerId);
  });
  head.addEventListener('pointermove', (e) => {
    if (e.pointerId !== carried?.id) return;
    const dx = e.clientX - carried.x,
      dy = e.clientY - carried.y;
    if (!carried.far && Math.hypot(dx, dy) < SLIP) return;
    carried.far = true;
    root.classList.add('carried');
    root.style.translate = `${dx}px ${dy}px`;
  });
  for (const type of ['pointerup', 'pointercancel'])
    head.addEventListener(type, (e) => {
      if (e.pointerId !== carried?.id) return;
      const c = carried;
      carried = null;
      root.classList.remove('carried');
      root.style.translate = '';
      if (type === 'pointercancel') return;
      if (c.far) {
        const r = stage.getBoundingClientRect(),
          from = r.top + 64,
          room = r.bottom - 64 - from - root.offsetHeight;
        right = c.left + e.clientX - c.x + root.offsetWidth / 2 > r.left + r.width / 2;
        at = room > 0 ? Math.min(1, Math.max(0, (c.top + e.clientY - c.y - from) / room)) : at;
      } else fold();
      put();
      save();
    });
  const fold = () => {
    shut = !shut;
    if (shut) letGo();
  };
  head.addEventListener('click', (e) => {
    if (!e.detail) {
      fold();
      put();
      save();
    }
  });
  // No callout, no magnifier and no zoom from a finger that rests on it. Pointers are still told.
  root.addEventListener(
    'touchstart',
    (e) => {
      if (e.cancelable) e.preventDefault();
    },
    { passive: false },
  );
  root.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    e.stopPropagation();
  });

  // ---------- what the rest of the desk hears ----------
  const ours = (e) => root.contains(e.target);
  for (const type of PRESSES)
    addEventListener(
      type,
      (e) => {
        if (type === 'pointerdown' && e.pointerType === 'touch' && !fingers && performance.now() - typed > QUIET) {
          fingers = true;
          check();
        }
        if (ours(e)) return;
        for (const [name, k] of keys)
          if (k.on) {
            if (type === 'pointerdown') k.used = true;
            if (!e[name]) Object.defineProperty(e, name, { value: true, configurable: true });
          }
      },
      true,
    );
  // A browser makes no click of a tap while another finger is down, so a button pressed beside a held key gets its click from here.
  const taps = new Map(); // a finger's touch: where and when it came down
  addEventListener(
    'touchstart',
    (e) => {
      for (const t of e.changedTouches)
        if (!root.contains(t.target)) taps.set(t.identifier, { x: t.clientX, y: t.clientY, at: performance.now() });
    },
    { capture: true, passive: true },
  );
  addEventListener(
    'touchcancel',
    (e) => {
      for (const t of e.changedTouches) taps.delete(t.identifier);
    },
    { capture: true, passive: true },
  );
  addEventListener(
    'touchend',
    (e) => {
      for (const t of e.changedTouches) {
        const from = taps.get(t.identifier);
        taps.delete(t.identifier);
        const b = t.target.closest?.('button, a, summary, [role="button"]');
        if (
          !from ||
          !b ||
          ![...keys.values()].some((k) => k.finger !== null) ||
          performance.now() - from.at > REST ||
          Math.hypot(t.clientX - from.x, t.clientY - from.y) > SLIP
        )
          continue;
        if (e.cancelable) e.preventDefault(); // never two
        // Only if it's still what they see there: not one that went away, or that a window opened over meanwhile.
        const { clientX, clientY } = t;
        setTimeout(() => {
          if (!b.disabled && b.contains(document.elementFromPoint(clientX, clientY)))
            b.dispatchEvent(
              new MouseEvent('click', {
                bubbles: true,
                cancelable: true,
                composed: true,
                detail: 1,
                clientX,
                clientY,
                shiftKey: keys.get('shiftKey').on,
                metaKey: keys.get('metaKey').on,
              }),
            );
        });
      }
    },
    { capture: true, passive: false },
  );

  // Let go where a finger's end can't be heard. A card's own page may have the keys meanwhile: the desk is still in front then.
  addEventListener('blur', () => {
    if (!document.hasFocus()) letGo();
  });
  addEventListener('pagehide', letGo);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) letGo();
  });
  // A real key: there's a keyboard, which has these. The one on the screen types only in fields.
  addEventListener(
    'keydown',
    (e) => {
      if (e.isTrusted && !typing(e.target)) {
        typed = performance.now();
        if (fingers) {
          fingers = false;
          check();
        }
      }
    },
    true,
  );
  addEventListener('resize', () => {
    if (!root.hidden) put();
  });
  new MutationObserver(check).observe(stage, { attributes: true, attributeFilter: ['class', 'hidden'] });
  return { root, check, letGo };
}
