// Sheets: a custom card that lies see-through over another one on a stack's front (front-rules.js: sheet). The card's page draws no ground then, and says
// which spots of it take a press (custom/sheet.js). Only on those does the desk lay something that feels a hand, and hands it on; all else is the card's below.
//
// A sheet covers what the card below draws (its .card-look) and nothing else: not that card's buttons, nor the rows that Hetu writes under a card. While Hetu
// has something to ask on either card, or one of them doesn't run, there is no sheet: the card on top is out of sight, or lies there as an ordinary card.
import { MOST_SPOTS } from './front-rules.js';

const LOOK_AGAIN = 400, // ms: a card can start, stop or be asked something at any time
  AWAY = 1000; // added to a pointer's number for the card below, which knows real ones as well

/** Something Hetu says, asks or offers on a card: its rows under the frame. A sheet has no place for them, so a card with one isn't a sheet. */
const asks = (v) =>
  [...v.root.children].some(
    (e) => e.matches('[data-asks], .made-said') && !e.hidden && (e.textContent.trim() || e.querySelector('button')),
  );
const runs = (v) => !!(v?.frame && v.port && !v.trial && !v.silent && !v.late && v.frame.isConnected);

/**
 * How two cards lie: 'on' (a sheet), 'card' (the upper one lies there as an ordinary card, since it can't be a sheet or Hetu asks something on it) or
 * 'off' (it's out of sight: the lower one needs them, or the upper one is still starting). A card that's Locked, Private or Live is no sheet and has none over it: what's
 * drawn there mustn't mislead about a press that switches something real. top, low: { runs, asks, able, waits, trouble, marked }.
 */
export function wayOf(top, low) {
  if (!low.runs || low.trouble) return 'off';
  if (top.runs && top.able && !top.asks && !top.trouble && !top.marked && !low.marked) return 'on';
  if (low.asks) return 'off';
  return top.asks || top.trouble || top.runs || !top.waits ? 'card' : 'off';
}
/** A box that a card said, kept inside one of w by h, or null. */
export function within(box, w, h) {
  if (!Array.isArray(box) || box.length < 4 || !box.slice(0, 4).every(Number.isFinite)) return null;
  const [x, y, bw, bh] = box,
    left = Math.max(0, Math.min(w, x)),
    top = Math.max(0, Math.min(h, y)),
    right = Math.max(left, Math.min(w, x + bw)),
    bottom = Math.max(top, Math.min(h, y + bh));
  return right - left < 1 || bottom - top < 1 ? null : { x: left, y: top, w: right - left, h: bottom - top };
}

