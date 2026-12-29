// Goes into the page of a card that's being tested (src/custom/tryout.js), after made-frame.js and ahead of the card's code. The desk
// (tryout.js) tells it what to press or fill in, and it does that the way a person's hand would show up in the page. It says what's
// written on the card, and draws a picture of it: only the page itself can, since it's sealed.
//
// It runs beside the card's code, which could change what it says. The agent would only be misleading itself: nothing here is trusted.
(() => {
  const { port1: wire, port2: far } = new MessageChannel();
  const wait = (ms) => new Promise((go) => setTimeout(go, ms));
  const clean = (t) =>
    String(t ?? '')
      .replace(/\s+/g, ' ')
      .trim();

  // The page is out of sight, and mustn't take the keyboard from what Fran is typing in. So focus is only played here.
  let active = null;
  const tell = (el, type, bubbles = false) => el.dispatchEvent(new FocusEvent(type, { bubbles }));
  const leave = () => {
    const had = active;
    active = null;
    if (had) {
      tell(had, 'blur');
      tell(had, 'focusout', true);
    }
  };
  HTMLElement.prototype.focus = function () {
    if (active === this || this.disabled) return;
    leave();
    active = this;
    tell(this, 'focus');
    tell(this, 'focusin', true);
  };
  HTMLElement.prototype.blur = function () {
    if (active === this) leave();
  };
  Object.defineProperty(Document.prototype, 'activeElement', {
    configurable: true,
    get: () => (active?.isConnected ? active : document.body),
  });
  window.focus = () => {};
  // A made-up pointer can't be captured, and asking for it would throw. What's dragged goes to the thing it began on anyway.
  for (const k of ['setPointerCapture', 'releasePointerCapture']) Element.prototype[k] = () => {};
  Element.prototype.hasPointerCapture = () => false;

  // ---------- finding things ----------
  const CONTROLS =
    'button, a[href], input:not([type="hidden"]), select, textarea, summary, [role="button"], [role="slider"], [role="switch"], [role="tab"], [contenteditable=""], [contenteditable="true"]';
  const shown = (el) => {
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== 'hidden';
  };
  const nameOf = (el) =>
    clean(
      el.getAttribute('aria-label') ||
        (el.getAttribute('aria-labelledby') || '')
          .split(/\s+/)
          .map((id) => id && document.getElementById(id)?.textContent)
          .filter(Boolean)
          .join(' ') ||
        (el.labels?.length ? [...el.labels].map((l) => l.textContent).join(' ') : '') ||
        (/^(BUTTON|A|SUMMARY)$/.test(el.tagName) || el.getAttribute('role') ? el.textContent : '') ||
        (/^(button|submit|reset)$/.test(el.type) ? el.value : '') ||
        el.placeholder ||
        el.title ||
        el.name ||
        el.id,
    );
  const controls = () => [...document.querySelectorAll(CONTROLS)].filter(shown);
  const kindOf = (el) => (el.tagName === 'INPUT' ? el.type : el.getAttribute('role') || el.tagName.toLowerCase());
  const listed = () =>
    controls()
      .slice(0, 30)
      .map((el) => ({
        name: nameOf(el).slice(0, 60),
        kind: kindOf(el),
        ...(el.disabled ? { disabled: true } : {}),
        ...('value' in el && !/^(BUTTON|LI)$/.test(el.tagName)
          ? { value: /^(checkbox|radio)$/.test(el.type) ? el.checked : String(el.value).slice(0, 60) }
          : {}),
      }));
  /** By its name, as a person would call it, or else by a CSS selector. */
  function find(what) {
    const want = clean(what).toLowerCase(),
      all = controls(),
      named = all.map((el) => [el, nameOf(el).toLowerCase()]);
    const got = named.find(([, n]) => n === want) || named.find(([, n]) => want && n.includes(want));
    if (got) return got[0];
    let el = null;
    try {
      el = document.querySelector(String(what));
    } catch {}
    if (el && shown(el)) return el;
    const more = [...document.querySelectorAll('.bar-more[aria-expanded="false"]')].filter(shown); // it may be folded away in a narrow bar (info.js)
    if (more.length) {
      for (const b of more) b.click();
      return find(what);
    }
    throw new Error(
      `${el ? `“${clean(what)}” is there, but not to be seen` : `Nothing called “${clean(what)}” is on the card`}. It has: ${
        all
          .map((x) => `“${nameOf(x).slice(0, 40)}”`)
          .slice(0, 20)
          .join(', ') || 'nothing to press or fill in'
      }.`,
    );
  }

  // ---------- doing things ----------
  function point(el, type, [x, y], more = {}) {
    const all = {
      bubbles: true,
      cancelable: true,
      composed: true,
      view: window,
      clientX: x,
      clientY: y,
      screenX: x,
      screenY: y,
      button: 0,
      buttons: /up|click/.test(type) ? 0 : 1,
      ...more,
    };
    return el.dispatchEvent(
      type.startsWith('pointer')
        ? new PointerEvent(type, {
            ...all,
            pointerId: 1,
            isPrimary: true,
            pointerType: 'mouse',
            width: 1,
            height: 1,
            pressure: all.buttons ? 0.5 : 0,
          })
        : new MouseEvent(type, { ...all, detail: 1 }),
    );
  }
  async function spot(el, at) {
    el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    await wait(20);
    const r = el.getBoundingClientRect(),
      x = r.left + (at ? at[0] : r.width / 2),
      y = r.top + (at ? at[1] : r.height / 2),
      top = document.elementFromPoint(x, y);
    const note = !top
      ? 'It’s outside the card’s edges, so nobody could press it there.'
      : el.contains(top) || top.contains(el) || [...(el.labels || [])].some((l) => l.contains(top))
        ? ''
        : `Something lies over it there: <${top.tagName.toLowerCase()}${top.id ? ` id="${top.id}"` : ''}>.`;
    return { x, y, inner: top && el.contains(top) ? top : el, note };
  }
  const DO = {
    async press({ press, at }) {
      const el = find(press);
      if (el.disabled) return 'It’s disabled, so nothing happened.';
      const { x, y, inner, note } = await spot(el, at);
      const go = point(inner, 'pointerdown', [x, y]);
      if (go) {
        if (point(inner, 'mousedown', [x, y])) {
          const f = inner.closest('button, input, select, textarea, a[href], [tabindex]');
          if (f) f.focus();
          else leave();
        }
      }
      await wait(30);
      point(inner, 'pointerup', [x, y]);
      if (go) point(inner, 'mouseup', [x, y]);
      point(inner, 'click', [x, y]);
      return note;
    },
    async drag({ drag, at, by }) {
      const el = find(drag),
        { x, y, inner, note } = await spot(el, at),
        n = 12;
      if (el.type === 'range') throw new Error('A slider is set with fill and a value.');
      const go = point(inner, 'pointerdown', [x, y]);
      if (go) point(inner, 'mousedown', [x, y]);
      for (let i = 1; i <= n; i++) {
        const to = [x + (by[0] * i) / n, y + (by[1] * i) / n],
          more = { movementX: by[0] / n, movementY: by[1] / n };
        await wait(16);
        point(inner, 'pointermove', to, more);
        if (go) point(inner, 'mousemove', to, more);
      }
      const end = [x + by[0], y + by[1]];
      point(inner, 'pointerup', end);
      if (go) point(inner, 'mouseup', end);
      return note;
    },
    async fill({ fill, value }) {
      const el = find(fill),
        { note } = await spot(el),
        changed = (...types) => {
          for (const t of types)
            el.dispatchEvent(
              t === 'input'
                ? new InputEvent('input', { bubbles: true, inputType: 'insertText', data: String(value) })
                : new Event(t, { bubbles: true }),
            );
        };
      if (el.disabled || el.readOnly) return 'It can’t be changed just now, so nothing happened.';
      el.focus();
      if (/^(checkbox|radio)$/.test(el.type)) {
        if (el.checked !== (value !== false && value !== 'false')) el.click();
        return note;
      }
      if (el.isContentEditable) {
        el.textContent = String(value);
        changed('input');
        return note;
      }
      if (el.tagName === 'SELECT') {
        const o = [...el.options].find(
          (x) => x.value === String(value) || clean(x.textContent).toLowerCase() === clean(value).toLowerCase(),
        );
        if (!o)
          throw new Error(
            `It has no choice “${clean(value)}”. It has: ${[...el.options]
              .slice(0, 20)
              .map((x) => `“${clean(x.textContent)}”`)
              .join(', ')}.`,
          );
        el.value = o.value;
        changed('input', 'change');
        return note;
      }
      if (!/^(INPUT|TEXTAREA)$/.test(el.tagName)) throw new Error('That isn’t something to fill in.');
      // Past React's own way of watching a field, which would take this for no change.
      Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value').set.call(el, String(value));
      changed('input', 'change');
      return note;
    },
    async key({ key, on }) {
      if (on) find(on).focus();
      const el = document.activeElement,
        more = {
          key,
          code: /^[a-z]$/i.test(key) ? `Key${key.toUpperCase()}` : key === ' ' ? 'Space' : key,
          bubbles: true,
          cancelable: true,
          composed: true,
        };
      const go = el.dispatchEvent(new KeyboardEvent('keydown', more));
      if (go && key === 'Enter' && el.tagName === 'INPUT' && el.form) el.form.requestSubmit();
      else if (go && (key === 'Enter' || key === ' ') && /^(BUTTON|SUMMARY|A)$/.test(el.tagName)) el.click();
      await wait(30);
      el.dispatchEvent(new KeyboardEvent('keyup', more));
      return '';
    },
  };

  // ---------- what it looks like ----------
  const ALWAYS = '(min-width: 0px)',
    NEVER = '(max-width: 0px)',
    MOST = 700_000,
    LESS = [48_000, 24_000, 12_000],
    SIDE = 4096;
  /** The page as an SVG with HTML in it, which a canvas can draw: styles, what's typed in, drawings and pictures written into it. */
  async function drawn(w, h) {
    const dark = matchMedia('(prefers-color-scheme: dark)').matches,
      html = document.documentElement,
      copy = html.cloneNode(true),
      was = [...html.querySelectorAll('*')],
      now = [...copy.querySelectorAll('*')];
    const asPicture = (el, i, url) => {
      const img = document.createElement('img');
      for (const a of el.attributes) if (!/^(src|srcset|on\w*)$/i.test(a.name)) img.setAttribute(a.name, a.value);
      const r = getComputedStyle(el);
      img.style.width = r.width;
      img.style.height = r.height;
      img.setAttribute('src', url);
      now[i].replaceWith(img);
    };
    for (const [i, el] of was.entries()) {
      const c = now[i];
      if (el.tagName === 'CANVAS') {
        try {
          asPicture(el, i, el.toDataURL());
        } catch {}
      } else if (el.tagName === 'IMG' && el.complete && el.naturalWidth && !el.src.startsWith('data:')) {
        const k = document.createElement('canvas');
        k.width = Math.min(SIDE, el.naturalWidth);
        k.height = Math.min(SIDE, el.naturalHeight);
        k.getContext('2d').drawImage(el, 0, 0, k.width, k.height);
        try {
          asPicture(el, i, k.toDataURL());
        } catch {}
      } else if (el.tagName === 'TEXTAREA') c.textContent = el.value;
      else if (el.tagName === 'INPUT') {
        c.setAttribute('value', el.value);
        c.toggleAttribute('checked', el.checked);
      } else if (el.tagName === 'OPTION') c.toggleAttribute('selected', el.selected);
      else if (/^(SCRIPT|STYLE|LINK|META|TITLE|NOSCRIPT)$/.test(el.tagName)) c.remove();
      if (el.scrollTop > 0 && c.children.length && el !== html && el !== document.body)
        for (const k of c.children) k.style.translate = `0 ${-el.scrollTop}px`;
    }
    let css = '';
    for (const s of [...document.styleSheets, ...document.adoptedStyleSheets])
      try {
        css += `${[...s.cssRules].map((r) => r.cssText).join('\n')}\n`;
      } catch {}
    // In the picture the page isn't the root, and it isn't told whether it's dark. Everything stands still, at its end.
    css = css
      .replace(/:root\b/g, 'html:not(._)')
      .replace(/\(prefers-color-scheme:\s*(dark|light)\)/g, (_, k) => ((k === 'dark') === dark ? ALWAYS : NEVER));
    const style = document.createElement('style');
    style.textContent = `${css}\n*, ::before, ::after { transition: none !important; animation-delay: -1000s !important; animation-play-state: paused !important; caret-color: transparent !important; }`;
    copy.querySelector('head')?.append(style);
    Object.assign(copy.style, {
      display: 'block',
      width: `${w}px`,
      height: `${h}px`,
      colorScheme: dark ? 'dark' : 'light',
    });
    // eslint-disable-next-line no-control-regex
    const text = new XMLSerializer()
      .serializeToString(copy)
      .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '');
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><foreignObject x="0" y="0" width="${w}" height="${h}">${text}</foreignObject></svg>`;
  }
  /** The same picture in at most so many characters: a coarser JPEG first, then a smaller one. */
  function within(c, most) {
    for (const by of [1, 0.75, 0.5, 0.35, 0.2]) {
      const k = document.createElement('canvas');
      k.width = Math.max(1, Math.round(c.width * by));
      k.height = Math.max(1, Math.round(c.height * by));
      k.getContext('2d').drawImage(c, 0, 0, k.width, k.height);
      for (const q of [0.8, 0.6, 0.4]) {
        const url = k.toDataURL('image/jpeg', q);
        if (url.length <= most) return url;
      }
    }
    return '';
  }
  /** Its picture, and smaller ones of it where it takes more than LESS characters, for when the desk can't send the large one. */
  async function look() {
    // Right after the card's own drawing: a 3D picture is gone from its canvas a moment later, so one that stands still is drawn once more (seen.js).
    window.dispatchEvent(new Event('hetu:picture'));
    await new Promise((go) => {
      requestAnimationFrame(go);
      setTimeout(go, 400);
    });
    const w = innerWidth,
      h = innerHeight,
      img = new Image(),
      svg = await drawn(w, h);
    await new Promise((done, fail) => {
      img.onload = done;
      img.onerror = () => fail(new Error('the page couldn’t be drawn'));
      img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
    });
    await img.decode?.().catch(() => {});
    const c = document.createElement('canvas'),
      g = c.getContext('2d');
    c.width = w;
    c.height = h;
    const back = [document.body, document.documentElement]
      .map((x) => getComputedStyle(x).backgroundColor)
      .find((x) => !/, 0\)$|transparent/.test(x));
    g.fillStyle = back || '#fff';
    g.fillRect(0, 0, w, h);
    g.drawImage(img, 0, 0);
    for (const [type, q] of [['image/png'], ['image/jpeg', 0.85], ['image/jpeg', 0.5]]) {
      const url = c.toDataURL(type, q);
      if (url.length < MOST) return { picture: url, less: LESS.filter((n) => n < url.length).map((n) => within(c, n)) };
    }
    throw new Error('the picture is too large');
  }

  wire.onmessage = async ({ data }) => {
    const { n } = data;
    try {
      if (data.look) return wire.postMessage({ n, ...(await look()) });
      if (data.read) {
        const d = document.documentElement,
          over = Math.max(d.scrollWidth, document.body?.scrollWidth || 0) - innerWidth;
        for (const e of document.querySelectorAll('[data-gone]')) e.remove(); // an old text still fading out (fades.js) isn't on the card any more
        return wire.postMessage({
          n,
          text: String(document.body?.innerText || '')
            .trim()
            .slice(0, 2000),
          controls: listed(),
          over: over > 1 ? over : 0,
        });
      }
      const act = Object.keys(DO).find((k) => k in data.step);
      wire.postMessage({ n, note: await DO[act](data.step) });
    } catch (e) {
      wire.postMessage({ n, no: String(e?.message || e).slice(0, 600) });
    }
  };
  const hello = () => parent.postMessage({ hetu: 'tryout' }, '*', [far]);
  if (document.readyState === 'complete') hello();
  else addEventListener('load', () => hello());
})();
