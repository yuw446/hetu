// "Theme" in Settings: System, Light or Dark. The page's own styles follow <html data-scheme> (guide/card.css, desk.css), which the server
// writes, so nothing shows in the other one first. This is for what asks in another way: a script that wants to know whether it's dark, and
// the code of custom cards, whose styles and scripts ask the browser (prefers-color-scheme) and would hear what the device is set to.
// Its lines go into every custom card's page too (src/custom/made.js), so it imports nothing.
export const SCHEMES = ['light', 'dark'];
const ASKS = /\(\s*prefers-color-scheme\s*(?::\s*(dark|light)\s*)?\)/gi,
  ALWAYS = '(min-width: 0px)',
  NEVER = '(max-width: 0px)';
/** A media query as it is under a chosen theme. Without one it stays as it is. */
export const underScheme = (query, scheme) =>
  scheme ? String(query).replace(ASKS, (_, k) => (!k || k.toLowerCase() === scheme ? ALWAYS : NEVER)) : String(query);

/** now: 'light', 'dark' or '' for the device's. set(scheme) changes it. matchMedia(query): what the browser would answer if the device were set so, with
 *  its change events; other queries go to the browser. */
export function makeScheme(win) {
  const real = win.matchMedia.bind(win),
    lists = new Map(); // query → what was answered, so code that asks in every frame makes one
  let now = '';
  function make(query) {
    const list = new EventTarget(),
      media = real(query).media;
    let its, was;
    const tell = () => {
      if (its.matches === was) return;
      was = its.matches;
      const e = Object.assign(new Event('change'), { matches: was, media });
      list.dispatchEvent(e);
      if (typeof list.onchange === 'function') list.onchange(e);
    };
    const point = () => {
      its?.removeEventListener('change', tell);
      its = real(underScheme(query, now));
      its.addEventListener('change', tell);
    };
    point();
    was = its.matches;
    Object.defineProperties(list, {
      matches: { get: () => its.matches, enumerable: true },
      media: { value: media, enumerable: true },
    });
    return Object.assign(list, {
      onchange: null,
      addListener: (fn) => fn && list.addEventListener('change', fn),
      removeListener: (fn) => fn && list.removeEventListener('change', fn),
      again() {
        point();
        return tell;
      },
    });
  }
  return {
    get now() {
      return now;
    },
    set(scheme) {
      const next = SCHEMES.includes(scheme) ? scheme : '';
      if (next === now) return false;
      now = next;
      for (const tell of [...lists.values()].map((l) => l.again())) tell(); // all of them know before any code hears of it
      return true;
    },
    matchMedia(query) {
      const q = String(query);
      if (q.search(ASKS) < 0) return real(q);
      if (!lists.has(q)) lists.set(q, make(q));
      return lists.get(q);
    },
  };
}

/** Makes a custom card's page follow a theme, whatever its code: its styles, those it adds later, and its scripts. Answers set(scheme). */
export function followScheme(win, first = '') {
  const doc = win.document,
    root = doc.documentElement,
    scheme = makeScheme(win),
    { insertRule } = win.CSSStyleSheet.prototype;
  let now = '',
    asked = new Map(); // each rule or sheet that asks → its media query as it was written
  win.matchMedia = (query) => scheme.matchMedia(query);
  /** x: a sheet or a rule, with all that's in it. to: where what's found is noted. */
  function look(x, to) {
    const text = asked.get(x) ?? x.media?.mediaText ?? '';
    if (text.search(ASKS) >= 0) {
      to.set(x, text);
      const next = underScheme(text, now);
      if (x.media.mediaText !== next) x.media.mediaText = next;
    }
    let rules = [];
    try {
      rules = x.cssRules || [];
    } catch {}
    for (const r of rules) look(r, to);
  }
  /** The browser's own parts, such as scroll bars and light-dark(), on a page that's fine with either. */
  function paint() {
    root.style.removeProperty('color-scheme');
    const fine = win.getComputedStyle(root).colorScheme;
    if (now && fine.includes('light') && fine.includes('dark')) root.style.setProperty('color-scheme', now);
  }
  function dress() {
    const all = new Map();
    for (const s of [...doc.styleSheets, ...(doc.adoptedStyleSheets || [])]) look(s, all);
    asked = all;
    paint();
  }
  const isStyle = (n) => /^(STYLE|LINK)$/.test(n?.nodeName) || !!n?.querySelector?.('style');
  const watch = new win.MutationObserver((all) => {
    if (
      all.some(
        (m) =>
          /^STYLE$/.test((m.type === 'characterData' ? m.target.parentNode : m.target)?.nodeName) ||
          [...m.addedNodes].some(isStyle),
      )
    )
      dress();
  });
  // A rule that a script adds by itself changes nothing in the page that could be watched.
  win.CSSStyleSheet.prototype.insertRule = function (...a) {
    const at = insertRule.apply(this, a);
    if (now) look(this.cssRules[at], asked);
    return at;
  };
  function set(next) {
    next = SCHEMES.includes(next) ? next : '';
    if (next === now) return;
    now = next;
    dress(); // first: code that hears of the change reads the colours at once
    if (now) watch.observe(doc, { subtree: true, childList: true, characterData: true });
    else watch.disconnect();
    scheme.set(now);
  }
  set(first);
  return set;
}

/** What a custom card's frame is named: what the card saved, as JSON, and the theme before it, since both are needed before any message could come. */
export const frameName = (state, scheme = '') => `${scheme && `${scheme}:`}${JSON.stringify(state)}`;
export const readName = (name) => {
  const [, scheme = '', state] = /^(?:(light|dark):)?([\s\S]*)$/.exec(name);
  return { scheme, state };
};
