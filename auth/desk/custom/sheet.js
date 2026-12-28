// A card as a see-through sheet over another one on a stack's front, for the page of every custom card (made-frame.js), so nothing here needs another
// file: hetu.sheet and hetu.spots, and what the card under a sheet does for it. The desk's side is boards/sheets.js.
//
// Presses reach the card below by themselves, since the desk lets the sheet's frame feel none. What lands on a spot of the sheet the desk hands on to
// here, and a press here is made of it. The browser doesn't trust such a press, so it opens nothing that needs a real one.

const MOST = 24; // spots a sheet can have
const SHOWN = '.card-bar button:not([hidden], :disabled)'; // these stay on a sheet, and are spots by themselves
const num = (n) => Math.round(Number(n) * 10) / 10;

/** post(m): to the desk. say(error): a mistake in the card's code. frame: the browser's own requestAnimationFrame. can: whether this page can be a sheet. */
export function makeSheet({ post, say, frame, can }) {
  const fns = [],
    held = new Map(); // a pointer the desk hands on → { on: what it went down on, x, y, still }
  let on = false,
    under = false,
    able = false,
    places = [],
    told = '',
    asked = false;

  // ---------- what the desk hears ----------
  const boxOf = (e) => {
    const r = e.getBoundingClientRect();
    return [r.left, r.top, r.width, r.height].map(num);
  };
  function tell() {
    asked = false;
    const m = {};
    if (on)
      m.spots = [
        ...[...document.querySelectorAll(SHOWN)].filter((e) => e.offsetWidth).map((e) => [...boxOf(e), 'pointer']),
        ...places,
      ].slice(0, MOST);
    if (under) {
      const look = [...document.querySelectorAll('.card-look')].find((e) => e.offsetWidth && e.offsetHeight);
      m.look = look ? boxOf(look) : null;
    }
    const now = JSON.stringify(m);
    if (now === told) return;
    told = now;
    post({ sheet: m });
  }
  const soon = () => {
    if (asked || !(on || under)) return;
    asked = true;
    frame(tell);
  };
  const sizes = new ResizeObserver(soon),
    changes = new MutationObserver(soon);
  function watch() {
    sizes.disconnect();
    changes.disconnect();
    if (!(on || under)) return;
    sizes.observe(document.documentElement);
    for (const e of document.querySelectorAll('.card-look, .card-bar')) sizes.observe(e);
    changes.observe(document.documentElement, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ['hidden', 'disabled', 'class'],
    });
  }

  // ---------- fingers on the card below, so that a second one on a spot goes to it as well ----------
  const fingers = new Set();
  for (const type of ['pointerdown', 'pointerup', 'pointercancel'])
    addEventListener(
      type,
      (e) => {
        if (!under || !e.isTrusted || e.pointerType !== 'touch') return;
        const was = fingers.size;
        if (type === 'pointerdown') fingers.add(e.pointerId);
        else fingers.delete(e.pointerId);
        if (fingers.size !== was) post({ sheet: { fingers: fingers.size } });
      },
      true,
    );

  // ---------- presses the desk hands on ----------
  // The browser doesn't know these pointers, and would refuse to let anything hold on to one.
  const own = Element.prototype,
    { setPointerCapture, releasePointerCapture, hasPointerCapture } = own;
  own.setPointerCapture = function (id) {
    if (!held.has(id)) return setPointerCapture.call(this, id);
    held.get(id).on = this;
  };
  own.releasePointerCapture = function (id) {
    if (!held.has(id)) return releasePointerCapture.call(this, id);
  };
  own.hasPointerCapture = function (id) {
    return held.has(id) ? held.get(id).on === this : hasPointerCapture.call(this, id);
  };
  function press(m) {
    const { type, id, x, y, kind, buttons } = m,
      was = held.get(id),
      there = document.elementFromPoint(x, y) || document.body,
      target = was?.on?.isConnected ? was.on : there,
      how = { bubbles: true, cancelable: true, composed: true, view: window, clientX: x, clientY: y };
    for (const k of ['ctrlKey', 'metaKey', 'shiftKey', 'altKey']) how[k] = !!m[k];
    if (type === 'wheel')
      return there.dispatchEvent(
        new WheelEvent('wheel', { ...how, deltaMode: m.deltaMode, deltaX: m.deltaX, deltaY: m.deltaY }),
      );
    if (type === 'pointerdown') held.set(id, { on: there, x, y, still: true });
    else if (was && Math.hypot(x - was.x, y - was.y) > (kind === 'mouse' ? 3 : 10)) was.still = false;
    target.dispatchEvent(
      new PointerEvent(type, {
        ...how,
        pointerId: id,
        pointerType: kind,
        isPrimary: m.first !== false,
        button: type === 'pointermove' ? -1 : 0,
        buttons,
        pressure: buttons ? 0.5 : 0,
      }),
    );
    if (type !== 'pointerup' && type !== 'pointercancel') return;
    held.delete(id);
    if (type === 'pointerup' && was?.still && there.isConnected) there.dispatchEvent(new MouseEvent('click', how));
  }

  return {
    /** The desk says something about it: { on }, { under } or { press }. */
    heard(m) {
      if (m.press) return void press(m.press);
      const was = on;
      if ('on' in m) on = !!m.on && able;
      if ('under' in m) under = !!m.under;
      if (!under) fingers.clear();
      told = '';
      document.documentElement.classList.toggle('sheet', on);
      watch();
      soon();
      if (on !== was)
        for (const fn of fns) {
          try {
            fn(on);
          } catch (e) {
            say(e);
          }
        }
    },
    /** What it adds to window.hetu: hetu.sheet(fn) and hetu.spots(list). */
    api: {
      sheet(fn) {
        if (fn !== undefined && typeof fn !== 'function') return say(new Error('hetu.sheet takes a function.'));
        if (fn) fns.push(fn);
        if (!can || able) return;
        able = true;
        post({ sheet: { able } });
      },
      spots(list) {
        places = (Array.isArray(list) ? list : [])
          .map((s) => [...[s?.x, s?.y, s?.w, s?.h].map(num), s?.cursor === 'grab' ? 'grab' : 'pointer'])
          .filter((s) => s.slice(0, 4).every(Number.isFinite));
        soon();
      },
    },
  };
}
