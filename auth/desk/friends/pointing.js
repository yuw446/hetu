// Pointers while this page is the one friends see: where theirs is, for them (leading.js sends it), and where each friend's is, on the board here.
import { makeCarets } from './carets.js';
import { makeHolds } from './holds.js';
import { makePointers, placeAmong } from './pointers.js';

const LIFTED = 1000; // ms a place stays after a finger left it
const TYPES = ['pointermove', 'pointerdown', 'pointerup', 'pointercancel', 'pointerover'];

export function makePointing(h, { now }) {
  // ---------- theirs ----------
  let last = null, // { x, y, on: what it's over, down, touch, lifted }
    inside = null; // in a custom card, whose page alone sees it: { id, x, y, down, touch, lifted }
  function saw(e) {
    if (e.type === 'pointerup' && e.pointerType === 'touch' && last) return void (last.lifted = performance.now());
    last = { x: e.clientX, y: e.clientY, on: e.target, down: e.buttons > 0, touch: e.pointerType === 'touch' };
    inside = null;
  }
  function left() {
    if (last?.on?.tagName !== 'IFRAME') last = null; // the window, and not into a card
  }
  for (const t of TYPES) addEventListener(t, saw, { capture: true, passive: true });
  document.documentElement.addEventListener('pointerleave', left);
  /** What a custom card's page says of the pointer in it: [x, y, down, touch, lifted], x and y as parts of that page. It counts only while the pointer is over that card. */
  function from(id, m) {
    if (!Array.isArray(m) || ![m[0], m[1]].every(Number.isFinite) || !last) return;
    if (last.on?.tagName !== 'IFRAME' || last.on.closest('.pane')?.dataset.id !== id) return;
    const part = (n) => Math.max(0, Math.min(1, n));
    inside = {
      id,
      x: part(m[0]),
      y: part(m[1]),
      down: m[2] === true,
      touch: m[3] === true,
      lifted: m[4] === true ? performance.now() : 0,
    };
  }
  const boxOf = (id) => {
    const r = h.paneEls.get(id)?.getBoundingClientRect();
    return r?.width ? { id, x: r.left, y: r.top, w: r.width, h: r.height } : null;
  };
  /** Where they point now: { card, x, y, down, touch }, only the card when that's all there is to know, or null. Over a card that isn't shown, or a window, it's nowhere. */
  function hand() {
    if (!last?.on?.isConnected) return null;
    const pane = last.on.closest?.('.pane'),
      card = pane?.dataset.id ?? '',
      it = inside || last;
    if (pane ? !now.cards.includes(card) : !last.on.closest?.('.stage')) return null;
    if (it.lifted && performance.now() - it.lifted > LIFTED) return pane ? { card } : null;
    let { x, y } = last;
    if (last.on.tagName === 'IFRAME') {
      if (inside?.id !== card) return { card };
      const r = last.on.getBoundingClientRect();
      [x, y] = [r.left + inside.x * r.width, r.top + inside.y * r.height];
    }
    const at = placeAmong(pane ? [boxOf(card)].filter(Boolean) : now.cards.map(boxOf).filter(Boolean), x, y);
    return at && { ...at, down: it.down && !it.lifted, touch: it.touch };
  }

  // ---------- friends' ----------
  const layer = h.el('div', { class: 'pointers', 'aria-hidden': 'true' }),
    others = makePointers({
      layer,
      boxOf(id) {
        const r = h.board()?.id === now.board && boxOf(id);
        if (!r) return null;
        const w = h.ui.world.getBoundingClientRect(),
          k = zoom();
        return { x: (r.x - w.left) / k, y: (r.y - w.top) / k, w: r.w / k, h: r.h / k };
      },
    });
  const paneOf = (id) => (h.board()?.id === now.board && h.paneEls.get(id)) || null,
    holds = makeHolds({ paneOf }),
    carets = makeCarets({ paneOf });
  const zoom = () => new DOMMatrixReadOnly(h.ui.world.style.transform).a || 1;
  // They stay as large when the board is zoomed. The variable is on their own layer: on the board, every card would be looked at again.
  const sized = new MutationObserver(size);
  let was = 0,
    line = null,
    again = 0;
  function size() {
    if (!others.size || was === zoom()) return;
    was = zoom();
    layer.style.setProperty('--back', String(1 / was));
  }
  sized.observe(h.ui.world, { attributes: true, attributeFilter: ['style'] });
  /** A card was let go, or the board is another one: they stand where their cards are. */
  const settle = () => {
    if (!others.size) return;
    clearTimeout(again);
    again = setTimeout(others.again, 300);
  };
  addEventListener('pointerup', settle, true);
  function hear({ data }) {
    if (!layer.isConnected) h.ui.world.append(layer);
    const m = JSON.parse(data);
    for (const [n, at] of Object.entries(m.hands || {})) others.show(n, at);
    if (m.holds) {
      holds.show(m.holds);
      others.hold(m.holds);
    }
    if (m.carets) carets.show(m.carets);
    else if (m.holds) carets.again();
    size();
  }
  /** Hears of them only while somebody is there. */
  function listen() {
    const wanted = now.watching > 0 || now.preview;
    if (wanted === !!line) return;
    if (wanted) {
      line = new EventSource('/desk/api/friends/hands');
      line.onmessage = hear;
      line.onerror = () => {
        if (line?.readyState !== EventSource.CLOSED) return;
        line = null;
        others.clear();
        holds.clear();
        carets.clear();
      };
      return;
    }
    line.close();
    line = null;
    others.clear();
    holds.clear();
    carets.clear();
  }
  listen();
  return {
    hand,
    from,
    /** Now and then: a line that was refused is asked for again, and they go along with a change of board. */
    beat() {
      listen();
      others.again();
      holds.again();
      carets.again();
    },
    about(x) {
      now = x;
      listen();
    },
    end() {
      for (const t of TYPES) removeEventListener(t, saw, true);
      document.documentElement.removeEventListener('pointerleave', left);
      removeEventListener('pointerup', settle, true);
      clearTimeout(again);
      sized.disconnect();
      line?.close();
      line = null;
      others.clear();
      holds.clear();
      carets.clear();
      layer.remove();
    },
  };
}
