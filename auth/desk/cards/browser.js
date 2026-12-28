// A Browser card whose site refuses to be in a frame (page.js): a real web page to use like any other browser. It runs on the person's own computer
// (src/cards/browsers.js says how it's reached), starts with none of their sign-ins, and closes when nobody looks at it. What's
// here shows its picture and sends on what they press and type.
import { ownId } from '../boards/nest.js';
import { signOpening } from '../settings/travel-key.js';
import { api } from '../shared/api.js';
import { makeAsks } from './browser-asks.js';
import { makeHands } from './browser-hands.js';
import { makeLet } from './browser-let.js';
import { makeTake, makeTakenHere } from './browser-take.js';
import { destination, makeQueue, shown } from './browser-rules.js';

const KEYS = new Set([
  'Enter',
  'Tab',
  'Escape',
  'Backspace',
  'Delete',
  'ArrowUp',
  'ArrowDown',
  'ArrowLeft',
  'ArrowRight',
  'PageUp',
  'PageDown',
  'Home',
  'End',
]);
const LEAST = 360; // a page is never laid out narrower than a phone

/** This page of the desk, also after it's loaded again: only it sees what it opened. */
function mine() {
  const make = () =>
    Array.from(crypto.getRandomValues(new Uint8Array(16)), (x) => x.toString(16).padStart(2, '0')).join('');
  try {
    return (
      sessionStorage.getItem('hetu-desk:by') ||
      (sessionStorage.setItem('hetu-desk:by', make()), sessionStorage.getItem('hetu-desk:by'))
    );
  } catch {
    return make();
  }
}

const siteOf = (url) => {
  try {
    return new URL(url).hostname.replace(/^\[|\]$/g, '');
  } catch {
    return '';
  }
};

