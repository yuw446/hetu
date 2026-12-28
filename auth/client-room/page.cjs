// In the hidden page, before Hetu's own scripts: hold the board still at full size, tell where its cards are, and keep presses off a question until it was shown.
const { contextBridge, ipcRenderer } = require('electron');

// ---------- what asks something ----------
// A question may be under a press before the person has seen it in the room. So what's meant for one is stopped here, before any script of the page
// hears it, until the room has shown it whole and it has rested there (app.js). The desk marks what asks: `data-asks`, a card that's `asking`, a dialog.
const ASKS = '[data-asks], .pane.asking, dialog, [role="dialog"], [role="alertdialog"]',
  PRESSABLE = 'button, a, input, select, textarea, label, summary, [role="button"]',
  FRONT = '?front';
const cleared = new WeakMap(),
  told = new Map(),
  ever = new WeakSet();
let count = 0; // cleared: a question → how it looked when it was shown. told: where it is → { n, sign, asks }
const at = (n) => {
    const r = n.getBoundingClientRect();
    return { x: r.x, y: r.y, w: r.width, h: r.height };
  },
  holds = (a, b) => b.x >= a.x - 1 && b.y >= a.y - 1 && b.x + b.w <= a.x + a.w + 1 && b.y + b.h <= a.y + a.h + 1;
const paneOf = (n) => {
  const p = n.closest('.pane[data-id]');
  return p && (n === p || holds(at(p), at(n)) || clipped(n, p)) ? p : null;
}; // one that reaches outside its card is shown by itself
const cuts = (n) => {
  const s = getComputedStyle(n);
  return s.overflowX !== 'visible' || s.overflowY !== 'visible';
};
function clipped(n, p) {
  for (let q = n.parentElement; q; q = q.parentElement) {
    if (cuts(q) && !holds(at(q), at(n))) return true;
    if (q === p) return false;
  }
  return false;
}
/** How a question looks: what it says, and its buttons and where they are. What only counts along (role=status, a clock) is left out, or it could never be pressed. So what is being agreed to must never stand in such a place. */
function signOf(n, from) {
  const o = at(from),
    b = [...n.querySelectorAll(PRESSABLE)]
      .filter((x) => x.checkVisibility())
      .map((x) => {
        const r = at(x);
        return [
          x.textContent,
          x.getAttribute('aria-label'),
          x.disabled,
          ...[r.x - o.x, r.y - o.y, r.w, r.h].map(Math.round),
        ].join('|');
      });
  let says = '';
  if (!n.matches('.pane')) {
    const walk = (x) => {
      for (const k of x.childNodes) {
        if (k.nodeType === 3) says += k.data;
        else if (
          k.nodeType === 1 &&
          !(
            k.matches('[role="status"], [role="timer"], [aria-live], output, time, progress, meter') && !k.matches(ASKS)
          )
        )
          walk(k);
      }
    };
    walk(n);
  }
  const r = at(n);
  return JSON.stringify([says, b, ...[r.x - o.x, r.y - o.y, r.w, r.h].map(Math.round)]);
}
const seen = (n) =>
  n.checkVisibility({ visibilityProperty: true, opacityProperty: true }) &&
  n.getBoundingClientRect().width > 1 &&
  n.getBoundingClientRect().height > 1;
