// A field for writing code: a plain textarea, so typing, undo and screen readers work as anywhere, with the same text in
// colour and the line numbers drawn behind it. Only the lines in view are drawn, so a long file stays quick. What the keys and
// the find bar do with the text is in typing.js. Folding is in folds.js: what's folded isn't in the textarea, only a mark for it
// is, so here a place in the field and a place in the full text are two things. Lines, colours and what's found go by the full text.
import {
  find,
  nextFound,
  replaceFound,
  comment,
  moveLines,
  pair,
  unpair,
  newLine,
  lineStart,
  matching,
  MOST_FOUND,
} from './typing.js';
import { makeMarks, regions, outline, toFull, toField, differ, cut, WIDE } from './folds.js';
import { startIn } from '../shared/typing.js';

const JS_WORDS = new Set(
  'async await break case catch class const continue default delete do else export extends false finally for from function if import in instanceof let new null of return static super switch this throw true try typeof undefined var void while yield'.split(
    ' ',
  ),
);
const RULES = {
  js: /(\/\/[^\n]*|\/\*[\s\S]*?(?:\*\/|$))|("(?:[^"\\\n]|\\[\s\S])*"?|'(?:[^'\\\n]|\\[\s\S])*'?|`(?:[^`\\]|\\[\s\S])*`?)|(\b\d[\w.]*)|([A-Za-z_$][\w$]*)/g,
  css: /(\/\*[\s\S]*?(?:\*\/|$))|("(?:[^"\\\n]|\\[\s\S])*"?|'(?:[^'\\\n]|\\[\s\S])*'?)|(#[\da-fA-F]{3,8}\b|-?\b\d[\w.%]*)|(@[\w-]+|--?[\w-]+(?![\w-])(?=\s*:)|[a-z][\w-]*(?![\w-])(?=\s*:\s))|[\w-]+/g,
  tag: /()("[^"]*"?|'[^']*'?)|()(<\/?[\w:-]+|\/?>)/g,
};
const LONGEST = 500,
  BLANK = /\s/,
  ENDS = /[\n\r\u2028\u2029]/,
  FLAGS = /[a-z]*/y; // characters in one pattern

/** The text with each pattern (/…/g) replaced by put(pattern). Read by hand: it takes time by the text's length, whatever is in it. */
export function patterns(text, put) {
  let out = '',
    done = 0;
  for (let i = text.indexOf('/'); i >= 0; i = text.indexOf('/', i + 1)) {
    let b = i,
      line = false;
    while (b > done && BLANK.test(text[b - 1])) if (text[--b] === '\n') line = true;
    // A slash starts a pattern where a value may stand, and divides anywhere else.
    if (!(
      line ||
      b === 0 ||
      (b > done &&
        ('=(,:;!&|?{}['.includes(text[b - 1]) ||
          (b - done >= 6 && text.startsWith('return', b - 6) && !/\w/.test(text[b - 7] ?? ''))))
    ))
      continue;
    if (text[i + 1] === '*') {
      const end = text.indexOf('*/', i + 2);
      if (end < 0) break;
      i = end + 1;
      continue;
    } // a comment
    let j = i + 1,
      set = false;
    const most = Math.min(text.length, i + LONGEST);
    for (; j < most; j++) {
      const c = text[j];
      if (c === '\n') j = most;
      else if (c === '\\') {
        if (ENDS.test(text[++j] ?? '\n')) j = most;
      } else if (set) set = c !== ']';
      else if (c === '[') set = true;
      else if (c === '/') break;
    }
    if (j >= most || j === i + 1) continue;
    FLAGS.lastIndex = j + 1;
    j += 1 + FLAGS.exec(text)[0].length;
    out += text.slice(done, i) + put(text.slice(i, j));
    done = j;
    i = j - 1;
  }
  return out + text.slice(done);
}

/** The code as runs of one colour each: [[kind, text]]. kind: '', 'note', 'text', 'number' or 'word'. how: what it's in, unless it's a page. */
export function colours(code, how = 'js') {
  const out = [],
    push = (kind, text) => {
      if (text) out.push([kind, text]);
    };
  const plain = (text, how) => {
    // A pattern may hold quotes, so those are set apart before strings are looked for. Same length, so places stay right.
    const seen = how === 'js' ? patterns(text, (r) => '\u0001'.repeat(r.length)) : text;
    let at = 0;
    for (const m of seen.matchAll(RULES[how])) {
      const kind = m[1]
        ? 'note'
        : m[2]
          ? 'text'
          : m[3]
            ? 'number'
            : m[4] && (how !== 'js' || JS_WORDS.has(m[4]))
              ? 'word'
              : '';
      if (!kind) continue;
      push('', text.slice(at, m.index));
      push(kind, text.slice(m.index, m.index + m[0].length));
      at = m.index + m[0].length;
    }
    push('', text.slice(at));
  };
  if (!/^\s*</.test(code)) {
    plain(code, how);
    return out;
  }
  let at = 0;
  for (const m of code.matchAll(
    /<!--[\s\S]*?(?:-->|$)|<(script|style)\b(?:"[^"]*"|'[^']*'|[^'">])*>|<\/?[a-zA-Z](?:"[^"]*"|'[^']*'|[^'">])*>?/g,
  )) {
    if (m.index < at) continue; // inside a script or style already done
    push('', code.slice(at, m.index));
    at = m.index + m[0].length;
    if (m[0].startsWith('<!--')) {
      push('note', m[0]);
      continue;
    }
    plain(m[0], 'tag');
    if (!m[1]) continue;
    const rest = code.slice(at),
      end = rest.search(new RegExp(`</${m[1]}`, 'i')),
      inside = end < 0 ? rest : rest.slice(0, end);
    plain(inside, m[1].toLowerCase() === 'style' ? 'css' : 'js');
    at += inside.length;
  }
  push('', code.slice(at));
  return out;
}
const MANY = 3000,
  MUCH = 2000; // runs in a line; characters typed at once