/** h: the desk's helpers. pane(id), set(id, change): keep something with the card. changed(): what a card gives out is another. */
export function makeBrowser(h, { pane, set, changed = () => {} }) {
  const { el, fill, iconButton, setIcon } = h,
    views = new Map(),
    by = mine(),
    taken = makeTakenHere({ changed });

  /** start: an address to open at once. done(): it closed, and the card is page.js's again. */
  function view(p, { start = '', done = () => {} } = {}) {
    views.get(p.id)?.end();
    const id = p.id,
      now = () => pane(id) || p;
    let is = {
        state: 'off',
        url: '',
        title: '',
        loading: false,
        note: '',
        asks: false,
        field: false,
        ask: null,
        on: null,
      },
      stream = null,
      problem = '',
      asked = !!start,
      size = null,
      first = false,
      resizing = 0,
      gone = false,
      closing = false,
      fingers = false;
    const img = el('img', { alt: '', draggable: 'false', hidden: true }),
      note = el('div', { class: 'card-off', hidden: true });
    // Typing goes into a field of its own, out of sight, so that Chinese, a phone's keyboard and pasting work as anywhere.
    const type = el('textarea', {
      class: 'web-type',
      'aria-label': 'The page: type here, and click the picture',
      autocapitalize: 'off',
      autocomplete: 'off',
      spellcheck: 'false',
      tabindex: '-1',
    });
    const asks = makeAsks(h, {
      answer: (a) => post({ do: 'input', events: [{ type: 'answer', ...a }] }),
      close: () => shut(),
    });
    const lets = makeLet(h, { set: (x) => post({ do: 'let', ...x }) });
    const screen = el('div', { class: 'card-look full web-page' }, img, type, note, lets.line, asks.box),
      over = (e) => [note, lets.line, asks.box].some((x) => x.contains(e.target));
    const back = iconButton('back', 'Back', () => go('back')),
      ahead = iconButton('back', 'Forward', () => go('forward'), { class: 'icon web-ahead' }),
      again = iconButton('reload', 'Reload', () => go(is.loading ? 'stop' : 'reload'));
    again.classList.add('web-again');
    const where = el('input', {
      type: 'text',
      inputmode: 'url',
      enterkeyhint: 'go',
      autocapitalize: 'off',
      autocomplete: 'off',
      spellcheck: 'false',
      'aria-label': 'Address, or words to search for',
      placeholder: 'Address or search',
      maxlength: '2000',
    });
    const form = el(
      'form',
      {
        class: 'web-where',
        onsubmit: (e) => {
          e.preventDefault();
          visit(where.value);
        },
      },
      where,
    );
    const shut = () => {
      queue.clear();
      closing = true;
      if (is.state === 'off') done();
      else post({ do: 'close' });
    };
    const off = iconButton('power', 'Close the page', shut);
    // On a tablet a tap on the page brings up the keyboard only where there's something to type in. This brings it up in any case.
    const keys = iconButton(
      'keyboard',
      'Show the keyboard',
      () => {
        type.inputMode = 'text';
        type.blur();
        type.focus({ preventScroll: true });
      },
      { class: 'icon web-keys' },
    );
    const take = makeTake(h, { pick: (host) => post({ do: 'pick', host }) });
    const bad = el('p', { class: 'card-said bad', role: 'status', hidden: true });
    const root = el(
      'div',
      { class: 'card-root' },
      screen,
      bad,
      el('div', { class: 'card-bar web-bar' }, back, ahead, again, form, keys, lets.button, take.button, off),
    );

    /** Tell the server something. Answers whether it did it; what went wrong is said on the card. */
    async function post(body) {
      let error = '';
      try {
        const r = await api(`/desk/api/browser/${ownId(id)}`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ ...body, by }),
        });
        if (!r.ok)
          error =
            r.status === 503 || r.status === 429
              ? 'That was too fast for the server. Try again in a moment.'
              : (await r.json().catch(() => ({}))).error || 'That didn’t work. Try again.';
      } catch {
        error = 'You’re offline, so the page can’t be reached.';
      }
      if (error || problem) {
        problem = error;
        draw();
      }
      return !error;
    }
    const queue = makeQueue((events) => post({ do: 'input', events }));
    const go = (to) => {
      queue.clear();
      return post({ do: 'go', to });
    };
    async function visit(text) {
      const url = destination(text);
      if (!url) {
        where.focus();
        return;
      }
      asked = true;
      problem = '';
      draw();
      fit(true);
      // In travel mode this device signs for it. If that fails, someone there is asked as ever.
      const signed = is.state === 'off' && is.travels ? await signOpening(is.travels) : null;
      if (await post({ do: 'open', url, ...(signed?.said ? { travel: signed } : {}) })) {
        set(id, { url });
        problem = signed?.error || '';
        if (document.activeElement === where) type.focus({ preventScroll: true });
      } else asked = false;
      draw();
    }

    /** The page is as wide as the card, so its words are the size they'd be anywhere. A very narrow card shows it smaller. */
    function fit(must = false) {
      const w = screen.clientWidth,
        high = screen.clientHeight;
      if (!w || !high || root.closest('.collapsed, .tucked')) return;
      const k = Math.max(1, LEAST / w),
        to = { w: Math.round(w * k), h: Math.round(high * k), scale: window.devicePixelRatio >= 1.5 ? 2 : 1 };
      if (!must && size && size.w === to.w && size.h === to.h && size.scale === to.scale) return;
      size = to;
      post({ do: 'size', ...to });
    }
    const sizes = new ResizeObserver(() => {
      clearTimeout(resizing);
      resizing = setTimeout(() => {
        if (['on', 'starting'].includes(is.state)) fit();
      }, 300);
    });
    sizes.observe(screen);

    function draw() {
      const open = is.state === 'on',
        starting = is.state === 'starting' || (asked && is.state === 'off'),
        last = now().url;
      screen.classList.toggle('on', open && first);
      img.hidden = !open || !first;
      type.hidden = !open;
      note.hidden = open && first;
      if (!note.hidden) {
        const away = is.state === 'away',
          says = away
            ? 'This page is open on another device.'
            : is.asks && starting
              ? `Say yes on ${is.on} to open it.`
              : !is.on
                ? 'The browser is out of reach. It needs the Hetu app, running on your computer.'
                : starting || open
                  ? `Opening on ${is.on}…`
                  : last
                    ? `It runs on ${is.on}, with none of your sign-ins.`
                    : `Type an address below. It runs on ${is.on}, with none of your sign-ins.`;
        if (note.dataset.says !== says + last) {
          note.dataset.says = says + last;
          fill(
            note,
            el('p', { role: 'status' }, says),
            away
              ? el(
                  'button',
                  {
                    type: 'button',
                    class: 'card-go',
                    onclick: async () => {
                      if (await post({ do: 'take' })) fit(true);
                    },
                  },
                  'Show it here',
                )
              : is.on && last && !starting && !open
                ? iconButton('globe', `Open ${shown(last)}`, () => visit(last), { class: 'icon card-start' })
                : null,
          );
        }
      }
      asks.draw(open ? is.ask : null);
      screen.classList.toggle('asks', open && !!is.ask && is.ask.why !== 'list');
      img.alt = is.title ? `The page: ${is.title}` : 'The page';
      const said = problem || is.note;
      bad.textContent = said;
      bad.hidden = !said;
      back.disabled = ahead.disabled = again.disabled = keys.disabled = !open;
      take.draw(open && first && !is.loading && !is.ask ? siteOf(is.url) : '', is.taken);
      lets.draw(open && first && !is.ask ? siteOf(is.url) : '', is.let);
      type.inputMode = fingers && !is.field ? 'none' : 'text';
      where.disabled = !is.on;
      setIcon(again, open && is.loading ? 'close' : 'reload', open && is.loading ? 'Stop loading' : 'Reload');
      if (starting) form.setAttribute('aria-busy', 'true');
      else form.setAttribute('aria-busy', String(open && is.loading));
      if (document.activeElement !== where) where.value = shown(open || starting ? is.url || last : last);
      where.title = is.title || '';
      root.closest('.pane')?.classList.toggle('working', open);
    }

    // ---------- what they do to it ----------
    const at = (e) => {
      const r = img.getBoundingClientRect(),
        k = size.w / r.width;
      return { x: Math.round((e.clientX - r.left) * k), y: Math.round((e.clientY - r.top) * k) };
    };
    const pinching = () => document.body.classList.contains('dragging'); // two fingers have the board (pinch.js)
    let from = null,
      taps = { n: 0, at: 0, x: 0, y: 0 };
    screen.addEventListener('pointerdown', (e) => {
      if (is.state !== 'on' || !first || e.button || over(e)) return;
      if (is.ask && is.ask.why !== 'list') return; // the page stands still until it has its answer
      from = {
        id: e.pointerId,
        touch: e.pointerType === 'touch',
        ...at(e),
        lastX: e.clientX,
        lastY: e.clientY,
        moved: false,
      };
      if (fingers !== from.touch) {
        fingers = from.touch;
        draw();
      }
      if (!from.touch) {
        e.preventDefault();
        screen.setPointerCapture(e.pointerId);
        type.focus({ preventScroll: true });
      }
    });
    screen.addEventListener('pointermove', (e) => {
      if (from?.id !== e.pointerId || !from.touch || pinching()) return;
      // A finger moves the page, as it does one in a frame.
      const dx = from.lastX - e.clientX,
        dy = from.lastY - e.clientY;
      if (!from.moved && Math.hypot(dx, dy) < 8) return;
      const k = size.w / img.getBoundingClientRect().width;
      from.moved = true;
      from.lastX = e.clientX;
      from.lastY = e.clientY;
      queue.add({ type: 'scroll', ...at(e), dx: dx * k, dy: dy * k });
    });
    screen.addEventListener('pointerup', (e) => {
      const f = from;
      from = null;
      if (f?.id !== e.pointerId || f.moved || (f.touch && pinching())) return;
      const to = at(e),
        t = performance.now(),
        same = t - taps.at < 450 && Math.hypot(f.x - taps.x, f.y - taps.y) < 6;
      taps = { n: same ? Math.min(3, taps.n + 1) : 1, at: t, x: f.x, y: f.y };
      const dragged = !f.touch && Math.hypot(to.x - f.x, to.y - f.y) > 4;
      queue.add({ type: 'press', x: f.x, y: f.y, ...(dragged ? { x2: to.x, y2: to.y } : {}), count: taps.n });
    });
    const hands = makeHands({
      screen,
      type,
      at,
      ready: (e) => is.state === 'on' && first && !over(e) && !is.ask,
      send: (e) => queue.add(e),
      stop: () => (from = null),
    });
    // What the browser does after a tap by itself would take the focus away again. A click is where a tablet lets the keyboard come up.
    screen.addEventListener('mousedown', (e) => {
      if (is.state === 'on' && first && !over(e)) e.preventDefault();
    });
    screen.addEventListener('click', (e) => {
      if (is.state === 'on' && first && !over(e)) type.focus({ preventScroll: true });
    });
    screen.addEventListener('pointercancel', () => {
      from = null;
    });
    screen.addEventListener(
      'wheel',
      (e) => {
        if (is.state !== 'on' || !first || over(e) || e.ctrlKey || e.metaKey) return; // a pinch still zooms the board
        e.preventDefault();
        e.stopPropagation();
        const line = e.deltaMode === 1 ? 16 : 1;
        queue.add({ type: 'scroll', ...at(e), dx: e.deltaX * line, dy: e.deltaY * line });
      },
      { passive: false },
    );
    type.addEventListener('keydown', (e) => {
      e.stopPropagation(); // none of the desk's own keys
      if (e.isComposing || e.keyCode === 229) return;
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'a') {
        e.preventDefault();
        queue.add({ type: 'all' });
        return;
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'c') {
        e.preventDefault();
        if (!e.repeat) hands.copy();
        return;
      }
      if (e.metaKey || e.ctrlKey || !KEYS.has(e.key)) return;
      e.preventDefault();
      queue.add({ type: 'key', key: e.key, mods: (e.altKey ? 1 : 0) | (e.shiftKey ? 8 : 0) });
      if (e.key === 'Escape') where.focus(); // the way out for someone without a mouse, since Tab moves about in the page
    });
    const typed = () => {
      if (type.value) queue.add({ type: 'text', text: type.value });
      type.value = '';
    };
    type.addEventListener('input', (e) => {
      if (!e.isComposing) typed();
    });
    type.addEventListener('compositionend', typed);
    where.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Escape') {
        where.value = '';
        where.blur();
        draw();
      }
    });
    where.addEventListener('focus', () => {
      if (is.url && is.state === 'on') where.value = is.url;
      where.select();
    });
    where.addEventListener('blur', () => draw());

    // ---------- what it shows ----------
    // Out of sight, on a board in the background or in a folded card, it gets no pictures, and the computer makes none.
    let near = true,
      told = true;
    const seen = () => {
      const on = near && document.visibilityState === 'visible';
      if (on === told || is.state !== 'on') return;
      told = on;
      post({ do: 'look', on });
    };
    const sight = new IntersectionObserver(([e]) => {
      near = e.isIntersecting;
      seen();
    });
    sight.observe(screen);
    document.addEventListener('visibilitychange', seen);
    function listen() {
      stream = new EventSource(`/desk/api/browser/${ownId(id)}/live?by=${by}`);
      stream.onopen = () => (told = true); // the server takes it as seen again
      stream.onmessage = (e) => {
        const was = is.state;
        is = JSON.parse(e.data);
        taken.told(id, is.taken);
        if (is.state !== 'on') {
          first = false;
          told = true;
        } else seen();
        if (is.state !== 'off' || is.note) asked = false;
        if (is.state === 'on' && was !== 'on') problem = '';
        if (closing && is.state === 'off') {
          done();
          return;
        }
        if (is.state !== 'off' && was === 'off') fit(); // open already, from another window
        draw();
        if (start) visit(start); // only now it's known whether to sign for it
        start = '';
      };
      stream.addEventListener('copied', (e) => hands.copied(JSON.parse(e.data)));
      stream.addEventListener('frame', (e) => {
        img.src = `data:image/jpeg;base64,${e.data}`;
        if (!first) {
          first = true;
          draw();
        }
      });
      // It tries again by itself, unless it was refused.
      stream.onerror = () => {
        if (stream?.readyState === 2 && !gone) {
          stream = null;
          is = { ...is, state: 'off', on: null };
          first = false;
          draw();
          setTimeout(() => {
            if (!gone && !stream) listen();
          }, 15_000);
        }
      };
    }
    const end = () => {
      gone = true;
      stream?.close();
      stream = null;
      hands.end();
      take.end();
      lets.end();
      sizes.disconnect();
      sight.disconnect();
      document.removeEventListener('visibilitychange', seen);
      clearTimeout(resizing);
      views.delete(id);
    };
    views.set(id, { end });
    listen();
    draw();
    return root;
  }
  /** Only these cards are still on the board. A page left behind closes by itself after a while (src/cards/browsers.js). */
  function keep(ids) {
    for (const [id, v] of views) if (!ids.has(id)) v.end();
  }
  /** Its card was closed: so is the page. */
  const remove = (id) => {
    taken.drop(id);
    api(`/desk/api/browser/${ownId(id)}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{"do":"close","card":"gone"}',
    }).catch(() => {});
  };
  return { view, keep, remove, has: taken.has, textOf: taken.textOf, stillOf: taken.stillOf };
}
