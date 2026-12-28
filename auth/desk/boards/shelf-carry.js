// The pinned boards put in another order: with a mouse, with a finger that holds first, or with Alt and the arrows, like the tabs below them (carry.js).
// They're few and all in one list, so the row itself goes along the list and the others make way.
const HOLD = 320,
  NEAR = 4,
  SHAKES = 8;
const LAND = { duration: 180, easing: 'cubic-bezier(.2, 0, 0, 1)' };

/** Which place it's at. spans: [{ from, to }] of the rows in order; i: the one in hand; by: how far it went. */
export function placeOf(spans, i, by) {
  const from = spans[i].from + by,
    to = spans[i].to + by;
  let at = i;
  while (at < spans.length - 1 && to > (spans[at + 1].from + spans[at + 1].to) / 2) at++;
  while (at > 0 && from < (spans[at - 1].from + spans[at - 1].to) / 2) at--;
  return at;
}

/** nav: where the tabs are. ids(): the pinned boards. can(): whether they may be moved. move(id, before): put it there, and draw. menu(node, x, y): what a finger's hold opens when it didn't move. */
export function makeShelfCarry({ nav, across, ids, can, move, menu, still, draw }) {
  let c = null; // what's in hand, or may be soon
  const rowsNow = () => [...nav.querySelectorAll('.shelf-pins .shelf-row')],
    find = (id) => rowsNow().find((x) => x.dataset.top === id);
  const slide = (x, by) => (x.style.transform = by ? (c.across ? `translateX(${by}px)` : `translateY(${by}px)`) : '');
  nav.addEventListener('pointerdown', (e) => {
    if (c) return void (e.isPrimary || back());
    const row = e.target.closest('.shelf-pins .shelf-row');
    if (!row || e.button || !e.isPrimary || e.shiftKey || e.metaKey || e.ctrlKey || !can()) return;
    c = {
      row,
      id: row.dataset.top,
      pointer: e.pointerId,
      x: e.clientX,
      y: e.clientY,
      finger: e.pointerType !== 'mouse',
    };
    if (!c.finger) return;
    c.timer = setTimeout(lift, HOLD);
    // Once it's in hand, the touch that ends isn't a tap, and the row it began on may be drawn anew by then.
    const mine = c;
    row.addEventListener('touchend', (t) => mine.on && t.cancelable && t.preventDefault(), {
      passive: false,
      once: true,
    });
  });
  function lift() {
    if (!c.row.isConnected) return void (c = null);
    c.across = across();
    c.rows = rowsNow();
    c.i = c.at = c.rows.indexOf(c.row);
    c.spans = c.rows.map((x) => {
      const r = x.getBoundingClientRect();
      return c.across ? { from: r.left, to: r.right } : { from: r.top, to: r.bottom };
    });
    c.on = true;
    c.by = 0;
    nav.classList.add('shelf-dragging');
    c.row.classList.add('held');
    try {
      nav.setPointerCapture(c.pointer);
    } catch {}
    if (c.finger) navigator.vibrate?.(10);
  }
  addEventListener('pointermove', (e) => {
    if (!c || e.pointerId !== c.pointer) return;
    const dx = e.clientX - c.x,
      dy = e.clientY - c.y,
      far = Math.hypot(dx, dy);
    if (!c.on) {
      if (c.finger) {
        if (far > SHAKES) {
          clearTimeout(c.timer);
          c = null; // it scrolls
        }
        return;
      }
      if (far < NEAR) return;
      lift();
      if (!c) return;
    }
    if (c.finger && !c.moved && far < SHAKES) return;
    c.moved = true;
    const { spans, i } = c;
    c.by = Math.max(spans[0].from - spans[i].from, Math.min(spans.at(-1).to - spans[i].to, c.across ? dx : dy));
    c.at = placeOf(spans, i, c.by);
    const room = (spans[1] ? spans[1].from - spans[0].to : 0) + spans[i].to - spans[i].from;
    c.rows.forEach((x, n) => slide(x, n === i ? c.by : n > i && n <= c.at ? -room : n < i && n >= c.at ? room : 0));
  });
  function done() {
    const was = c;
    c = null;
    clearTimeout(was.timer);
    nav.classList.remove('shelf-dragging');
    return was;
  }
  /** Drawn anew, it goes on from where it was let go. */
  function land(was, does) {
    const from = was.row.getBoundingClientRect();
    does();
    const x = find(was.id);
    if (!x || still()) return;
    const to = x.getBoundingClientRect();
    x.animate(
      [{ transform: `translate(${from.left - to.left}px, ${from.top - to.top}px)` }, { transform: 'none' }],
      LAND,
    );
  }
  function back() {
    if (!c) return;
    const was = done();
    if (was.on) land(was, draw);
  }
  addEventListener('pointerup', (e) => {
    if (!c || e.pointerId !== c.pointer) return;
    const was = done();
    if (!was.on) return;
    const stop = (x) => {
      x.stopPropagation();
      x.preventDefault();
    };
    addEventListener('click', stop, { capture: true, once: true });
    setTimeout(() => removeEventListener('click', stop, true)); // letting go isn't a press
    if (!was.moved) {
      draw();
      const x = find(was.id);
      if (x) menu(x.querySelector('.tab'), was.x, was.y);
      return;
    }
    const others = was.rows.filter((x) => x !== was.row);
    land(was, () => (was.at === was.i ? draw() : move(was.id, others[was.at]?.dataset.top ?? null)));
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
      if (!c?.on || e.key !== 'Escape') return;
      e.stopPropagation();
      e.preventDefault();
      back();
    },
    true,
  );
  nav.addEventListener('touchmove', (e) => c?.on && e.cancelable && e.preventDefault(), { passive: false });
  nav.addEventListener(
    'contextmenu',
    (e) => {
      if (!c?.on && !c?.finger) return;
      e.stopPropagation();
      e.preventDefault();
    },
    true,
  );
  nav.addEventListener('keydown', (e) => {
    const [less, more] = across() ? ['ArrowLeft', 'ArrowRight'] : ['ArrowUp', 'ArrowDown'],
      row = e.target.closest('.shelf-pins .shelf-row');
    if (!row || !e.altKey || e.metaKey || e.ctrlKey || (e.key !== less && e.key !== more) || !can()) return;
    e.preventDefault();
    e.stopPropagation();
    const id = row.dataset.top,
      all = ids(),
      to = all.indexOf(id) + (e.key === more ? 1 : -1);
    if (to < 0 || to >= all.length) return;
    move(id, all.filter((x) => x !== id)[to] ?? null);
    find(id)?.querySelector('.tab').focus();
  });
  return { on: () => !!c?.on };
}