/** The same, one list for each line. A line of very many, as in a file made small, has no colour: drawing it would hold up the desk. */
export function lined(runs) {
  const lines = [[]];
  for (const [kind, text] of runs)
    text.split('\n').forEach((t, i) => {
      if (i) lines.push([]);
      if (t) lines.at(-1).push([kind, t]);
    });
  return lines.map((l) => (l.length > MANY ? [['', l.map(([, t]) => t).join('')]] : l));
}

/** A line's runs, cut where a mark begins or ends. marks: [[from, to, kind]] in the line, in order. Answers [[kinds, text]]. */
export function withMarks(runs, marks) {
  if (!marks.length) return runs.map(([k, t]) => [k ? [`is-${k}`] : [], t]);
  const out = [];
  let n = 0;
  for (const [kind, text] of runs) {
    const cuts = [
      ...new Set([
        0,
        text.length,
        ...marks.flatMap(([f, t]) => [f - n, t - n]).filter((c) => c > 0 && c < text.length),
      ]),
    ].sort((x, y) => x - y);
    for (let i = 1; i < cuts.length; i++)
      out.push([
        [
          ...(kind ? [`is-${kind}`] : []),
          ...marks.filter(([f, t]) => f <= n + cuts[i - 1] && t >= n + cuts[i]).map((m) => m[2]),
        ],
        text.slice(cuts[i - 1], cuts[i]),
      ]);
    n += text.length;
  }
  return out;
}

/** A stretch of a text, with the lines it's on: { from, to, text, lines: [first, last] }. The space round it isn't part of it. */
export function rangeOf(full, a, b) {
  const was = full.slice(a, b),
    from = a + was.length - was.trimStart().length,
    to = Math.max(from, b - (was.length - was.trimEnd().length)),
    line = (at) => full.slice(0, at).split('\n').length;
  return { from, to, text: full.slice(from, to), lines: [line(from), line(to)] };
}
/** The button by what's selected. It leaves the selection, and the keyboard, where they are. */
export function addButton({ el, icon }, does) {
  return el(
    'button',
    {
      type: 'button',
      class: 'code-add',
      hidden: true,
      title: 'Ask about what’s highlighted',
      onpointerdown: (e) => e.preventDefault(),
      onmousedown: (e) => e.preventDefault(),
      onclick: does,
    },
    icon('chat'),
    'Add to chat',
  );
}

const LOOK = 'hetu-desk:code-look',
  SMALLEST = -1,
  BIGGEST = 4; // how this browser likes its code: { wrap, size }
const MAC = /Mac|iP(hone|ad|od)/.test(globalThis.navigator?.platform || ''),
  KEY = MAC ? '⌘' : 'Ctrl+',
  FOLD = MAC ? '⌥⌘' : 'Ctrl+Shift+';

/**
 * changed(text): after each change. fixed: only to read. name: the file's, which can say what language it is. Answers { root, tools, value,
 * set(text, keep, name), goTo(line), show(line), ask(ranges), focus(), keys(event) }. add({ from, to, text, lines }): given, what's selected has a button that adds it to a chat, and ask() marks what was added. tools: its buttons, for the bar. keys: what works from anywhere beside the text; answers whether it was one of those.
 */
