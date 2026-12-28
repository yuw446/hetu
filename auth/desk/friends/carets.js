// A friend's caret in your note while they write there: a thin line in their pointer's colour, with their name for a moment (src/friends/carets.js says where).
// It's a line and a column of the note's text. A mark put there and drawn out of sight says which letter of the note on the board that is.
import { MARK, marked } from '../notes/caret-mark.js';
import { render } from '../notes/markdown.js';

const COLOURS = 8, // in pointers.css
  PACE = 300, // ms between two looks for a letter, for all friends together
  LONG = 20_000, // characters: friends can't write in a longer note (src/friends/writing.js)
  NAMED = 2500, // ms the name stays after it moved
  TRIES = [0, -1, 1, -2, 2, -3, 3], // columns further, where the mark would break a **bold** or a [link](…)
  ASIDE = '.note-file, button, small', // drawn there and not in the text
  BLOCKS = 'p, li, h2, h3, h4, h5, h6, pre, blockquote, td, th, tr';

/** The letters of a block in order, [{ c, node, i }]: a new line or a block in it counts as one, '\n'. */
function lettersOf(block) {
  const out = [];
  (function walk(n) {
    if (n.nodeType === 3) for (let i = 0; i < n.data.length; i++) out.push({ c: n.data[i], node: n, i });
    else if (n.nodeType === 1 && !n.matches(ASIDE)) {
      if (n.tagName === 'BR' || (n !== block && n.matches(BLOCKS))) out.push({ c: '\n', node: n, i: -1 });
      n.childNodes.forEach(walk);
    }
  })(block);
  return out;
}
const counts = (c) => /[\p{L}\p{N}]/u.test(c);
/** How many letters of `is` lie before the place that comes after `before`. Marks and spaces may be drawn otherwise, so letters count, and then what follows them as far as it's the same. */
export function placeIn(is, before) {
  let left = before.filter(counts).length,
    k = 0;
  while (left && k < is.length) if (counts(is[k++])) left--;
  const last = before.findLastIndex(counts);
  let short = '';
  for (const c of before.slice(last + 1))
    if (is[k] === c) k++;
    else short += c;
  return { k, short };
}

/** Which block it's in, and what comes before it there: { n, before }, or { n, under } for an empty line under block n - 1. Null when the text and what's drawn don't go together. */
function whereIn(body, count, [line, column]) {
  const frag = () => document.createElement('small');
  for (const d of TRIES) {
    if (column + d < 0) continue;
    const drawn = [...render(marked(body, [line, column + d]), { onFile: frag }).children],
      n = drawn.findIndex((b) => b.textContent.includes(MARK));
    if (n < 0) continue;
    const letters = lettersOf(drawn[n]).map((x) => x.c),
      alone = drawn[n].textContent.trim() === MARK;
    if (drawn.length === count + 1 && alone) return { n, under: true };
    if (drawn.length === count) return { n, before: letters.slice(0, letters.indexOf(MARK)) };
  }
  return null;
}