/** node(id): a card's element. view(id): a custom card as made.js has it, or null. press(id): they pressed that card. marked(id): whether it's Locked, Private or Live. calm(): whether cards lie apart now, as on the phone. */
export function makeSheets({ el, node, view, press, marked, calm }) {
  const pairs = new Map(); // the upper card → { low, stack, way, spots, layer, holds }
  let timer = 0;
  // A question comes up on a card at once, so a sheet goes at once too: rows sees it before the page is drawn. A new size waits for the next
  // frame, or the card's own page would be sized again while the browser tells it of the last size, which it calls an error.
  const rows = new MutationObserver(() => all()),
    sizes = new ResizeObserver(() => requestAnimationFrame(all));
  function watch() {
    rows.disconnect();
    sizes.disconnect();
    for (const id of new Set([...pairs].flatMap(([top, x]) => [top, x.low]))) {
      const v = view(id);
      if (!v) continue;
      rows.observe(node(id), { attributes: true, attributeFilter: ['class'] }); // a mark is one
      rows.observe(v.root, { childList: true, subtree: true, attributes: true, attributeFilter: ['hidden'] });
      sizes.observe(v.root.querySelector('.made-frame'));
    }
  }

  const post = (id, m) => view(id)?.port?.postMessage({ sheet: m });
  const stateOf = (id) => {
    const v = view(id),
      n = node(id);
    return {
      runs: runs(v),
      able: !!v?.sheet?.able,
      asks: !!v && asks(v),
      waits: !v || !!v.root.querySelector('.pane-wait') || (!!v.frame && !v.port && !v.late),
      trouble: !!n?.querySelector('.trouble'),
      marked: marked(id),
    };
  };
  /** Tell a card's page how it lies, once, and again when it's a new page. */
  function told(id, k, on) {
    const v = view(id);
    if (!v?.port) return;
    const was = v.sheeted;
    if (was?.port === v.port && !!was[k] === on) return;
    v.sheeted = { ...(was?.port === v.port ? was : {}), port: v.port, [k]: on };
    if (on || was?.port === v.port) post(id, { [k]: on });
  }

  // ---------- a hand on a spot ----------
  /** They pressed the card there: it comes to the top, and what it saves in the next moment is theirs (made-hearing.js). */
  function hand(id) {
    press(id);
    const v = view(id);
    if (v) v.byHand = performance.now();
  }
  function handOn(top, x, to, e, id, type = e.type, more = {}) {
    const frame = view(to)?.frame;
    if (!frame) return;
    const r = frame.getBoundingClientRect(),
      k = r.width / frame.offsetWidth || 1,
      at = { x: (e.clientX - r.left) / k, y: (e.clientY - r.top) / k };
    const keys = Object.fromEntries(['ctrlKey', 'metaKey', 'shiftKey', 'altKey'].map((n) => [n, !!e[n]]));
    post(to, {
      press: { type, id, ...at, kind: e.pointerType, buttons: e.buttons, first: e.isPrimary, ...keys, ...more },
    });
  }
  /** Two fingers are for the card below, wherever they came down: what the sheet had begun with one ends. */
  function below(top, x) {
    for (const [id, h] of x.holds) {
      if (h.low || h.last.pointerType !== 'touch') continue;
      handOn(top, x, top, h.last, id, 'pointercancel', { buttons: 0 });
      h.low = true;
      handOn(top, x, x.low, h.last, id + AWAY, 'pointerdown', { buttons: 1 });
    }
  }
  function feel(top, x) {
    const layer = el('div', { class: 'sheet-spots', 'aria-hidden': 'true' }),
      on = (type, fn) => layer.addEventListener(type, fn, { passive: false });
    const send = (e, h) => handOn(top, x, h.low ? x.low : top, e, e.pointerId + (h.low ? AWAY : 0));
    on('pointerdown', (e) => {
      if (!e.isTrusted || e.button !== 0) return;
      e.stopPropagation();
      e.preventDefault();
      const h = { last: e, low: false };
      x.holds.set(e.pointerId, h);
      e.target.setPointerCapture(e.pointerId);
      hand(top);
      const touches = [...x.holds.values()].filter((o) => o.last.pointerType === 'touch').length;
      if (e.pointerType === 'touch' && (touches > 1 || view(x.low)?.sheet?.fingers > 0)) {
        h.low = true;
        below(top, x);
      }
      send(e, h);
    });
    on('pointermove', (e) => {
      const h = x.holds.get(e.pointerId);
      if (!e.isTrusted) return;
      if (h) h.last = e;
      send(e, h || { low: false });
    });
    for (const type of ['pointerup', 'pointercancel'])
      on(type, (e) => {
        const h = x.holds.get(e.pointerId);
        if (!h || !e.isTrusted) return;
        x.holds.delete(e.pointerId);
        hand(top);
        send(e, h);
        spots(top, x);
      });
    // The wheel and a pinch are never for a sheet.
    const wheel = (e, more) => {
      e.stopPropagation();
      e.preventDefault();
      if (e.isTrusted) handOn(top, x, x.low, e, 0, 'wheel', { deltaMode: 0, deltaX: 0, ...more });
    };
    on('wheel', (e) => wheel(e, { deltaMode: e.deltaMode, deltaX: e.deltaX, deltaY: e.deltaY }));
    let spread = 0;
    on('gesturestart', (e) => {
      e.stopPropagation();
      e.preventDefault();
      spread = x.holds.size ? 0 : 1;
    });
    on('gesturechange', (e) => {
      const by = spread && e.scale > 0 ? e.scale / spread : 0;
      if (by) spread = e.scale;
      if (by) wheel(e, { deltaY: -100 * Math.log(by), ctrlKey: true });
      else e.stopPropagation();
    });
    return layer;
  }
  /** Lay out the spots. While one is held they stay as they are, or the hand would lose it. */
  function spots(top, x) {
    if (x.holds.size) return;
    const { offsetWidth: w, offsetHeight: h } = x.layer,
      list = (view(top)?.sheet?.spots || [])
        .slice(0, MOST_SPOTS)
        .map((s) => [within(s, w, h), s?.[4]])
        .filter(([b]) => b);
    while (x.layer.children.length > list.length) x.layer.lastChild.remove();
    list.forEach(([b, cursor], i) => {
      const e = x.layer.children[i] || x.layer.appendChild(el('i'));
      Object.assign(e.style, { left: `${b.x}px`, top: `${b.y}px`, width: `${b.w}px`, height: `${b.h}px` });
      e.style.cursor = cursor === 'grab' ? 'grab' : 'pointer';
    });
  }

  // ---------- how they lie ----------
  function end(top, x) {
    for (const [id, h] of x.holds)
      handOn(top, x, h.low ? x.low : top, h.last, id + (h.low ? AWAY : 0), 'pointercancel', { buttons: 0 });
    x.holds.clear();
    x.layer.remove();
    told(top, 'on', false);
    if (![...pairs].some(([id, y]) => id !== top && y.low === x.low && y.way === 'on')) told(x.low, 'under', false);
  }
  function show(top, x) {
    // A card's page can come, or come anew, after its place.
    const roots = [view(top)?.root, view(x.low)?.root];
    if (roots.some((r, i) => r !== x.roots?.[i])) {
      x.roots = roots;
      watch();
    }
    const n = node(top),
      way = calm() || !n?.classList.contains('part') || !node(x.low) ? '' : wayOf(stateOf(top), stateOf(x.low));
    if (way !== x.way) {
      if (x.way === 'on') end(top, x);
      x.way = way;
    }
    for (const k of ['on', 'off']) n?.classList.toggle(`sheet-${k}`, way === k);
    if (n) n.inert = way === 'off'; // out of sight, so the keyboard doesn't reach it either
    if (way !== 'on') return;
    told(top, 'on', true);
    told(x.low, 'under', true);
    const v = view(top),
      low = view(x.low),
      { offsetLeft: left, offsetTop: over, offsetWidth: w, offsetHeight: h } = low.frame.parentNode,
      b = within(low.sheet?.look, w, h) || { x: 0, y: 0, w, h };
    for (const [k, to] of Object.entries({ x: left + b.x, y: over + b.y, w: b.w, h: b.h }))
      if (n.style.getPropertyValue(`--sheet-${k}`) !== `${to}px`) n.style.setProperty(`--sheet-${k}`, `${to}px`);
    if (x.layer.parentNode !== v.root) v.root.append(x.layer);
    spots(top, x);
  }
  function all() {
    for (const [top, x] of pairs) show(top, x);
  }

  return {
    /** A stack was put in place: boxes are what it shows (frontOf), none while it's open or only its bar. */
    settle(stack, boxes) {
      const now = new Map(boxes.filter((b) => b.over).map((b) => [b.card, b.over]));
      for (const [top, x] of pairs)
        if (x.stack === stack && now.get(top) !== x.low) {
          pairs.delete(top);
          if (x.way === 'on') end(top, x);
          const n = node(top);
          n?.classList.remove('sheet-on', 'sheet-off');
          if (n) n.inert = false;
        }
      for (const [top, low] of now) {
        if (!pairs.has(top)) {
          const x = { low, stack, way: '', holds: new Map() };
          x.layer = feel(top, x);
          pairs.set(top, x);
        }
        show(top, pairs.get(top));
      }
      if (!pairs.size) watch();
      clearInterval(timer);
      timer = pairs.size ? setInterval(all, LOOK_AGAIN) : 0;
    },
    /** What a card's page says of itself as a sheet, or as the one below, is another (tellSheet). */
    changed(id) {
      for (const [top, x] of pairs) {
        if (top !== id && x.low !== id) continue;
        if (x.low === id && view(id)?.sheet?.fingers > 0) below(top, x);
        show(top, x);
      }
    },
  };
}
