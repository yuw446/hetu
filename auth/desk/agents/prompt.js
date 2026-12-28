import { blanksIn, goodName } from './blanks.js';
// The box a prompt is written in. It is an ordinary textarea, so undo, copying, spelling and Chinese input work as they do
// everywhere. Its own letters are see-through, and a layer over it draws the same text with each placeholder as a block.
// The {{ and }} are still there, unseen, as the block's sides, so both layers break their lines at the same places.

const LATIN = /[\p{L}\p{N}]/u,
  CLOSE = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u;
const wordy = (c) => !!c && LATIN.test(c) && !CLOSE.test(c);

/** The text after the block [from, to) goes to `at`, and where the block is then: { start, end, text, block }, start to end being the
 *  part that changes. A space it leaves behind goes, and it gets one where it would touch a word. */
export function moved(text, from, to, at) {
  if (at >= from && at <= to) return null;
  const block = text.slice(from, to),
    space = (c) => c === ' ';
  let cutFrom = from,
    cutTo = to;
  if ((space(text[from - 1]) || from === 0) && space(text[to])) cutTo++;
  else if (space(text[from - 1]) && (to === text.length || /[\n.,;:!?]/.test(text[to]))) cutFrom--;
  at = at > to ? Math.max(at, cutTo) : Math.min(at, cutFrom);
  const put = (wordy(text[at - 1]) ? ' ' : '') + block + (wordy(text[at]) ? ' ' : ''),
    lead = put.indexOf(block);
  return at <= cutFrom
    ? { start: at, end: cutTo, text: put + text.slice(at, cutFrom), block: at + lead }
    : { start: cutFrom, end: at, text: text.slice(cutTo, at) + put, block: at - (cutTo - cutFrom) + lead };
}

/** The nearest place to drop a block: not inside a word, though between any two characters of Chinese. */
export function gap(text, at) {
  let a = at,
    z = at;
  while (wordy(text[a - 1]) && wordy(text[a])) a--;
  while (wordy(text[z - 1]) && wordy(text[z])) z++;
  return at - a < z - at ? a : z;
}