/** paneOf(card): the card on the board here, or null. */
export function makeCarets({ paneOf }) {
  const all = new Map(); // by → { by, card, name, at, node, moved, watch }
  function drop(x) {
    clearTimeout(x.quiet);
    x.sees?.disconnect();
    x.grows?.disconnect();
    x.node.remove();
  }
  // ---------- which letter ----------
  let timer = 0,
    from = 0; // when the next look may be
  const noteOf = (x) => {
    const root = paneOf(x.card)?.querySelector('.notes'),
      read = root?.card?.read?.();
    return read && root.querySelector(':scope > .notes-view') ? { root, ...read } : null;
  };
  /** The note or the place is another than when it was looked for. */
  const isOld = (x, note) => x.spot?.blocks !== note.blocks || x.spot.at !== String(x.at);
  /** Finds the letter, which draws the note once more, out of sight: { start }, { under } for an empty line under that block, or { block, had, next } for the letters beside it. */
  function spotOf(x, { body, blocks }) {
    const it = { blocks, at: String(x.at) };
    if (!blocks.length) return { ...it, start: true };
    const where = body.length <= LONG && whereIn(body, blocks.length, x.at);
    if (!where) return it;
    if (where.under) return where.n ? { ...it, under: blocks[where.n - 1] } : { ...it, start: true };
    const block = blocks[where.n],
      letters = lettersOf(block),
      { k, short } = placeIn(
        letters.map((l) => l.c),
        where.before,
      );
    return { ...it, block, had: letters[k - 1], next: letters[k], below: short.includes('\n') };
  }
  /** One caret at a time, a few times a second for all of them: a long note takes a while. */
  function look() {
    timer = 0;
    for (const x of all.values()) {
      const note = noteOf(x);
      if (!note || !isOld(x, note)) continue;
      const began = performance.now();
      x.spot = spotOf(x, note);
      const took = performance.now() - began;
      from = began + took + Math.max(PACE, took * 10);
      all.delete(x.by); // the others have their turn first
      all.set(x.by, x);
      draw(x);
      break;
    }
    if (
      [...all.values()].some((x) => {
        const note = noteOf(x);
        return note && isOld(x, note);
      })
    )
      soon();
  }
  const soon = () => (timer ||= setTimeout(look, Math.max(0, from - performance.now())));

  // ---------- where that is ----------
  /** In the note's own measure: { x, y, h }, or null. */
  function placeOf(root, spot) {
    const page = root.querySelector(':scope > .notes-view'),
      box = root.getBoundingClientRect(),
      zoom = box.width / root.offsetWidth || 1,
      by = (x, y, h) => ({
        x: (x - box.left) / zoom + root.scrollLeft,
        y: (y - box.top) / zoom + root.scrollTop,
        h: h / zoom,
      }),
      /** At the start of a line of its own that begins at y, as tall as the letters there are. */
      onLine = (el, x, y) => {
        const css = getComputedStyle(el),
          size = parseFloat(css.fontSize) * 1.2 * zoom,
          line = (parseFloat(css.lineHeight) || size / zoom) * zoom;
        return by(x, y + (line - size) / 2, size);
      };
    const { start, under, block, had, next, below } = spot;
    if (start) {
      const r = page.getBoundingClientRect(),
        css = getComputedStyle(page);
      return onLine(page, r.left + parseFloat(css.paddingLeft) * zoom, r.top + parseFloat(css.paddingTop) * zoom);
    }
    if (under) {
      const r = under.getBoundingClientRect();
      return onLine(page, r.left, r.bottom + 4 * zoom);
    }
    if (!block) return null;
    // An empty line that isn't drawn yet.
    if (below) {
      const r = block.getBoundingClientRect();
      return onLine(block, r.left, r.bottom);
    }
    const edge = (l, end) => {
      if (!l || l.i < 0 || l.i >= l.node.length) return null;
      const range = document.createRange();
      range.setStart(l.node, l.i);
      range.setEnd(l.node, l.i + 1);
      const r = [...range.getClientRects()].at(end ? -1 : 0);
      return r?.height ? by(end ? r.right : r.left, r.top, r.height) : null;
    };
    const got = edge(had, true) || edge(next, false);
    if (got) return got;
    const el = had?.node.tagName === 'BR' ? had.node.parentElement : had?.node.nodeType === 1 ? had.node : block,
      r = el.getBoundingClientRect();
    return onLine(el, r.left, r.top);
  }
  /** Moves the line to its letter. The note isn't drawn anew for that. */
  function draw(x) {
    const note = noteOf(x);
    if (!note) return void x.node.classList.remove('here');
    const { root } = note;
    if (isOld(x, note)) soon();
    if (!x.spot) return;
    // Until the letter is found in a note that's drawn anew, the line stays where it was.
    const stays = x.spot.blocks !== note.blocks;
    if (stays && !x.node.style.top) return;
    const place = !stays && placeOf(root, x.spot);
    if (!stays && !place) return void x.node.classList.remove('here');
    if (x.node.parentNode !== root) {
      root.append(x.node);
      x.sees?.disconnect();
      // The note is drawn anew with each save.
      x.sees = new MutationObserver(() => x.node.parentNode === root || draw(x));
      x.sees.observe(root, { childList: true });
      x.grows?.disconnect();
      x.grows = new ResizeObserver(() => draw(x));
      x.grows.observe(root);
    }
    if (stays) return;
    x.node.style.cssText = `left:${place.x}px;top:${place.y}px;height:${place.h}px`;
    x.node.classList.toggle('told', !!root.closest('.pane')?.querySelector(':scope > .holds.here'));
    x.node.classList.toggle('low', place.y - root.scrollTop < 24);
    x.node.classList.toggle('left', place.x > root.clientWidth / 2);
    x.node.classList.add('here');
  }
  function named(x) {
    x.node.classList.add('named');
    clearTimeout(x.quiet);
    x.quiet = setTimeout(() => x.node.classList.remove('named'), NAMED);
  }
  return {
    /** list: [{ card, by, name, at: [line, column] }], all there are. */
    show(list) {
      for (const [by, x] of all)
        if (!list.some((y) => y.by === by)) {
          drop(x);
          all.delete(by);
        }
      for (const y of list) {
        let x = all.get(y.by);
        if (!x) {
          const node = document.createElement('div'),
            tag = document.createElement('span');
          node.className = 'caret-of';
          node.setAttribute('aria-hidden', 'true');
          node.dataset.look = String((y.by - 1) % COLOURS);
          node.append(tag);
          all.set(y.by, (x = { node, tag }));
        }
        const moved = x.card !== y.card || String(x.at) !== String(y.at);
        Object.assign(x, y);
        x.tag.textContent = y.name;
        if (moved) named(x);
        if (x.spot && x.on !== x.card) x.spot = null; // another note
        x.on = x.card;
        draw(x);
      }
    },
    again: () => all.forEach(draw),
    clear() {
      clearTimeout(timer);
      timer = 0;
      all.forEach(drop);
      all.clear();
    },
  };
}
