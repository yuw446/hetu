// The field of a chat: what's written in it is drawn with its styling (chat-marks.js) and stays plain text. It's used as a <textarea> is: value, placeholder,
// selectionStart and selectionEnd, setSelectionRange(), setRangeText(), focus() and 'input' events. The engine is that of the notes (libs/writer/plain.js).
// Until it's here, and where it doesn't come, the same element is a plain field, so what's being typed goes on, and so does a tablet's keyboard.
import { ready } from '../notes/writer.js';
import { readLink } from '../shared/links.js';
import { marksOf } from './chat-marks.js';

/** What's in an element as text, a <br> as a new line. */
const plainOf = (n) =>
  n.nodeType === 3 ? n.data : n.nodeName === 'BR' ? '\n' : [...n.childNodes].map(plainOf).join('');

/** label: its name for a screen reader. most: how many letters it takes. chip({ card } or { board }, words): how a sent message shows that one, or null. With it,
 *  the field shows it so too, as one block. */
export function chatField({ el, icon }, { label, most, placeholder = '', oninput = null, chip = null }) {
  const area = el('div', {
    class: 'chat-field',
    contenteditable: 'plaintext-only',
    role: 'textbox',
    'aria-multiline': 'true',
    'aria-label': label,
    enterkeyhint: 'send',
    spellcheck: 'true',
    tabindex: '0',
  });
  if (area.contentEditable !== 'plaintext-only') area.contentEditable = 'true'; // an older browser
  let box = null,
    over = false,
    links = [];
  const pen = document.createElement('canvas').getContext('2d');
  /** How wide the sign before a line is, so that its further rows begin where its words do. */
  const wide = (sign) => {
    const s = getComputedStyle(area);
    pen.font = `${s.fontWeight} ${s.fontSize} ${s.fontFamily}`;
    return Math.round(pen.measureText(sign).width * 10) / 10;
  };
  const style = (text) => {
    const how = marksOf(
      text,
      links.filter((l) => !isPlace(l) || !chip || text.slice(l.start, l.end).includes('\n')), // the others are blocks
    );
    return {
      spans: how.spans,
      lines: how.lines.map(
        (l) => l && { class: l.class, ...(l.hang ? { style: `--hang: ${Math.min(96, wide(l.hang))}px` } : {}) },
      ),
    };
  };
  const idOf = ({ card, board }) => (card ? { card } : { board }),
    looks = (to, said) => {
      const n = chip?.(idOf(to), said);
      return n?.matches?.('.talk-card') ? n : null;
    };
  /** The cards and boards of this Hetu that are written out in a text, by their address or as [[card:ID]]. */
  const found = (text) =>
    !chip || !/\[\[card:|:\/\//.test(text)
      ? []
      : marksOf(text).leads.flatMap(({ from, to, words: said, href, wiki }) => {
          const at = wiki ? { card: /^card:([\w-]{1,64})$/.exec(wiki)?.[1] } : readLink(href, location.origin);
          return (at?.card || at?.board) && !at.open && looks(at, said)
            ? [{ from, to, open: !wiki && !said, place: { ...idOf(at), said } }]
            : [];
        });
  /** One as a block: what the message will show, but nothing to press, and no quick view over what's being written. */
  function draw(place, text) {
    const n = looks(place, place.picked ? text : place.said),
      block = el(
        'span',
        { class: 'talk-card' },
        ...(n ? n.childNodes : [icon(place.icon || 'link'), el('span', {}, text)]),
      );
    if (n) block.style.cssText = n.style.cssText;
    return block;
  }
  const isPlace = (l) => !!(l.card || l.board),
    /** The picked ones as blocks, once the engine is here. */
    block = () =>
      chip && box?.block(links.filter(isPlace).map(({ start, end, ...place }) => ({ from: start, to: end, place })));
  const words = () => (box ? box.text() : plainOf(area).replace(/\n$/, '')), // a browser keeps a last empty line open with one more
    empty = () => area.classList.toggle('no-words', !words()),
    told = () => {
      empty();
      area.dispatchEvent(new Event('input', { bubbles: true }));
    };
  // ---------- as a plain field ----------
  /** The letters before a place of the page, and the place of a letter. */
  const before = (node, at) => {
    const r = document.createRange();
    r.setStart(area, 0);
    r.setEnd(node, at);
    return plainOf(r.cloneContents()).length;
  };
  function chosen() {
    if (box) return box.chosen();
    const s = getSelection(),
      n = words().length;
    if (!s.rangeCount || !area.contains(s.anchorNode)) return [n, n];
    const r = s.getRangeAt(0);
    return [before(r.startContainer, r.startOffset), before(r.endContainer, r.endOffset)].map((x) => Math.min(x, n));
  }
  function choose(a, b) {
    if (box) return box.choose(a, b);
    area.normalize();
    const t = area.firstChild;
    if (t?.nodeType === 3) getSelection().setBaseAndExtent(t, Math.min(a, t.length), t, Math.min(b, t.length));
  }
  function put(text, a, b) {
    if (box) return box.put(a, b, text);
    const t = words();
    area.textContent = t.slice(0, a) + text + t.slice(b);
    if (document.activeElement === area) choose(a + text.length, a + text.length);
    told();
  }

  // The engine tells of a change once it has it. The browser's own event comes before that.
  area.addEventListener('input', (e) => {
    if (box && e.isTrusted) e.stopImmediatePropagation();
    else empty();
  });
  area.addEventListener('beforeinput', (e) => {
    if (
      !box &&
      e.inputType.startsWith('insert') &&
      !e.isComposing &&
      words().length >= most &&
      getSelection().isCollapsed
    )
      e.preventDefault();
  });
  if (oninput) area.addEventListener('input', oninput);

  Object.defineProperties(area, {
    value: {
      get: words,
      set(text) {
        if (box) box.set(String(text));
        else area.textContent = text;
        empty();
      },
    },
    placeholder: {
      get: () => area.dataset.placeholder,
      set(text) {
        area.dataset.placeholder = text;
        area.setAttribute('aria-placeholder', text);
      },
    },
    selectionStart: { get: () => chosen()[0] },
    selectionEnd: { get: () => chosen()[1] },
    /** The cards and boards that were picked, as they stand in it now: [{ start, end, card or board, … }]. null while there are no blocks. */
    places: {
      get: () =>
        box && chip
          ? box.blocks().map(({ from, to, place: { picked: _, ...place } }) => ({ start: from, end: to, ...place }))
          : null,
    },
    /** Words that have a link which isn't written out: [{ start, end, href, card or board }]. */
    links: {
      set(list) {
        const same = JSON.stringify(list) === JSON.stringify(links);
        links = list.map((l) => ({ ...l }));
        block();
        if (!same && box && !box.composing()) box.redraw();
      },
    },
  });
  area.setSelectionRange = choose;
  area.setRangeText = (text, a, b) => put(text, a, b); // unlike a textarea's, it tells of it
  area.focus = (how) => {
    if (document.activeElement === area) return;
    HTMLElement.prototype.focus.call(area, how);
    box?.settle(); // the caret is where it was
  };
  /** The chat it's in is gone. */
  area.close = () => {
    over = true;
    box?.close();
    box = null;
  };
  area.placeholder = placeholder;
  empty();

  /** Bring the caret in sight by scrolling the field alone. The board may be zoomed, so its sizes are counted back. */
  function shown({ top, bottom }) {
    const r = area.getBoundingClientRect(),
      k = r.height / area.offsetHeight || 1,
      pad = 8;
    if (top < r.top + pad * k) area.scrollTop -= (r.top - top) / k + pad;
    else if (bottom > r.bottom - pad * k) area.scrollTop += (bottom - r.bottom) / k + pad;
  }
  async function begin() {
    const { openPlain } = await ready();
    // Not in the middle of a word that an input method is making.
    if (area.classList.contains('making'))
      await new Promise((done) => area.addEventListener('compositionend', () => setTimeout(done), { once: true }));
    if (over) return;
    const [from, to] = chosen(),
      text = words(),
      top = area.scrollTop,
      on = document.activeElement === area;
    let live = null;
    live = openPlain({ mount: area, text, from, to, most, style, change: () => live && told(), shown, found, draw });
    box = live;
    block();
    box.redraw();
    if (on) box.settle();
    area.scrollTop = top;
  }
  const making = (on) => () => area.classList.toggle('making', on);
  area.addEventListener('compositionstart', making(true));
  area.addEventListener('compositionend', making(false));
  begin().catch(() => {
    area.plain = true; // it stays a plain field
    area.dispatchEvent(new Event('plain'));
  });
  return area;
}