/** input: the textarea. look(name): 'fed' when something is plugged in for it. Answers { root, draw, fit, add, inside }. */
export function promptBox({ el }, input, { look }) {
  const ink = el('div', { class: 'ask-ink', 'aria-hidden': 'true' }),
    mark = el('div', { class: 'ask-drop', hidden: true }),
    root = el('div', { class: 'ask-box' }, input, ink, mark);
  let drawn = '',
    fitted = '', // the size and place the layer was last given
    blocks = [];
  const blanks = () => (input.readOnly ? [] : blanksIn(input.value));
  /** later: whoever draws many of them calls fit() after the last one. */
  function draw(later = false) {
    const list = blanks(),
      on = document.activeElement === input,
      a = input.selectionStart,
      z = input.selectionEnd;
    const held = (b) => on && a === b.from && z === b.to;
    const key = JSON.stringify([input.value, input.readOnly, list.map((b) => [look(b.name), held(b)])]);
    if (key !== drawn) {
      drawn = key;
      fitted = '';
      blocks = [];
      const parts = [];
      let at = 0;
      for (const b of list) {
        const raw = input.value.slice(b.from, b.to),
          colon = b.otherwise === undefined ? -1 : raw.indexOf(':');
        const span = el(
          'span',
          { class: `ask-blank${look(b.name) ? ' fed' : ''}${held(b) ? ' held' : ''}` },
          el('i', {}, '{{'),
          raw.slice(2, colon < 0 ? -2 : colon),
          colon < 0 ? null : el('em', {}, raw.slice(colon, -2)),
          el('i', {}, '}}'),
        );
        parts.push(input.value.slice(at, b.from), span);
        blocks.push({ ...b, span });
        at = b.to;
      }
      ink.replaceChildren(...parts, `${input.value.slice(at)}\n`); // a last empty line takes up room too
    }
    root.classList.toggle('holding', list.some(held)); // the block shows it's selected
    if (later !== true) fit()?.(); // as a listener it gets an event
  }
  /** Asks how large the field is, and answers what lays the layer over it, or null when it lies there already. Apart, so that many can ask first and change after. */
  function fit() {
    const { clientWidth: w, clientHeight: h, scrollTop: top } = input,
      now = `${w} ${h} ${top}`;
    if (now === fitted) return null;
    return () => {
      fitted = now;
      if (w) ink.style.width = `${w}px`;
      ink.style.height = `${h}px`;
      ink.scrollTop = top;
    };
  }
  /** Put text in place of start to end, as if typed, so one undo takes it back. */
  function put(start, end, text) {
    input.focus({ preventScroll: true });
    input.setSelectionRange(start, end);
    if (!document.execCommand(text ? 'insertText' : 'delete', false, text)) {
      input.setRangeText(text, start, end, 'end');
      input.dispatchEvent(new Event('input', { bubbles: true }));
    }
  }
  const pick = (from, to) => {
    input.focus({ preventScroll: true });
    input.setSelectionRange(from, to);
    draw();
  };
  const rename = (b) => {
    const raw = input.value.slice(b.from, b.to),
      start = b.from + raw.indexOf(b.name, 2);
    pick(start, start + b.name.length);
  };
  function move(b, at) {
    const m = moved(input.value, b.from, b.to, at);
    if (!m) return;
    if (input.maxLength > 0 && input.value.length - (m.end - m.start) + m.text.length > input.maxLength) return;
    put(m.start, m.end, m.text);
    pick(m.block, m.block + (b.to - b.from));
  }
  const under = (e) =>
    input.readOnly || 'held' in input.dataset
      ? null
      : blocks.find((b) =>
          [...b.span.getClientRects()].some(
            (r) => e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom,
          ),
        );
  const heldNow = () => blanks().find((b) => b.from === input.selectionStart && b.to === input.selectionEnd);
  const inside = () =>
    document.activeElement === input &&
    blanks().some((b) => input.selectionStart > b.from && input.selectionEnd < b.to);

  // ---------- moving a block with the mouse or a finger ----------
  let drag = null;
  /** Where in the text a point is: { at, box }, box being where to show it. A block isn't dropped into another. */
  function spot(x, y) {
    root.classList.add('dragging'); // the layer takes the pointer while we ask
    const c = document.caretPositionFromPoint?.(x, y),
      r = c ? null : document.caretRangeFromPoint?.(x, y),
      node = c?.offsetNode || r?.startContainer,
      offset = c ? c.offset : r?.startOffset;
    if (!node || !ink.contains(node)) return null;
    const before = document.createRange();
    before.setStart(ink, 0);
    before.setEnd(node, offset);
    let at = Math.min(before.toString().length, input.value.length);
    const on = blocks.find((b) => at > b.from && at < b.to);
    at = on ? (at - on.from < on.to - at ? on.from : on.to) : gap(input.value, at);
    const range = document.createRange(),
      walk = document.createTreeWalker(ink, NodeFilter.SHOW_TEXT);
    let left = at,
      text;
    while ((text = walk.nextNode()) && left > text.length) left -= text.length;
    if (!text) return null;
    range.setStart(text, left);
    range.collapse(true);
    return { at, box: range.getClientRects()[0] || range.getBoundingClientRect() };
  }
  const press = (e) => {
    if (e.type === 'touchstart' ? under(e.touches[0]) : e.button === 0 && !e.shiftKey && under(e)) e.preventDefault();
  }; // no selecting or scrolling from a block
  input.addEventListener('mousedown', press);
  input.addEventListener('touchstart', press, { passive: false });
  input.addEventListener('pointerdown', (e) => {
    const b = e.button === 0 && e.isPrimary && !e.shiftKey && under(e);
    if (!b) return;
    e.stopPropagation();
    drag = { b, x: e.clientX, y: e.clientY, on: false, at: null };
    input.setPointerCapture(e.pointerId);
    if (e.pointerType !== 'touch') pick(b.from, b.to);
  });
  input.addEventListener('pointermove', (e) => {
    if (!drag) {
      input.style.cursor = under(e) ? 'grab' : '';
      return;
    }
    if (!drag.on && Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 5) return;
    if (!drag.on) {
      drag.on = true;
      input.style.cursor = 'grabbing';
      blocks.find((b) => b.from === drag.b.from)?.span.classList.add('lifted');
    }
    const o = input.getBoundingClientRect(),
      k = o.width / input.offsetWidth || 1;
    if (e.clientY < o.top + 12 * k) input.scrollTop -= 8;
    else if (e.clientY > o.bottom - 12 * k) input.scrollTop += 8;
    const s = spot(e.clientX, e.clientY),
      base = root.getBoundingClientRect();
    drag.at = s?.at ?? null;
    mark.hidden = !s || (s.at >= drag.b.from && s.at <= drag.b.to);
    if (s) {
      mark.style.left = `${(s.box.left - base.left) / k}px`;
      mark.style.top = `${(s.box.top - base.top) / k}px`;
      mark.style.height = `${s.box.height / k}px`;
    }
  });
  const end = (e) => {
    if (!drag) return;
    const { b, on, at } = drag,
      drop = e.type === 'pointerup';
    drag = null;
    root.classList.remove('dragging');
    mark.hidden = true;
    input.style.cursor = '';
    drawn = '';
    draw();
    if (on && drop && at !== null) move(b, at);
    else if (drop) pick(b.from, b.to);
  };
  input.addEventListener('pointerup', end);
  input.addEventListener('pointercancel', end);
  input.addEventListener('dblclick', (e) => {
    const b = under(e);
    if (b) {
      e.preventDefault();
      rename(b);
    }
  });

  // ---------- the keyboard: a block is passed, taken out and moved whole ----------
  input.addEventListener('keydown', (e) => {
    if (e.isComposing || input.readOnly || 'held' in input.dataset || e.metaKey || e.ctrlKey) return;
    if (drag && e.key === 'Escape') {
      e.preventDefault();
      return end({ type: 'cancel' });
    }
    const a = input.selectionStart,
      z = input.selectionEnd,
      list = blanks(),
      b = heldNow();
    if (b) {
      if (e.key === 'Enter') {
        e.preventDefault();
        return rename(b);
      }
      if (e.altKey && /^Arrow(Left|Right)$/.test(e.key)) {
        e.preventDefault();
        const t = input.value;
        const at =
          e.key === 'ArrowLeft'
            ? b.from - (t.slice(0, b.from).match(/(\{\{[^{}]*\}\}|\S+)\s*$/)?.[0].length || 0)
            : b.to + (t.slice(b.to).match(/^\s*(\{\{[^{}]*\}\}|\S+)/)?.[0].length || 0);
        if (at !== b.from && at !== b.to) move(b, at);
      }
      return;
    }
    const within = list.find((x) => a > x.from && z < x.to);
    if (within) {
      if (['Enter', 'Escape'].includes(e.key)) {
        e.preventDefault();
        e.stopPropagation();
        pick(within.to, within.to);
      }
      return;
    }
    if (a !== z || e.shiftKey || e.altKey) return;
    const left = list.find((x) => x.to === a),
      right = list.find((x) => x.from === a);
    if (e.key === 'ArrowLeft' && left) {
      e.preventDefault();
      pick(left.from, left.to);
    } else if (e.key === 'ArrowRight' && right) {
      e.preventDefault();
      pick(right.from, right.to);
    } else if (e.key === 'Backspace' && left) input.setSelectionRange(left.from, left.to);
    else if (e.key === 'Delete' && right) input.setSelectionRange(right.from, right.to);
  });

  input.addEventListener('input', draw);
  input.addEventListener('scroll', () => {
    ink.scrollTop = input.scrollTop;
  });
  for (const t of ['focus', 'blur', 'keyup', 'select', 'mouseup']) input.addEventListener(t, draw);
  // While Chinese or Japanese is being composed, the box shows its own letters, with the underline that goes with them.
  input.addEventListener('compositionstart', () => root.classList.add('composing'));
  input.addEventListener('compositionend', () => {
    root.classList.remove('composing');
    draw();
  });
  new ResizeObserver(draw).observe(input);

  /** A new placeholder where the caret is, its name ready to be typed. Selected words become its name. */
  function add() {
    const a = input.selectionStart,
      z = input.selectionEnd,
      picked = input.value.slice(a, z).trim(),
      on = heldNow();
    if (on) return rename(on);
    const names = new Set(blanks().map((b) => b.name));
    let name = goodName(picked) ? picked : 'name';
    if (!goodName(picked)) for (let n = 2; names.has(name); n++) name = `name ${n}`;
    const lead =
        !goodName(picked) && (wordy(input.value[z - 1]) || /[.,;:!?)]/.test(input.value[z - 1] || '')) ? ' ' : '',
      start = goodName(picked) ? a : z;
    put(start, z, `${lead}{{${name}}}`);
    pick(start + lead.length + 2, start + lead.length + 2 + name.length);
  }
  return { root, draw, fit, add, inside };
}
