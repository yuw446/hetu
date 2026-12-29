// A picture of a card as it looks now, for a frozen card (frozen.js). The desk draws its own cards with this, and sends the function as text to the sealed
// page of a custom card (made-frame.js), which nobody but that page can draw. So it stands on its own: nothing from outside it is used in it.

/**
 * root: what to draw, w × h pixels of it. scale: how many dots a pixel gets. frame: the page's own requestAnimationFrame. most: characters the answer may have.
 * bare: classes left out on what's round it. tell: answer { picture, lost } instead, lost being what isn't in it as it should be: 'frame', another page
 * in it, 'canvas', one that can't be read or has nothing on it, as 3D has that isn't drawn anew just then (all black counts too), and 'typed', what left(element) says to leave empty.
 * deep(canvas): whether it's 3D (custom/seen.js). draw(): run the page's waiting frames, where the browser doesn't. again(): ask the card to draw
 * once more, for 3D that stands still. Answers a data: address of a JPEG, PNG or WebP. A browser that lets no page be drawn that way (Safari) gives
 * the drawing itself, as an SVG's text.
 */
export async function stillLook(
  root,
  {
    w,
    h,
    scale = 1,
    frame = null,
    most = 1_500_000,
    bare = [],
    tell = false,
    left = null,
    deep = null,
    draw = null,
    again = null,
  },
) {
  // Right after all that the page drew in this frame: a 3D picture is gone from its canvas a moment later. What's watched for its size is told then, whichever
  // drawing was asked for first.
  const drawn = () =>
    new Promise((go) => {
      (frame || requestAnimationFrame)(() => {
        const o = new ResizeObserver(() => {
          o.disconnect();
          go();
        });
        o.observe(document.documentElement);
      });
      setTimeout(go, 400);
    });
  await drawn();
  const lost = new Set(),
    give = (picture) => (tell ? { picture, lost: [...lost] } : picture);
  /** Whether a canvas has nothing on it, by a small copy of it. One for 3D can be black then in place of see-through. */
  const empty = (c, black = deep?.(c)) => {
    const few = document.createElement('canvas'),
      g = few.getContext('2d');
    few.width = few.height = 32;
    g.drawImage(c, 0, 0, 32, 32);
    return !g.getImageData(0, 0, 32, 32).data.some((n, i) => n && !(black && i % 4 === 3));
  };
  // 3D that's paused may be drawn only once a second, so a card gets a little longer than that to do it.
  const blank = () =>
    [...root.querySelectorAll('canvas')].some((c) => c.width && c.height && c.offsetWidth && deep(c) && empty(c));
  if (deep && blank()) again?.();
  if (deep)
    for (const from = performance.now(); blank() && performance.now() - from < 1200;) {
      draw?.();
      if (!blank()) break;
      await drawn();
    }
  const SIDE = 4096,
    html = document.documentElement,
    dark =
      getComputedStyle(html).colorScheme === 'dark' ||
      (matchMedia('(prefers-color-scheme: dark)').matches && getComputedStyle(html).colorScheme !== 'light');
  const copy = root.cloneNode(true),
    was = [root, ...root.querySelectorAll('*')],
    now = [copy, ...copy.querySelectorAll('*')];
  const LIES = [
    'display',
    'position',
    'left',
    'top',
    'right',
    'bottom',
    'margin',
    'transform',
    'translate',
    'opacity',
    'filter',
    'border-radius',
    'object-fit',
    'flex',
    'align-self',
    'justify-self',
    'grid-area',
    'order',
  ];
  /** Put what this shows now in the picture's place of it. */
  const asPicture = (el, i, pw, ph) => {
    const c = document.createElement('canvas'),
      box = getComputedStyle(el),
      img = document.createElement('img'),
      k = Math.min(1, SIDE / pw, SIDE / ph, Math.max(1, el.offsetWidth * scale) / pw || 1);
    c.width = Math.max(1, Math.round(pw * k));
    c.height = Math.max(1, Math.round(ph * k));
    c.getContext('2d').drawImage(el, 0, 0, c.width, c.height);
    if (tell && el.tagName === 'CANVAS' && el.offsetWidth && empty(c, deep?.(el))) lost.add('canvas');
    const url = c.toDataURL('image/webp', 0.9);
    for (const a of el.attributes)
      if (/^(class|id|style)$/.test(a.name) || a.name.startsWith('data-')) img.setAttribute(a.name, a.value);
    for (const x of LIES) img.style.setProperty(x, box.getPropertyValue(x));
    img.style.width = box.width;
    img.style.height = box.height;
    img.setAttribute('src', url);
    now[i].replaceWith(img);
  };
  for (const [i, el] of was.entries()) {
    const c = now[i],
      tag = el.tagName;
    for (const a of [...c.attributes]) if (/^on/i.test(a.name)) c.removeAttribute(a.name);
    if (left?.(el)) {
      if (el.value || el.textContent) lost.add('typed');
      c.textContent = '';
      c.removeAttribute('value');
    } else if (tag === 'CANVAS') {
      if (el.width && el.height)
        try {
          asPicture(el, i, el.width, el.height);
        } catch {
          lost.add('canvas');
        }
    } else if (tag === 'VIDEO') {
      try {
        asPicture(el, i, el.videoWidth || 1, el.videoHeight || 1);
      } catch {
        c.remove();
      }
    } else if (tag === 'IMG') {
      if (el.complete && el.naturalWidth && !el.src.startsWith('data:'))
        try {
          asPicture(el, i, el.naturalWidth, el.naturalHeight);
        } catch {
          c.removeAttribute('src');
        }
    } else if (tag === 'TEXTAREA') c.textContent = el.value;
    else if (tag === 'INPUT') {
      if (el.type === 'password') c.removeAttribute('value');
      else if (el.type !== 'file') c.setAttribute('value', el.value);
      c.toggleAttribute('checked', el.checked);
    } else if (tag === 'OPTION') c.toggleAttribute('selected', el.selected);
    else if (/^(IFRAME|OBJECT|EMBED)$/.test(tag)) {
      if (el.offsetWidth) lost.add('frame');
      c.remove();
    } else if (/^(SCRIPT|STYLE|LINK|META|TITLE|NOSCRIPT|AUDIO|BASE)$/.test(tag)) c.remove();
    if ((el.scrollTop > 0 || el.scrollLeft > 0) && tag !== 'TEXTAREA' && el !== html && el !== document.body)
      for (const k of c.children) k.style.translate = `${-el.scrollLeft}px ${-el.scrollTop}px`;
  }
  // What it lies in comes along empty, since its styles go by that, and lies flat.
  let whole = copy,
    back = '';
  const seen = (el) => {
    const b = getComputedStyle(el).backgroundColor;
    if (!back && !/, 0\)$|transparent|\/ 0\)$/.test(b)) back = b;
  };
  if (root === html) seen(document.body);
  seen(root);
  for (let up = root.parentElement, first = true; up; up = up.parentElement, first = false) {
    // the nearest one holds what's placed by its edges
    const x = up.cloneNode(false);
    x.classList.remove(...bare);
    x.append(whole);
    whole = x;
    seen(up);
    const flat = {
      display: 'block',
      position: first ? 'relative' : 'static',
      width: `${w}px`,
      height: `${h}px`,
      'min-width': '0',
      'max-width': 'none',
      margin: '0',
      padding: '0',
      border: '0',
      transform: 'none',
      translate: 'none',
      scale: 'none',
      zoom: '1',
      opacity: '1',
      filter: 'none',
      overflow: 'visible',
      animation: 'none',
      background: 'none',
    };
    for (const [k, v] of Object.entries(flat)) x.style.setProperty(k, v, 'important');
  }
  // Only the rules that say something about it, and those for a narrower or a darker page as they stand now.
  const says = (r) => {
    const s = r.selectorText
      .replace(/:root\b/g, 'html')
      .replace(/::[\w-]+(\([^)]*\))?/g, '')
      .trim();
    try {
      return whole.matches(s) || !!whole.querySelector(s);
    } catch {
      return true;
    }
  };
  const take = (rules) =>
    [...rules]
      .map((r) => {
        if (r.selectorText !== undefined) return says(r) ? r.cssText : '';
        if (r.media && r.cssRules) return matchMedia(r.media.mediaText).matches ? take(r.cssRules) : '';
        if (/Keyframes|FontFace|Property/.test(r.constructor.name)) return r.cssText;
        if (!r.cssRules || /Starting/.test(r.constructor.name)) return '';
        const inside = take(r.cssRules);
        return inside && `${r.cssText.slice(0, r.cssText.indexOf('{'))}{${inside}}`;
      })
      .filter(Boolean)
      .join('\n');
  let css = '';
  for (const s of [...document.styleSheets, ...document.adoptedStyleSheets])
    try {
      css += `${take(s.cssRules)}\n`;
    } catch {}
  // In the picture the page isn't the root. Everything stands still, at its end.
  const style = document.createElement('style');
  style.textContent = `${css.replace(/:root\b/g, 'html:not(._)')}\n*, ::before, ::after { transition: none !important; animation-delay: -1000s !important; animation-play-state: paused !important; caret-color: transparent !important; }`;
  whole.prepend(style);
  for (const [k, v] of [
    ['display', 'block'],
    ['width', `${w}px`],
    ['height', `${h}px`],
    ['color-scheme', dark ? 'dark' : 'light'],
    ['font-size', getComputedStyle(html).fontSize],
    ['overflow', 'hidden'],
  ])
    whole.style.setProperty(k, v);
  // eslint-disable-next-line no-control-regex
  const text = new XMLSerializer()
    .serializeToString(whole)
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '');
  // The page's own rule for icons (svg { width: … }) would shrink the picture itself in Safari.
  const svg = (inner) =>
    `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" style="all: initial !important; width: ${w}px !important; height: ${h}px !important">${inner}<foreignObject x="0" y="0" width="${w}" height="${h}">${text}</foreignObject></svg>`;
  const c = document.createElement('canvas'),
    g = c.getContext('2d'),
    img = new Image(),
    k = Math.min(scale, SIDE / w, SIDE / h);
  c.width = Math.round(w * k);
  c.height = Math.round(h * k);
  try {
    await new Promise((done, fail) => {
      img.onload = done;
      img.onerror = fail;
      img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg(''))}`;
    });
    await img.decode?.().catch(() => {});
    g.fillStyle = back || (dark ? '#1b1a16' : '#fff');
    g.fillRect(0, 0, c.width, c.height);
    g.drawImage(img, 0, 0, c.width, c.height);
    for (const [type, q] of [
      ['image/webp', 0.88],
      ['image/jpeg', 0.85],
      ['image/jpeg', 0.5],
    ]) {
      const url = c.toDataURL(type, q);
      if (url.length < most) return give(url);
    }
    return give('');
  } catch (e) {
    if (e?.name !== 'SecurityError') return give('');
    const own = svg(`<rect width="100%" height="100%" fill="${back || (dark ? '#1b1a16' : '#fff')}"/>`);
    return give(own.length < most ? own : '');
  }
}