function look() {
  const cards = new Map(),
    fronts = [];
  for (const n of document.querySelectorAll(ASKS)) {
    if (!seen(n)) continue;
    const p = paneOf(n);
    if (p) {
      if (!cards.has(p)) cards.set(p, []);
      cards.get(p).push(n);
    } else if (!fronts.some((f) => f.contains(n))) fronts.push(n);
  }
  const now = new Set(),
    numbered = (key, from, asks) => {
      now.add(key);
      const signs = asks.map((n) => signOf(n, from)),
        sign = JSON.stringify(signs),
        t = told.get(key);
      if (t && t.sign === sign && t.asks.every((n, i) => n === asks[i])) return t;
      const x = { n: ++count, sign, signs, asks, whole: asks.map(() => true) };
      told.set(key, x);
      return x;
    };
  for (const n of fronts) if (!born.has(n)) born.set(n, performance.now());
  const out = { front: null, cards: {} },
    modal = fronts.filter((n) => n.matches('dialog:modal')).at(-1),
    it = modal || fronts.sort((a, b) => born.get(a) - born.get(b)).at(-1);
  if (it) {
    const r = at(it),
      x = numbered(FRONT, document.documentElement, [it]);
    x.whole = [holds({ x: 0, y: 0, w: innerWidth, h: innerHeight }, r)];
    out.front = { n: x.n, ...r, modal: !!modal, fits: x.whole[0] };
  }
  for (const [p, asks] of cards) {
    const x = numbered(p.dataset.id, p, asks),
      o = at(p);
    x.whole = asks.map((n) => n === p || !clipped(n, p));
    out.cards[p.dataset.id] = {
      n: x.n,
      asks: asks.map((n, i) => {
        const r = at(n);
        return { x: r.x - o.x, y: r.y - o.y, w: r.w, h: r.h, whole: x.whole[i] };
      }),
    };
  }
  for (const k of told.keys()) if (!now.has(k)) told.delete(k);
  return out;
}
const born = new WeakMap();
let was = '';
ipcRenderer.on('cleared', (_, key, n) => {
  const t = told.get(key);
  if (!t) return;
  t.asks.forEach((q, i) => {
    if (n && t.n === n && t.whole[i]) {
      cleared.set(q, t.signs[i]);
      ever.add(q);
    } else cleared.delete(q);
  });
});
ipcRenderer.on('bring', (_, id) => {
  const t = told.get(id);
  const n = t?.asks.find((q, i) => !t.whole[i]);
  n?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
});
const TYPES = (n) =>
  n.matches?.(
    'textarea, input:not([type]), input:is([type=text], [type=search], [type=email], [type=url], [type=number], [type=password]), [contenteditable]:not([contenteditable=false])',
  );
function guard(e) {
  if (!e.isTrusted) return;
  const path = e.composedPath().filter((n) => n.nodeType === 1),
    asks = path.filter((n) => n.matches(ASKS));
  if (!asks.length) return;
  const letters = /^key/.test(e.type) && !['Enter', 'Escape', 'Tab'].includes(e.key) && TYPES(path[0]); // words in a field answer nothing yet, and the field may grow with them
  if (
    asks.every((n) =>
      letters && ever.has(n)
        ? true
        : cleared.has(n) && cleared.get(n) === signOf(n, paneOf(n) || document.documentElement),
    )
  )
    return;
  if (e.type === 'mouseup') holder = null; // it still ends the hold, or the next press would go to the card held before
  e.preventDefault();
  e.stopImmediatePropagation();
}
// The program holds back what's typed until it has this answer to a press (app.js). It comes before the guard, and at the pointerdown, since a press
// that the guard stops there has no mousedown. It's told once the press was dealt with, so that no letter gets into a sealed card before the press does.
window.addEventListener('pointerdown', (e) => e.isTrusted && setTimeout(() => keyboard(true), 0), { capture: true });
for (const t of [
  'pointerdown',
  'mousedown',
  'pointerup',
  'mouseup',
  'click',
  'dblclick',
  'auxclick',
  'contextmenu',
  'touchstart',
  'touchend',
  'keydown',
  'keypress',
  'keyup',
  'dragstart',
  'drop',
])
  window.addEventListener(t, guard, { capture: true, passive: false });
setInterval(() => {
  if (!document.body) return;
  const a = look(),
    s = JSON.stringify(a);
  if (s !== was) {
    was = s;
    ipcRenderer.send('asks', a);
  }
}, 100);

// ---------- presses inside a card that is a page of its own ----------
// They end at its frame (inside.js). So once the guard let one pass, it's told to the program, which sends it into that frame. The page hears nothing
// of it then, as in a browser. Whichever frame was pressed has the pointer until it's let go.
const numbers = new WeakMap();
let frames = 0,
  holder = null,
  wrote = 0;
