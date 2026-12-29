// Colours for code in a text field: hetu.code in a custom card (custom/made-frame.js). A textarea can't colour parts of its text, so a copy of the text lies
// over it, in the same letters at the same places. The field keeps everything else: its text, the keys, undo, what's chosen in it, and its own scrolling.
// The page of a card that names hetu.code has this file (src/custom/extras.js), so nothing here needs another file.

const MOST = 40_000; // characters. A longer text stays plain, so that typing in it stays quick
const LETTERS = [
  ...['fontFamily', 'fontSize', 'fontWeight', 'fontStyle', 'fontStretch', 'fontKerning', 'fontVariantLigatures'],
  ...['fontFeatureSettings', 'letterSpacing', 'wordSpacing', 'lineHeight', 'textAlign', 'textIndent', 'textTransform'],
  ...['tabSize', 'whiteSpace', 'overflowWrap', 'wordBreak', 'lineBreak', 'direction'],
  ...['paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft'],
];
const escaped = (s) => s.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');

/**
 * What in a text is what, for any language that looks roughly like code: a function text → [[kind, from, to], …], in order, without the plain rest.
 * The kinds: comment, text (in quotes, but not a name in JSON), number, call (a word before a bracket) and word (one of words).
 * comment: what starts one that goes to the end of the line, or a list of those. With // there are also comments from /* to the same turned round.
 */
export function makeReader({ comment = '//', words = [] } = {}) {
  const starts = [comment].flat().filter(Boolean).map(String),
    own = new Set(words),
    any = [
      starts.length &&
        `(?<comment>${starts.includes('//') ? '\\/\\*[^]*?(?:\\*\\/|$)|' : ''}(?:${starts.map(escaped).join('|')})[^\\n]*)`,
      // A quote in the middle of a word is an apostrophe, and one that isn't closed on its line starts nothing.
      '(?<text>"(?:[^"\\\\\\n]|\\\\.)*"|(?<![\\p{L}\\p{N}_])\'(?:[^\'\\\\\\n]|\\\\.)*\'|`(?:[^`\\\\]|\\\\[^])*`)',
      '(?<number>(?<![\\p{L}\\p{N}_$.])(?:0x[\\da-f]+|(?:\\d+(?:\\.\\d+)?|\\.\\d+)(?:e[+-]?\\d+)?)(?![\\p{L}\\p{N}_]))',
      '(?<word>[\\p{L}_$][\\p{L}\\p{N}_$]*)',
    ].filter(Boolean),
    look = new RegExp(any.join('|'), 'giu'),
    CALLS = /[^\S\n]*\(/y,
    KEY = /\s*:/y;
  const next = (how, text, at) => {
    how.lastIndex = at;
    return how.test(text);
  };
  return (text) => {
    const found = [];
    for (const m of text.matchAll(look)) {
      const from = m.index,
        to = from + m[0].length,
        g = m.groups;
      let kind = g.comment ? 'comment' : g.number ? 'number' : null;
      if (g.text) kind = next(KEY, text, to) ? null : 'text';
      else if (g.word) kind = own.has(g.word) ? 'word' : next(CALLS, text, to) ? 'call' : null;
      if (kind) found.push([kind, from, to]);
    }
    return found;
  };
}

// The colours are painted on the copy, which stays one piece of text. With an element for each colour its letters would stand a hair elsewhere, and a line
// could break at another word than in the field.
const paints = new Map(); // kind → its Highlight, for all the fields of the page
function paintOf(kind) {
  if (!paints.has(kind)) {
    paints.set(kind, new Highlight());
    CSS.highlights.set(`code-${kind}`, paints.get(kind));
  }
  return paints.get(kind);
}

/** Colour the code in a textarea, now and whenever it changes, by a hand or by the card's own code. how: what makeReader takes. */
export function tintField(el, how) {
  const field = typeof el === 'string' ? document.querySelector(el) : el;
  if (field?.localName !== 'textarea') throw new Error('hetu.code takes a textarea, or a selector for one.');
  if (!globalThis.CSS?.highlights || !globalThis.Highlight) return; // an older browser shows the text plain
  const read = makeReader(how),
    over = document.createElement('div'),
    copy = document.createElement('div'),
    letters = document.createTextNode(''),
    ranges = []; // what's coloured now: [kind, range]
  over.className = 'card-code';
  over.setAttribute('aria-hidden', 'true');
  copy.append(letters);
  over.append(copy);

  let shown = null;
  function write() {
    const text = field.value;
    if (text === shown) return;
    shown = text;
    const plain = !text || text.length > MOST;
    over.hidden = plain;
    field.classList.toggle('coded', !plain);
    for (const [kind, r] of ranges.splice(0)) paintOf(kind).delete(r);
    if (plain) return;
    letters.data = `${text}\n`; // a last line that's empty counts only with one more after it
    for (const [kind, from, to] of read(text)) {
      const r = new StaticRange({ startContainer: letters, startOffset: from, endContainer: letters, endOffset: to });
      paintOf(kind).add(r);
      ranges.push([kind, r]);
    }
    place();
  }
  const scroll = () => {
    over.scrollLeft = field.scrollLeft;
    over.scrollTop = field.scrollTop;
  };
  /** Over the field's inside, without its border and scroll bar, and as wide, so that lines break at the same words. */
  function place() {
    if (!field.isConnected || over.hidden) return;
    if (over.previousSibling !== field) field.after(over);
    const looks = getComputedStyle(field);
    for (const k of LETTERS) if (copy.style[k] !== looks[k]) copy.style[k] = looks[k];
    Object.assign(over.style, {
      left: `${field.offsetLeft + field.clientLeft}px`,
      top: `${field.offsetTop + field.clientTop}px`,
      width: `${field.clientWidth}px`,
      height: `${field.clientHeight}px`,
    });
    copy.style.minHeight = `${field.scrollHeight}px`;
    scroll();
  }

  // The card's own code sets value too, and no event says so.
  const { get, set } = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value');
  Object.defineProperty(field, 'value', {
    configurable: true,
    get() {
      return get.call(this);
    },
    set(v) {
      set.call(this, v);
      write();
    },
  });
  if (getComputedStyle(field.parentElement).position === 'static') field.parentElement.style.position = 'relative';
  field.addEventListener('input', write);
  field.addEventListener('scroll', scroll, { passive: true });
  const sizes = new ResizeObserver(place);
  sizes.observe(field);
  sizes.observe(field.parentElement);
  write();
}