export function makeCode(
  { el, fill, icon, iconButton, openMenu },
  { label, changed = () => {}, fixed = false, name = '', add = null },
) {
  const numbers = el('div', { class: 'code-numbers', 'aria-hidden': 'true' }),
    drawn = el('div', { class: 'code-drawn', 'aria-hidden': 'true' }),
    ruler = el('div', { class: 'code-ruler', 'aria-hidden': 'true' });
  const stripes = el('div', { class: 'code-stripes', 'aria-hidden': 'true' }),
    pills = el('div', { class: 'code-pills', 'aria-hidden': 'true' }),
    told = el('span', { class: 'sr-only', role: 'status' });
  const text = el('textarea', {
    class: 'code-text',
    'aria-label': label,
    'aria-description': 'Tab indents. Press Escape, then Tab, to leave the field.',
    wrap: 'off',
    spellcheck: 'false',
    autocapitalize: 'off',
    autocomplete: 'off',
    autocorrect: 'off',
  });
  if (fixed) {
    text.readOnly = true;
    text.removeAttribute('aria-description');
  }
  const adds = add
    ? addButton({ el, icon }, () => {
        const [a, b] = picked().map((x) => toFull(folds, x));
        if (a < b) add(rangeOf(full, a, b));
      })
    : null;
  const look = { wrap: true, size: 0 };
  try {
    const kept = JSON.parse(localStorage.getItem(LOOK));
    look.wrap = kept?.wrap !== false;
    look.size = Math.max(SMALLEST, Math.min(BIGGEST, Math.round(kept?.size) || 0));
  } catch {}

  // ---------- the find bar ----------
  const what = el('input', {
    type: 'text',
    'aria-label': 'Find',
    placeholder: 'Find',
    spellcheck: 'false',
    autocapitalize: 'off',
    autocomplete: 'off',
    autocorrect: 'off',
    oninput: () => seekNow(true),
  });
  const by = el('input', {
    type: 'text',
    'aria-label': 'Replace with',
    placeholder: 'Replace with',
    spellcheck: 'false',
    autocapitalize: 'off',
    autocomplete: 'off',
    autocorrect: 'off',
  });
  const count = el('span', { class: 'code-count', role: 'status' });
  const exact = el(
    'button',
    {
      type: 'button',
      class: 'icon code-exact',
      'aria-label': 'Tell capitals apart',
      title: 'Tell capitals apart',
      'aria-pressed': 'false',
      onclick: () => {
        exact.setAttribute('aria-pressed', String(exact.classList.toggle('held')));
        seekNow(true);
      },
    },
    'Aa',
  );
  const swap = fixed
    ? null
    : el(
        'div',
        { class: 'code-find-row' },
        by,
        el('button', { type: 'button', onclick: () => replace() }, 'Replace'),
        el('button', { type: 'button', onclick: () => replace(true) }, 'All'),
      );
  const bar = el(
    'div',
    { class: 'code-find', role: 'search', hidden: true },
    el(
      'div',
      { class: 'code-find-row' },
      el('span', { class: 'code-what' }, what, count, exact),
      iconButton('up', 'The one before (Shift+Enter)', () => step(-1)),
      iconButton('down', 'The next one (Enter)', () => step(1)),
      iconButton('close', 'Close the find bar', () => shutFind()),
    ),
    swap,
  );
  const root = el(
    'div',
    { class: 'code' },
    bar,
    stripes,
    numbers,
    el('div', { class: 'code-page' }, drawn, ruler, text, pills, adds),
    told,
  );
  let runs = [],
    lines = [[]],
    starts = [0],
    marked = 0,
    soon = 0,
    leaving = false,
    setting = false;
  // The full text, what of it is folded, where each row of the field starts, and what can be folded (looked for when it's needed): line → region.
  let full = '',
    folds = [],
    rows = [0],
    canFold = null,
    composing = false,
    later = [],
    own = false;
  const marks = makeMarks();
  let tops = null,
    wide = 0,
    found = [],
    asked = [],
    now = -1,
    caret = 0,
    pairOf = null;
  const heights = new Map(),
    ours = new Set(); // a line's text → how many rows it takes; how far from the end the brackets are that were put there

  // ---------- where the lines are ----------
  const high = () => parseFloat(getComputedStyle(text).lineHeight),
    room = () => {
      const s = getComputedStyle(text);
      return text.clientWidth - parseFloat(s.paddingLeft) - parseFloat(s.paddingRight);
    };
  /** How many rows each line takes when it's wrapped: only what may be too long is measured, all of it at once, and once. */
  function measure() {
    if (!look.wrap) {
      tops = null;
      return;
    }
    const w = room();
    if (tops && w === wide) return;
    if (w !== wide) {
      heights.clear();
      wide = w;
    }
    if (heights.size > 20_000) heights.clear();
    ruler.style.width = `${w}px`;
    const all = text.value.split('\n'),
      one = el('span', { style: { 'white-space': 'pre' } }, '0'.repeat(50));
    fill(ruler, one);
    const fits =
      Math.floor(
        w /
          ((one.getBoundingClientRect().width / 50) * (ruler.offsetWidth / (ruler.getBoundingClientRect().width || 1))),
      ) - 1;
    const long = [...new Set(all.filter((l) => (l.length > fits || /[^\x20-\x7e]/.test(l)) && !heights.has(l)))],
      ps = long.map((l) => el('p', {}, l || ' ')),
      h = high();
    fill(ruler, ps);
    ps.map((p) => p.offsetHeight).forEach((x, i) => heights.set(long[i], Math.max(1, Math.round(x / h))));
    fill(ruler);
    tops = [0];
    for (const l of all) tops.push(tops.at(-1) + (heights.get(l) || 1));
  }
  // A row here is a line that's shown, and a line is one of the full text.
  const rowOf = (i) => (tops ? tops[Math.min(i, rows.length)] : i);
  const last = (list, x) => {
    let a = 0,
      b = list.length - 1;
    while (a < b) {
      const m = (a + b + 1) >> 1;
      if (list[m] <= x) a = m;
      else b = m - 1;
    }
    return a;
  };
  const lineAt = (row) => Math.max(0, Math.min(rows.length - 1, tops ? last(tops, row) : Math.floor(row)));
  const lineOf = (at) => last(starts, at),
    rowAt = (at) => last(rows, at);
  const regionAt = (line) =>
    (canFold ||= new Map(regions(full, runs, { patterns, name }).map((x) => [x.from, x]))).get(line);

  function draw() {
    soon = 0;
    if (!root.isConnected || !text.clientHeight) return;
    measure();
    const h = high(),
      field = text.value,
      from = Math.max(0, lineAt(text.scrollTop / h) - 4),
      to = Math.min(rows.length, lineAt((text.scrollTop + text.clientHeight) / h) + 5),
      here = document.activeElement === text ? rowAt(caret) : -1;
    const put = (node, x) => {
      node.style.transform = `translate(${x}px, ${rowOf(from) * h - text.scrollTop}px)`;
    };
    const tall = (i) => ({ height: `${(rowOf(i + 1) - rowOf(i)) * h}px` }),
      first = toFull(folds, rows[from]),
      end = to < rows.length ? toFull(folds, rows[to]) : full.length + 1,
      lit = [];
    for (let i = nextFound(found, first); i < found.length && found[i][0] < end; i++)
      if (found[i][1] > first) lit.push([...found[i], i === now ? 'is-found now' : 'is-found']);
    for (const [a, b] of asked) if (a < end && b > first) lit.push([a, b, 'is-asked']);
    if (pairOf) for (const at of pairOf) lit.push([at, at + 1, 'is-pair']);
    // Each row: its line, the pieces of it that are shown, and what's folded away behind them.
    const shown = Array.from({ length: to - from }, (_, i) => {
      const a = rows[from + i],
        z = (rows[from + i + 1] ?? field.length + 1) - 1,
        mine = folds.filter((f) => f.at >= a && f.at < z),
        at = toFull(folds, a),
        line = lineOf(at),
        pieces = [];
      const piece = (x, y) => {
        if (x >= y) return;
        const s = toFull(folds, x),
          l = lineOf(s),
          e = s + y - x;
        pieces.push(
          ...withMarks(
            cut(lines[l], s - starts[l], e - starts[l]),
            lit.filter((m) => m[0] < e && m[1] > s).map(([p, q, k]) => [p - s, q - s, k]),
          ).map(([kinds, t]) => (kinds.length ? el('span', { class: kinds.join(' ') }, t) : t)),
        );
      };
      let x = a;
      for (const f of mine) {
        piece(x, f.at);
        pieces.push(el('span', { class: 'code-fold' }, f.mark));
        x = f.at + WIDE;
      }
      piece(x, z);
      const bad =
        marked &&
        (line === marked - 1 || mine.some((f) => lineOf(f.from) < marked - 1 && marked - 1 <= lineOf(f.from + f.len)));
      return { line, pieces, mine, bad, row: from + i };
    });
    root.style.setProperty('--digits', String(lines.length).length);
    fill(
      stripes,
      el(
        'div',
        {},
        shown.map((x) => el('p', { class: x.row % 2 ? 'odd' : '', style: tall(x.row) })),
      ),
    );
    fill(
      numbers,
      el(
        'div',
        {},
        shown.map((x) => {
          const can = x.mine.length || regionAt(x.line);
          return el(
            'span',
            {
              class: `${x.bad ? 'bad' : x.row === here ? 'here' : ''}${can ? ' can' : ''}${x.mine.length ? ' shut' : ''}`,
              style: tall(x.row),
              'data-line': x.line,
              title: can ? (x.mine.length ? 'Unfold' : 'Fold') : null,
            },
            String(x.line + 1),
            can ? icon('unfold') : null,
          );
        }),
      ),
    );
    fill(
      drawn,
      el(
        'div',
        { style: tops ? { width: `${wide}px` } : {} },
        shown.map((x) => el('p', { class: x.bad ? 'bad' : '', style: tall(x.row) }, x.pieces)),
      ),
    );
    put(stripes.firstChild, 0);
    put(numbers.firstChild, 0);
    put(drawn.firstChild, -text.scrollLeft);
    // The mark itself can't be seen. In its place, over the field so it can be pressed, is how much it hides.
    const all = shown.flatMap((x) => x.mine),
      spots = [...drawn.querySelectorAll('.code-fold')].map((n) => [n.offsetLeft, n.offsetTop]);
    fill(
      pills,
      all.length
        ? el(
            'div',
            {},
            all.map((f, i) => {
              const n = lineOf(f.from + f.len) - lineOf(f.from);
              return el(
                'b',
                {
                  'data-at': f.at,
                  title: 'Unfold',
                  style: { left: `${spots[i][0]}px`, top: `${Math.round(spots[i][1] / h) * h}px` },
                },
                `⋯ ${n} line${n === 1 ? '' : 's'}`,
              );
            }),
          )
        : null,
    );
    if (all.length) put(pills.firstChild, -text.scrollLeft);
    if (adds) placeAdds(h);
  }
  /** The button for what's selected goes under its last line, or over its first where there's no room, and stays in view while any of it is. */
  function placeAdds(h) {
    const [a, b] = picked(),
      end = b > a && text.value[b - 1] === '\n' ? b - 1 : b;
    adds.hidden = !full.slice(toFull(folds, a), toFull(folds, b)).trim();
    if (adds.hidden) return;
    const top = rowOf(rowAt(a)) * h - text.scrollTop,
      under = rowOf(rowAt(end) + 1) * h - text.scrollTop,
      tall = adds.offsetHeight,
      room = text.clientHeight,
      pad = parseFloat(getComputedStyle(text).paddingTop);
    if (under < 0 || top > room) {
      adds.hidden = true;
      return;
    }
    adds.style.top = `${under + pad + tall + 4 <= room ? under + pad + 4 : Math.max(4, Math.min(top + pad - tall - 4, room - tall - 4))}px`;
  }
  const drawSoon = () => {
    soon ||= requestAnimationFrame(draw);
  };
  function read() {
    const view = text.value,
      was = full,
      placesOf = (t) => {
        const out = [0];
        for (let i = t.indexOf('\n'); i >= 0; i = t.indexOf('\n', i + 1)) out.push(i + 1);
        return out;
      };
    ({ full, folds } = marks.read(view));
    tops = null;
    rows = placesOf(view);
    if (full !== was || !runs.length) {
      runs = colours(full, /\.(css|s[ac]ss|less)$/i.test(name) ? 'css' : 'js');
      lines = lined(runs);
      starts = folds.length ? placesOf(full) : rows;
      canFold = null;
    }
    if (!bar.hidden) seekNow();
    caretSoon();
    drawSoon();
  }
  /** Where the caret is now: its line, and the bracket beside it. */
  function caretSoon() {
    caret = text.selectionStart;
    // Behind a mark is the end of what's folded, where nobody means to write: the caret stays before it.
    if (caret === text.selectionEnd && !composing && folds.some((f) => f.at + WIDE === caret)) {
      caret -= WIDE;
      text.setSelectionRange(caret, caret);
    }
    pairOf =
      document.activeElement === text &&
      caret === text.selectionEnd &&
      full.length < 200_000 &&
      /[()[\]{}]/.test(text.value.slice(Math.max(0, caret - 1), caret + 1))
        ? matching(runs, toFull(folds, caret))
        : null;
    drawSoon();
  }
  for (const type of ['keyup', 'pointerup', 'select', 'focus', 'blur']) text.addEventListener(type, caretSoon);
  text.addEventListener('input', (e) => {
    const was = full,
      back = e.inputType?.startsWith('history');
    read();
    if (full !== was) {
      marked = 0;
      if (!setting) changed(full);
    }
    if (own || composing) return;
    // Folding is no change to the code, so undo goes on to the one before it.
    if (back && full === was)
      return void setTimeout(
        () => document.activeElement === text && document.execCommand(e.inputType === 'historyUndo' ? 'undo' : 'redo'),
      );
    // Something came to stand behind a mark, as when it's dropped there. It would be hidden in part, so that fold opens.
    if (!back)
      setTimeout(() => {
        const cutOff = folds.filter((f) => !['\n', undefined].includes(text.value[f.at + WIDE]));
        if (cutOff.length) openWhere((from) => cutOff.some((f) => f.from === from));
      });
  });
  text.addEventListener('scroll', drawSoon);
  // A finger pulls at the ends of what's selected, and only this tells of it.
  if (add) text.addEventListener('selectionchange', caretSoon);
  let sized = 0;
  new ResizeObserver(() => {
    if (tops && sized !== text.clientWidth)
      steady(() => {
        tops = null;
      });
    sized = text.clientWidth;
    drawSoon();
  }).observe(root);
  /** Change how it's laid out, and keep the line at the top where it is. */
  function steady(change) {
    const row = text.scrollTop / high(),
      top = lineAt(row),
      part = row - rowOf(top);
    change();
    if (!text.clientHeight) return;
    measure();
    text.scrollTop = (rowOf(top) + Math.min(part, rowOf(top + 1) - rowOf(top))) * high();
    drawSoon();
  }
  /** Bring a place of the field into view. */
  function reveal(at) {
    measure();
    const h = high(),
      i = rowAt(at),
      into = at - rows[i],
      len = (rows[i + 1] ?? text.value.length + 1) - rows[i],
      many = rowOf(i + 1) - rowOf(i),
      y = (rowOf(i) + Math.floor((into / len) * many)) * h;
    if (y < text.scrollTop + h || y > text.scrollTop + text.clientHeight - 3 * h)
      text.scrollTop = y - text.clientHeight / 3;
    if (tops) return;
    const x = into * h * 0.4; // about: a letter is two fifths of a line wide
    if (x < text.scrollLeft || x > text.scrollLeft + text.clientWidth - 6 * h)
      text.scrollLeft = Math.max(0, x - text.clientWidth / 2);
  }

  // ---------- folding ----------
  /** Do something in the field, and leave the keyboard where it was. A touch screen's own doesn't come up for it. */
  function inside(fn) {
    const from = document.activeElement;
    if (fixed || from === text) return fn();
    text.inputMode = 'none';
    text.focus({ preventScroll: true });
    try {
      fn();
    } finally {
      if (from && from !== document.body) from.focus({ preventScroll: true });
      else text.blur();
      text.removeAttribute('inputmode');
    }
  }
  /** Show the same code with other parts of it folded. It's typed like anything else, so the browser's undo stays whole. */
  function become(view) {
    if (view === text.value) return;
    const a = toFull(folds, text.selectionStart),
      b = toFull(folds, text.selectionEnd),
      top = text.scrollTop,
      side = text.scrollLeft,
      x = differ(text.value, view);
    own = true;
    ours.clear();
    inside(() => {
      text.setSelectionRange(x.from, x.to);
      type(x.text);
      text.setSelectionRange(toField(folds, a), toField(folds, b));
    });
    own = false;
    measure();
    text.scrollTop = top;
    text.scrollLeft = side;
    caretSoon();
  }
  /** Open the folds that which(from, to) says yes to: what they hide of the full text. */
  const openWhere = (which) => {
    if (composing) later.push(() => openWhere(which));
    else become(marks.open(text.value, which));
  }; // not in the middle of a word that's being put together
  /** Open what hides a place of the full text. */
  const openTo = (at) => {
    if (folds.some((f) => at > f.from && at <= f.from + f.len)) openWhere((from, to) => at > from && at <= to);
  };
  /** Open the folds in a stretch of the field, its ends too. Answers whether there were any. */
  function openIn(a, b) {
    const those = folds.filter((f) => f.at + WIDE >= a && f.at <= b);
    if (those.length) openWhere((from) => those.some((f) => f.from === from));
    return !!those.length;
  }
  /** Fold these, none of them inside another. */
  function foldAll(list) {
    if (composing) return;
    let view = text.value;
    for (const r of [...list].sort((x, y) => y.from - x.from)) {
      const a = toField(folds, starts[r.from + 1] - 1),
        end = (starts[r.to + 1] ?? full.length + 1) - 1,
        f = folds.find((x) => end === x.from + x.len),
        b = f ? f.at + WIDE : toField(folds, end);
      if (b <= a || folds.some((x) => x.at === a)) continue;
      const mark = marks.put(view.slice(a, b), full);
      if (mark) view = view.slice(0, a) + mark + view.slice(b);
    }
    become(view);
  }
  const tell = (n, what) => {
    told.textContent = `${n} line${n === 1 ? '' : 's'} ${what}`;
  };
  const isShut = (line) => folds.some((f) => lineOf(f.from) === line);
  function toggle(line) {
    const x = folds.find((f) => lineOf(f.from) === line),
      r = regionAt(line);
    if (x) {
      tell(lineOf(x.from + x.len) - line, 'unfolded');
      openWhere((from) => from === x.from);
    } else if (r) {
      foldAll([r]);
      tell(r.to - r.from, 'folded');
    }
  }
  /** Fold the smallest part the caret is in that isn't folded yet, or unfold what's folded on its line. */
  function foldHere(shut) {
    const line = lineOf(toFull(folds, text.selectionStart));
    if (!shut) {
      if (isShut(line)) toggle(line);
      return;
    }
    regionAt(0);
    const r = [...canFold.values()].filter((x) => x.from <= line && x.end >= line && !isShut(x.from)).at(-1);
    if (r) {
      toggle(r.from);
      reveal(toField(folds, starts[r.from]));
    }
  }
  function everything(shut) {
    if (!shut) return openWhere(() => true);
    const top = lineOf(toFull(folds, rows[lineAt(text.scrollTop / high())]));
    openWhere(() => true);
    regionAt(0);
    foldAll(outline([...canFold.values()], lines.length));
    measure();
    text.scrollTop = rowOf(rowAt(toField(folds, starts[top]))) * high();
    drawSoon();
  }
  let finger = false;
  for (const node of [numbers, pills])
    for (const type of ['pointerdown', 'mousedown'])
      node.addEventListener(type, (e) => {
        if (type === 'pointerdown') finger = e.pointerType === 'touch';
        if (e.button === 0) e.preventDefault();
      }); // the field keeps the keyboard
  numbers.addEventListener('click', (e) => {
    const all = [...numbers.querySelectorAll('.can')],
      off = (n) => {
        const r = n.getBoundingClientRect();
        return Math.max(0, r.top - e.clientY, e.clientY - r.bottom);
      };
    // A finger is wider than a line: it means the nearest one that can be folded.
    const it =
      e.target.closest('.can') || (finger && all.filter((n) => off(n) < 14).sort((x, y) => off(x) - off(y))[0]);
    if (it) toggle(Number(it.dataset.line));
  });
  pills.addEventListener('click', (e) => {
    const f = folds.find((x) => x.at === Number(e.target.closest('b')?.dataset.at));
    if (f) toggle(lineOf(f.from));
  });
  // What's copied or cut is the code itself, never a mark. It can't be dragged while part of it is folded.
  const picked = () => [text.selectionStart, text.selectionEnd],
    holds = ([a, b]) => folds.some((f) => f.at >= a && f.at < b);
  for (const type of ['copy', 'cut'])
    text.addEventListener(type, (e) => {
      const p = picked();
      if (!holds(p) || !e.clipboardData) return;
      e.clipboardData.setData('text/plain', full.slice(toFull(folds, p[0]), toFull(folds, p[1])));
      e.preventDefault();
      if (type === 'cut' && !fixed) typeOver();
    });
  text.addEventListener('dragstart', (e) => {
    if (holds(picked())) e.preventDefault();
  });
  text.addEventListener('paste', (e) => {
    const t = e.clipboardData?.getData('text/plain');
    if (t && !fixed && marks.clash(t)) {
      e.preventDefault();
      type(marks.without(t));
    }
  });
  /** Take out what's selected, and put a text there. Where only a folded line is selected, what's folded stays: it opens. */
  function typeOver(t = '') {
    const [a, b] = picked(),
      one = !text.value.slice(a, b).includes('\n') && folds.find((f) => f.at >= a && f.at < b);
    if (one) {
      const from = toFull(folds, a),
        to = one.from;
      openIn(a, b);
      text.setSelectionRange(toField(folds, from), toField(folds, to));
    }
    if (t || text.selectionStart !== text.selectionEnd) type(t);
  }
  // A key never takes away code that can't be seen: what's folded beside the caret opens first, and the next press does its work.
  text.addEventListener('beforeinput', (e) => {
    if (own || fixed || !folds.length || e.inputType.startsWith('history')) return;
    const [a, b] = picked(),
      { value } = text;
    if (a !== b) {
      if (!holds([a, b]) || value.slice(a, b).includes('\n') || !e.cancelable) return;
      e.preventDefault();
      return typeOver(
        /^insertLine|^insertParagraph/.test(e.inputType)
          ? '\n'
          : e.inputType.startsWith('insert')
            ? marks.without(e.data ?? e.dataTransfer?.getData('text/plain') ?? '')
            : '',
      );
    }
    if (!e.inputType.startsWith('delete') || !e.cancelable) return;
    const letter = /^deleteContent/.test(e.inputType),
      start = lineStart(value, a),
      end = value.indexOf('\n', a);
    const near = /Backward/.test(e.inputType)
      ? [letter ? a - (a === start ? 1 : 0) : start - 1, a]
      : [a, letter ? a : end < 0 ? value.length : end];
    if (
      folds.some((f) =>
        /Backward/.test(e.inputType) ? f.at + WIDE >= near[0] && f.at < a : f.at >= a && f.at <= near[1],
      ) &&
      openIn(...near)
    )
      e.preventDefault();
  });
  text.addEventListener('compositionstart', () => {
    composing = true;
  });
  text.addEventListener('compositionend', () =>
    setTimeout(() => {
      composing = false;
      caretSoon();
      for (const fn of later.splice(0)) fn();
    }),
  );

  // ---------- how it looks ----------
  const wraps = iconButton('wrap', 'Wrap long lines', () => dress({ wrap: !look.wrap }), {});
  function dress(change = {}) {
    const put = () => {
      Object.assign(look, change);
      root.classList.toggle('wraps', look.wrap);
      text.wrap = look.wrap ? 'soft' : 'off';
      if (look.wrap) text.scrollLeft = 0;
      root.style.setProperty('--more', `${look.size * 2}px`);
      wraps.classList.toggle('held', look.wrap);
      wraps.setAttribute('aria-pressed', String(look.wrap));
      tops = null;
      wide = 0;
    };
    if (root.isConnected) steady(put);
    else put();
    if (Object.keys(change).length)
      try {
        localStorage.setItem(LOOK, JSON.stringify(look));
      } catch {}
  }
  const more = iconButton(
    'more',
    'More for the text',
    () => {
      const at = more.getBoundingClientRect(),
        alt = MAC ? '⌥' : 'Alt+';
      openMenu(
        at.left,
        at.bottom + 4,
        [
          { label: `Find${fixed ? '' : ' and replace'} (${KEY}F)`, icon: 'search', onSelect: () => openFind() },
          { label: `Go to a line (${MAC ? '⌃' : 'Ctrl+'}G)`, icon: 'next', onSelect: () => openFind(':') },
          ...(fixed
            ? []
            : [
                {
                  label: `Comment out, or back (${KEY}/)`,
                  icon: 'note',
                  onSelect: () => {
                    text.focus({ preventScroll: true });
                    change(comment);
                  },
                },
                {
                  label: `Move the line up (${alt}↑)`,
                  icon: 'up',
                  onSelect: () => {
                    text.focus({ preventScroll: true });
                    change(moveLines, -1);
                  },
                },
                {
                  label: `Move the line down (${alt}↓)`,
                  icon: 'down',
                  onSelect: () => {
                    text.focus({ preventScroll: true });
                    change(moveLines, 1);
                  },
                },
              ]),
          'sep',
          { label: `Fold this part (${FOLD}[)`, icon: 'fold', onSelect: () => foldHere(true) },
          { label: `Unfold it (${FOLD}])`, icon: 'unfold', onSelect: () => foldHere(false) },
          { label: 'Fold everything', icon: 'fold', onSelect: () => everything(true) },
          { label: 'Unfold everything', icon: 'unfold', onSelect: () => everything(false) },
          'sep',
          {
            label: 'Text size',
            row: [
              {
                label: 'A−',
                title: 'Smaller text',
                onSelect: () => dress({ size: Math.max(SMALLEST, look.size - 1) }),
              },
              { label: 'A+', title: 'Bigger text', onSelect: () => dress({ size: Math.min(BIGGEST, look.size + 1) }) },
            ],
          },
        ],
        { title: 'The text', icon: (name) => (name ? icon(name) : null), restore: more },
      );
    },
    { 'aria-haspopup': 'menu' },
  );
  const seek = iconButton(
    'search',
    `Find${fixed ? '' : ' and replace'}`,
    () => (bar.hidden ? openFind() : shutFind()),
    { title: `Find${fixed ? '' : ' and replace'} (${KEY}F)`, 'aria-expanded': 'false', class: 'icon code-seek' },
  );

  // ---------- finding ----------
  /** Look for what's written in the bar. go: and show the nearest. A colon and a number goes to that line. */
  function seekNow(go = false) {
    const line = /^:(\d*)$/.exec(what.value),
      at = now >= 0 && found[now] ? found[now][0] : toFull(folds, text.selectionStart);
    if (swap) swap.hidden = !!line;
    if (line) {
      found = [];
      now = -1;
      count.textContent = `of ${lines.length}`;
      if (line[1] && go) {
        const i = Math.max(1, Math.min(lines.length, Number(line[1])));
        openTo(starts[i - 1]);
        caret = toField(folds, starts[i - 1]);
        text.setSelectionRange(caret, caret);
        reveal(caret);
      }
      return drawSoon();
    }
    found = find(full, what.value, { exact: exact.classList.contains('held') });
    now = found.length ? nextFound(found, at) : -1;
    if (go && now >= 0) seeIt();
    say();
  }
  /** Show the one it's at, also when it's folded away. */
  function seeIt() {
    openTo(found[now][0]);
    reveal(toField(folds, found[now][0]));
  }
  function say() {
    count.textContent = !what.value
      ? ''
      : found.length
        ? `${now + 1} of ${found.length}${found.length === MOST_FOUND ? '+' : ''}`
        : 'None';
    count.classList.toggle('bad', !!what.value && !found.length);
    drawSoon();
  }
  function step(way) {
    if (what.value.startsWith(':')) {
      shutFind();
      return;
    }
    if (!found.length) return;
    now = (now + way + found.length) % found.length;
    seeIt();
    say();
  }
  function openFind(start) {
    const picked = text.value.slice(text.selectionStart, text.selectionEnd);
    if (start !== undefined) what.value = start;
    else if (picked && !picked.includes('\n')) what.value = picked;
    else if (what.value.startsWith(':')) what.value = '';
    if (bar.hidden) {
      now = -1;
      bar.hidden = false;
      text.scrollTop += bar.offsetHeight;
      seek.setAttribute('aria-expanded', 'true');
      seek.classList.add('held');
    }
    seekNow(true);
    what.focus({ preventScroll: true });
    if (start === undefined) what.select();
  }
  function shutFind() {
    if (bar.hidden) return;
    const hit = found[now],
      tall = bar.offsetHeight;
    bar.hidden = true;
    found = [];
    now = -1;
    text.scrollTop -= tall;
    seek.setAttribute('aria-expanded', 'false');
    seek.classList.remove('held');
    text.focus({ preventScroll: true });
    if (hit) {
      openTo(hit[0]);
      text.setSelectionRange(...hit.map((x) => toField(folds, x)));
    }
    caretSoon();
  }
  /** Put the other text in place of the one shown, or of all. */
  function replace(all = false) {
    if (!found.length || what.value.startsWith(':')) return;
    const from = document.activeElement,
      many = all ? find(full, what.value, { exact: exact.classList.contains('held') }) : [found[now]],
      at = all ? found[now][0] : found[now][0] + by.value.length;
    openWhere((from, to) => many.some(([x]) => x > from && x <= to));
    text.focus({ preventScroll: true });
    edit(
      replaceFound(
        text.value,
        many.map((m) => m.map((x) => toField(folds, x))),
        marks.without(by.value),
      ),
      false,
    );
    found = find(full, what.value, { exact: exact.classList.contains('held') });
    now = found.length ? nextFound(found, at) : -1;
    if (now >= 0) seeIt();
    say();
    if (all) count.textContent = `${many.length} replaced`;
    count.classList.toggle('bad', false);
    from.focus({ preventScroll: true });
  }
  bar.addEventListener('keydown', (e) => {
    if (e.isComposing) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      shutFind();
    } else if (e.key === 'Enter' && !e.metaKey && !e.ctrlKey && e.target.matches('input')) {
      e.preventDefault();
      if (e.target === by) replace();
      else step(e.shiftKey ? -1 : 1);
    }
  });
  function keys(e) {
    const one = e.metaKey || e.ctrlKey,
      k = e.key.toLowerCase();
    if (root.hidden || e.isComposing) return false;
    if (one && !e.shiftKey && !e.altKey && k === 'f') openFind();
    else if (e.ctrlKey && !e.shiftKey && !e.altKey && k === 'g') openFind(':');
    else if (e.key === 'F3' || (e.metaKey && k === 'g')) {
      if (bar.hidden) openFind();
      else step(e.shiftKey ? -1 : 1);
    } else if (one && !fixed && (k === '/' || e.code === 'Slash')) {
      text.focus({ preventScroll: true });
      change(comment);
    } else if ((MAC ? e.metaKey && e.altKey : e.ctrlKey && e.shiftKey) && /^Bracket(Left|Right)$/.test(e.code))
      foldHere(e.code === 'BracketLeft');
    else return false;
    e.preventDefault();
    return true;
  }

  // ---------- typing ----------
  /** Type something in place of what's selected, so undo takes it back like anything typed. */
  const type = (t) => {
    if (
      fixed ||
      document.activeElement !== text ||
      !(t
        ? (t.length > MUCH && typeMuch(t)) || document.execCommand('insertText', false, t)
        : document.execCommand('delete'))
    ) {
      text.setRangeText(t, text.selectionStart, text.selectionEnd, 'end');
      text.dispatchEvent(new Event('input'));
    }
  };
  /** The same for a long stretch. Chrome types it line by line, for seconds; as HTML, with nothing in it but this text, it goes in at once. Answers whether it did. */
  function typeMuch(t) {
    const { value, selectionStart: a, selectionEnd: b } = text,
      to = value.slice(0, a) + t + value.slice(b);
    if (!document.execCommand('insertHTML', false, t.replace(/&/g, '&amp;').replace(/</g, '&lt;')) || text.value === to)
      return text.value === to;
    document.execCommand('undo');
    if (text.value !== value) text.value = value;
    text.setSelectionRange(a, b);
    return false;
  }
  /** Do an edit of typing.js. Answers whether there was one. */
  function edit(x, see = true) {
    if (!x || fixed) return false;
    if (x.from !== x.to || x.text) {
      text.setSelectionRange(x.from, x.to);
      type(x.text);
    }
    text.setSelectionRange(x.a, x.b);
    if (see) {
      reveal(x.a);
      caretSoon();
    }
    return true;
  }
  /** What typing.js does with whole lines (fn). Those that are folded, and the ones beside them, open first. */
  function change(fn, ...more) {
    const lines_ = () => {
      const [a, b] = picked(),
        { value } = text,
        z = value.indexOf('\n', b);
      return [
        lineStart(value, Math.max(0, lineStart(value, a) - 1)),
        z < 0 ? value.length : z + 1 + value.slice(z + 1).search(/\n|$/),
      ];
    };
    openIn(...lines_());
    return edit(fn(text.value, ...picked(), ...more));
  }
  text.addEventListener('blur', () => {
    leaving = false;
    ours.clear();
  });
  text.addEventListener('keydown', (e) => {
    if (e.isComposing || fixed) return;
    const near = folds.some((f) => f.at >= text.selectionStart && f.at <= text.selectionEnd);
    if (
      near &&
      (e.key === 'Enter' ||
        e.keyCode === 229 ||
        (e.key === 'Tab' && !leaving && text.selectionStart !== text.selectionEnd)) &&
      !(e.key !== 'Tab' && text.value.slice(...picked()).includes('\n'))
    ) {
      const [a, b] = picked().map((x) => toFull(folds, x)),
        f = folds.find((x) => x.at >= text.selectionStart);
      openIn(...picked());
      if (e.key !== 'Tab' && b > f.from) text.setSelectionRange(toField(folds, a), toField(folds, f.from));
    }
    if (
      e.key === 'ArrowRight' &&
      !e.shiftKey &&
      !e.ctrlKey &&
      !e.metaKey &&
      !e.altKey &&
      text.selectionStart === text.selectionEnd &&
      folds.some((f) => f.at === text.selectionStart)
    ) {
      e.preventDefault();
      const at = Math.min(text.value.length, text.selectionStart + WIDE + 1);
      text.setSelectionRange(at, at);
      return caretSoon();
    }
    const { selectionStart: a, selectionEnd: b, value } = text,
      start = lineStart(value, a),
      plain = !e.ctrlKey && !e.metaKey && !e.altKey;
    if (e.key === 'Escape') {
      leaving = true;
      return;
    }
    if (e.key === 'Tab' && !leaving && plain) {
      e.preventDefault();
      if (!e.shiftKey && a === b) return type('  ');
      const end = value.indexOf('\n', Math.max(a, b - 1)),
        last = end < 0 ? value.length : end,
        was = value.slice(start, last),
        now = was.replace(/^/gm, e.shiftKey ? '' : '  ').replace(e.shiftKey ? /^ {1,2}|^\t/gm : /^$/, '');
      if (was === now) return;
      text.setSelectionRange(start, last);
      type(now);
      text.setSelectionRange(
        a === b ? Math.max(start, a - (was.length - now.length)) : start,
        a === b ? Math.max(start, a - (was.length - now.length)) : start + now.length,
      );
    } else if (e.key === 'Enter' && !e.shiftKey && plain) {
      if (edit(newLine(value, a, b))) e.preventDefault();
    } else if (e.key === 'Backspace' && plain) {
      if (ours.has(value.length - a) && edit(unpair(value, a, b))) e.preventDefault();
    } else if (e.altKey && !e.ctrlKey && !e.metaKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
      e.preventDefault();
      change(moveLines, e.key === 'ArrowUp' ? -1 : 1, e.shiftKey);
    } else if (e.key.length === 1 && !e.metaKey && (!e.ctrlKey || e.altKey)) {
      // AltGr types brackets on many keyboards
      const x = pair(value, a, b, e.key, ours.has(value.length - a));
      if (x) {
        e.preventDefault();
        if (x.closed) ours.add(value.length - a + 1);
        else if (!x.text) ours.delete(value.length - a);
        edit(x);
      }
    }
    if (e.key !== 'Shift') leaving = false;
  });
  dress();
  return {
    root,
    tools: [seek, wraps, more],
    keys,
    get value() {
      return full;
    },
    /** Other text. keep: undo can go back to what was here. What's folded stays so, unless the change is in it. */
    set(t, keep = false, called = name) {
      if (called !== name) {
        name = called;
        runs = [];
      }
      if (t === full) {
        if (!runs.length) read();
        return;
      }
      setting = true;
      ours.clear();
      const at = text.scrollTop;
      if (marks.clash(t)) {
        text.value = t;
        marks.forget();
      } else {
        const x = differ(full, t),
          view = marks.open(text.value, (from, to) => from <= x.to && to >= x.from),
          { folds: left } = marks.read(view),
          [a, z] = [toField(left, x.from), toField(left, x.to)];
        if (keep && root.isConnected && !root.closest('[hidden]')) {
          // Only the part that differs is typed over. Chrome adds a line when text ending in one replaces everything.
          become(view);
          own = true;
          text.focus({ preventScroll: true });
          text.setSelectionRange(a, z);
          type(x.text);
          text.setSelectionRange(a, a);
          own = false;
        }
        if (marks.read(text.value).full !== t) text.value = view.slice(0, a) + x.text + view.slice(z);
      }
      setting = false;
      marked = 0;
      text.scrollTop = at;
      read();
    },
    /** Show a line and mark it, as the one with the problem. */
    goTo(n, focus = true) {
      const line = Math.max(1, Math.min(lines.length, n)),
        at = starts[line - 1];
      marked = line;
      openTo(at);
      if (focus) {
        measure();
        text.focus({ preventScroll: true });
        const to = toField(folds, at);
        text.setSelectionRange(to, to);
        text.scrollTop = rowOf(rowAt(to)) * high() - text.clientHeight / 3;
        text.scrollLeft = 0;
      }
      drawSoon();
    },
    /** Bring a line near the top, without marking it. */
    show(n) {
      const at = starts[Math.max(0, Math.min(lines.length, n) - 1)];
      openTo(at);
      draw();
      measure();
      text.scrollTop = rowOf(Math.max(0, rowAt(toField(folds, at)) - 2)) * high();
      text.scrollLeft = 0;
      drawSoon();
    },
    unmark() {
      marked = 0;
      drawSoon();
    },
    /** Mark what was added to a chat: [[from, to]]. */
    ask(list) {
      asked = list;
      drawSoon();
    },
    /** Let go of what's selected. */
    letGo() {
      const at = text.selectionEnd;
      text.setSelectionRange(at, at);
      caretSoon();
    },
    focus: () => startIn(text, root),
  };
}