const numberOf = (f) => {
  if (!numbers.has(f)) numbers.set(f, ++frames);
  const n = numbers.get(f);
  if (f.dataset.room !== String(n)) f.dataset.room = n; // inside.js finds the frame by it. What's in the frame can't reach it
  return n;
};
function into(e) {
  if (!e.isTrusted) return;
  const f = holder || (e.target?.nodeName === 'IFRAME' ? e.target : null);
  if (!f) return;
  e.stopImmediatePropagation();
  if (e.type === 'wheel') {
    e.preventDefault();
    if (!desk.holds()) return;
  }
  if (e.type.startsWith('pointer') || !f.isConnected) {
    if (!f.isConnected) holder = null;
    return;
  }
  if (e.type === 'mousedown') {
    holder = f;
    // The browser would give the keyboard to the page and then back to the frame at each press. That can come after the press itself, and takes it from
    // the field that was pressed. So it's only given to a frame that hasn't got it.
    e.preventDefault();
    if (document.activeElement !== f) f.focus({ preventScroll: true });
  }
  const r = f.getBoundingClientRect(),
    by = f.offsetWidth / r.width || 1;
  ipcRenderer.send('into', {
    n: numberOf(f),
    type: e.type,
    x: (e.clientX - r.x) * by - f.clientLeft,
    y: (e.clientY - r.y) * by - f.clientTop,
    held: !!holder,
    count: e.detail,
    dx: e.deltaX,
    dy: e.deltaY,
  });
  if (e.type === 'mouseup') holder = null;
}
/** An older Hetu would zoom the whole board by a wheel, so there it's only let through where something in the card scrolls. */
function wheel(e) {
  if (desk.holds() || e.target?.nodeName === 'IFRAME') return;
  for (let n = e.target; n?.nodeType === 1 && !n.matches('.pane'); n = n.parentElement)
    if (n.scrollHeight > n.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(n).overflowY)) return;
  e.preventDefault();
  e.stopImmediatePropagation();
}
window.addEventListener('wheel', wheel, { capture: true, passive: false });
for (const t of ['pointerdown', 'pointermove', 'pointerup', 'mousedown', 'mousemove', 'mouseup', 'wheel'])
  window.addEventListener(t, into, { capture: true, passive: false });
/** Tells which frame has the keyboard. */
let had = null, // whether the page itself was in use at the last look
  none = 0; // looks in a row that found no frame with it: on its way into one it's nowhere for a moment
/** pressed: this answers a press, so it's told also when nothing changed. */
function keyboard(pressed = false) {
  const f = document.activeElement?.nodeName === 'IFRAME' ? numberOf(document.activeElement) : 0,
    has = document.hasFocus();
  none = f ? 0 : none + 1;
  if (!pressed && has === had && (f === wrote || (!f && wrote > 0 && none < 20))) return;
  if (pressed || f || none >= 20) wrote = f;
  had = has;
  ipcRenderer.send('typing', wrote, pressed, has);
}
setInterval(() => keyboard(), 100);

