// What the code field does with the text (code.js draws it and types what these answer): finding, brackets, comments and moving
// lines. An edit is { from, to, text, a, b }: put text in place of from…to, then select a…b. null: nothing to do.

const PAIRS = { '(': ')', '[': ']', '{': '}', '"': '"', "'": "'", '`': '`' },
  OPENS = '([{',
  CLOSES = ')]}';
export const MOST_FOUND = 5000;

/** The places a text is at: [[from, to]]. any: capitals count for nothing. */
export function find(code, what, { exact = false } = {}) {
  if (!what) return [];
  const out = [];
  for (const m of code.matchAll(new RegExp(what.replace(/[\\^$.*+?()[\]{}|/]/g, '\\$&'), exact ? 'gu' : 'giu'))) {
    out.push([m.index, m.index + m[0].length]);
    if (out.length === MOST_FOUND) break;
  }
  return out;
}
/** The one to show first: at or after a place, or else from the top again. */
export const nextFound = (found, at) => {
  const i = found.findIndex(([from]) => from >= at);
  return i < 0 ? 0 : i;
};
/** Put a text in place of those found, as one edit. */
export function replaceFound(code, found, by) {
  if (!found.length) return null;
  const from = found[0][0],
    to = found.at(-1)[1];
  let text = '',
    at = from;
  for (const [x, y] of found) {
    text += code.slice(at, x) + by;
    at = y;
  }
  return { from, to, text, a: from + text.length, b: from + text.length };
}

/** Where the line of a place starts. (Counted on the text before it: lastIndexOf(…, -1) would look at the first letter.) */
export const lineStart = (code, at) => code.slice(0, at).lastIndexOf('\n') + 1;
/** The whole lines that a selection touches. One that ends at the start of a line doesn't touch that line. */
function linesOf(code, a, b) {
  const from = lineStart(code, a),
    end = code.indexOf('\n', b > a && code[b - 1] === '\n' ? b - 1 : b);
  return { from, to: end < 0 ? code.length : end };
}
/** The language at a place: 'js', 'css' or 'html'. */
export function langAt(code, at) {
  if (!/^\s*</.test(code)) return 'js';
  const before = code.slice(0, at),
    open = [...before.matchAll(/<(script|style)\b[^>]*>|<\/(script|style)/gi)].at(-1);
  return open?.[1] ? (open[1].toLowerCase() === 'style' ? 'css' : 'js') : 'html';
}
/** Make comments of the lines selected, or code again when they all are. */
export function comment(code, a, b) {
  const { from, to } = linesOf(code, a, b),
    was = code.slice(from, to).split('\n'),
    full = was.filter((l) => l.trim());
  if (!full.length) return null;
  const [open, close] = { js: ['//', ''], css: ['/*', '*/'], html: ['<!--', '-->'] }[langAt(code, from)];
  const off = full.every((l) => l.trim().startsWith(open) && l.trimEnd().endsWith(close)),
    side = Math.min(...full.map((l) => /^\s*/.exec(l)[0].length));
  if (!off && close && full.some((l) => l.includes(close))) return null; // a comment can't hold another
  const text = was
    .map((l) => {
      if (!l.trim()) return l;
      if (!off) return `${l.slice(0, side)}${open} ${l.slice(side)}${close && ` ${close}`}`;
      const at = l.indexOf(open),
        rest = l.slice(at + open.length).replace(/^ /, '');
      return l.slice(0, at) + (close ? rest.trimEnd().slice(0, -close.length).replace(/ $/, '') : rest);
    })
    .join('\n');
  if (a !== b) return { from, to, text, a: from, b: from + text.length };
  const at = Math.max(
    from,
    Math.min(from + text.length, a + (off ? -1 : 1) * (open.length + 1) * (a - from >= side ? 1 : 0)),
  );
  return { from, to, text, a: at, b: at };
}
/** Move the lines selected up (-1) or down (1), past the one there. copy: leave them, and put the same there. */
export function moveLines(code, a, b, way, copy = false) {
  const { from, to } = linesOf(code, a, b),
    mine = code.slice(from, to);
  if (copy) {
    const by = way > 0 ? mine.length + 1 : 0;
    return { from: to, to, text: `\n${mine}`, a: a + by, b: b + by };
  }
  if (way < 0) {
    if (!from) return null;
    const up = lineStart(code, from - 1),
      by = up - from;
    return { from: up, to, text: `${mine}\n${code.slice(up, from - 1)}`, a: a + by, b: Math.min(b, to) + by };
  }
  if (to >= code.length) return null;
  const next = code.indexOf('\n', to + 1),
    end = next < 0 ? code.length : next,
    by = end - to;
  return { from, to: end, text: `${code.slice(to + 1, end)}\n${mine}`, a: a + by, b: Math.min(b, to) + by };
}
/**
 * What a key that opens or closes something does: puts its other half after it, goes round what's selected, or steps over the
 * half that was put there (ours: whether that one was). closed: the edit put one there.
 */
export function pair(code, a, b, key, ours) {
  const close = PAIRS[key];
  if (a === b && ours && code[a] === key && (CLOSES.includes(key) || close === key))
    return { from: a, to: a, text: '', a: a + 1, b: a + 1 };
  if (!close) return null;
  if (a !== b) return { from: a, to: b, text: key + code.slice(a, b) + close, a: a + 1, b: b + 1 };
  const next = code[a] ?? '\n',
    quote = close === key;
  if (!/[\s)\]},;:<>]/.test(next) || (quote && /[\w"'`\\]/.test(code[a - 1] ?? ''))) return null;
  return { from: a, to: a, text: key + close, a: a + 1, b: a + 1, closed: true };
}
/** Backspace between two halves takes both. */
export const unpair = (code, a, b) =>
  a === b && a && PAIRS[code[a - 1]] && PAIRS[code[a - 1]] === code[a]
    ? { from: a - 1, to: a + 1, text: '', a: a - 1, b: a - 1 }
    : null;
/** A new line, as far in as the one before, and further after an opening bracket. */
export function newLine(code, a, b) {
  const before = code.slice(lineStart(code, a), a),
    side = /^[ \t]*/.exec(before)[0],
    last = /([{([])[ \t]*$/.exec(before)?.[1];
  if (!side && !last) return null;
  const text = `\n${side}${last ? '  ' : ''}`,
    rest = last && code[b] === PAIRS[last] ? `\n${side}` : '';
  return { from: a, to: b, text: text + rest, a: a + text.length, b: a + text.length };
}

/** The bracket beside a place and the one it belongs to: [from, to], or null. runs: the code in colours; those in words and comments don't count. */
export function matching(runs, at) {
  const all = [];
  let n = 0;
  for (const [kind, text] of runs) {
    if (!kind)
      for (let i = 0; i < text.length; i++)
        if (OPENS.includes(text[i]) || CLOSES.includes(text[i])) all.push([n + i, text[i]]);
    n += text.length;
  }
  const here = [at - 1, at].map((p) => all.findIndex(([x]) => x === p)).find((i) => i >= 0);
  if (here === undefined) return null;
  const way = OPENS.includes(all[here][1]) ? 1 : -1,
    [mine, other] = way > 0 ? [OPENS, CLOSES] : [CLOSES, OPENS],
    waits = [];
  for (let i = here; i >= 0 && i < all.length; i += way) {
    const c = all[i][1];
    if (mine.includes(c)) waits.push(other[mine.indexOf(c)]);
    else if (waits.pop() !== c) return null;
    else if (!waits.length) return [all[here][0], all[i][0]];
  }
  return null;
}