// ---------- where the cards are, and what the room asks of the desk ----------
const desk = contextBridge.executeInMainWorld({
  args: [(b) => ipcRenderer.send('board', b)],
  func: (tell) => {
    const EDGE = 160,
      BESIDE = 408, // room at the left and right for a window that opens beside a card, so that it's whole on the page
      known = [],
      own = new Map(),
      boards = new Map(),
      was = window.fetch; // own: where the person left each board's view, which this app must not change
    const still = (l) => {
      const p = l.panes || [];
      if (!p.length) return { x: BESIDE, y: EDGE, scale: 1 };
      return { x: BESIDE - Math.min(...p.map((q) => q.x)), y: EDGE - Math.min(...p.map((q) => q.y)), scale: 1 };
    };
    // The desk keeps to this view (applyCamera), and says here what the room may ask of it (desk/boards/in-room.js). An older Hetu does neither.
    let heard = null,
      holds = false;
    window.hetuRoom = {
      still: (l) => {
        holds = true;
        return still(l);
      },
      hear: (x) => {
        heard = x;
      },
    };
    const each = (j) => {
      if (Array.isArray(j?.boards) && j.boards.every((b) => b?.id && b.name !== undefined))
        known.splice(0, known.length, ...j.boards);
      if (j?.settings && !j.settings.scheme) j.settings.scheme = 'dark'; // the room is dark; who chose Light keeps it
      for (const b of [...(j?.boards || []), ...(j?.board?.layout ? [j.board] : [])])
        if (b.layout?.camera) {
          own.set(b.id, b.layout.camera);
          b.layout.camera = still(b.layout);
          boards.set(b.id, b.layout);
        }
      return j;
    };
    window.fetch = async function (what, how) {
      const at = new URL(typeof what === 'string' ? what : what.url, location.href),
        mine = at.origin === location.origin && at.pathname.startsWith('/desk/api/'),
        put = mine && how?.method === 'PUT' && /^\/desk\/api\/boards\/([^/]+)$/.exec(at.pathname);
      if (put && typeof how.body === 'string') {
        const j = JSON.parse(how.body),
          id = decodeURIComponent(put[1]);
        if (j.layout?.camera && own.has(id)) {
          boards.set(id, structuredClone(j.layout));
          j.layout.camera = own.get(id);
          how = { ...how, body: JSON.stringify(j) };
        }
      }
      const r = await was.call(this, what, how);
      if (
        !mine ||
        !/json/.test(r.headers.get('content-type') || '') ||
        !/^\/desk\/api\/(state|changes|boards)/.test(at.pathname)
      )
        return r;
      try {
        const j = each(await r.clone().json());
        return new Response(JSON.stringify(j), { status: r.status, statusText: r.statusText, headers: r.headers });
      } catch {
        return r;
      }
    };
    const plainly = (b) => ({
      id: b.id,
      name: String(b.name || ''),
      count: b.layout?.panes?.length || 0,
      cards: (b.layout?.panes || [])
        .filter((p) => !p.folder)
        .slice(0, 80)
        .map((p) => [p.x, p.y, p.w, p.h]),
    });
    /** The open board: from the desk itself, or on an older Hetu the one that has all the cards on the page. */
    const here = (ids) => {
      const h = heard?.here();
      if (h) return h;
      const [id, l] =
        [...boards].find(([, x]) => ids.length && ids.every((i) => x.panes.some((p) => p.id === i))) || [];
      return { at: id || '', panes: l?.panes || [], cables: l?.cables || [] };
    };
    let last = '',
      grew = 0; // how many looks in a row found a card still growing into its size
    const look = () => {
      const nodes = [...document.querySelectorAll('.pane[data-id]')],
        grows = nodes.some((n) => Math.abs(n.getBoundingClientRect().width / (n.offsetWidth || 1) - 1) > 0.002);
      // Cards of a board you come to grow in. The room lays them out by their sizes, so it hears of them once they have them.
      if (!grows) grew = 0;
      else if (grew++ < 25) return; // looks and not seconds: a page that's still busy looks less often, and grows as slowly
      const now = here(nodes.map((n) => n.dataset.id)),
        panes = new Map(now.panes.map((p) => [p.id, p])),
        cards = nodes
          .map((n) => {
            const r = n.getBoundingClientRect(),
              p = panes.get(n.dataset.id),
              bar = n.querySelector('.pane-bar')?.getBoundingClientRect();
            return {
              id: n.dataset.id,
              app: p?.app || '',
              in: p?.folder || '',
              frame: p?.app === 'folder' && !!p.open,
              x: r.x,
              y: r.y,
              w: r.width,
              h: r.height,
              bar: bar?.height || 0,
              tools: n.querySelector('.pane-bar .tools')?.getBoundingClientRect().width || 0,
              title: n.querySelector('.pane-bar .title')?.textContent || '',
              colour: getComputedStyle(n).getPropertyValue('--accent').trim(),
            };
          })
          .filter((c) => c.w > 8 && c.h > 8),
        b = {
          at: now.at,
          cards,
          cords: now.cables.map((c) => ({ from: c.from, to: c.to, out: c.out, in: c.in })),
          boards: known.map((b) => ({ id: b.id, name: String(b.name || '') })),
          w: Math.max(800, ...cards.map((c) => c.x + c.w + BESIDE)),
          h: Math.max(600, ...cards.map((c) => c.y + c.h + EDGE)),
        };
      const s = JSON.stringify(b);
      if (s !== last) {
        last = s;
        tell(b);
      }
    };
    setInterval(look, 200);
    return {
      /** Whether the desk keeps its view, so that a wheel in a card can't move the whole board. */
      holds: () => holds,
      ask: async (what, args) => {
        if (!heard)
          return what === 'look'
            ? { at: here([]).at, undo: '', redo: '', older: true, boards: known.map(plainly) }
            : null;
        return ['look', 'kinds', 'open', 'step', 'add', 'menu', 'choose', 'stream'].includes(what)
          ? heard[what](...args)
          : null;
      },
    };
  },
});
ipcRenderer.on('ask', async (_, n, what, args) => {
  let says = null;
  try {
    says = await desk.ask(what, args);
  } catch (e) {
    console.error(e);
  }
  ipcRenderer.send('told', n, says);
});
