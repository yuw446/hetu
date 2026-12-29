// The blocks of a Semantic card's answer: its tables, lists, pieces of code and sections, each by a name, so that one can be plugged into another
// card or taken out by itself. The answer stays Markdown; the blocks are read out of it. No page in here, only the rules: the server uses them too.
import { BLOCK, LI, cells, indent, tableAt } from '../notes/markdown.js';
import { MAX_BLOCK_NAME, portFor } from '../cords/block-ports.js';

export const MOST_BLOCKS = 40; // in one answer: the rest can't be taken out by themselves
// Reading stops there. An answer can be 400,000 characters long, and while the server reads one it does nothing else.
const MOST_HEADS = 200,
  MOST_FOUND = 200,
  LONGEST_HEAD = 300; // characters of a heading's line that are read
/** The icon of each kind. */
export const MARKS = { table: 'table', list: 'bullets', code: 'code', section: 'text' };
const WORDS = { table: 'Table', list: 'List', code: 'Code' };

/** What a heading says, on one line and without its Markdown, for a name that also goes to an AI: no quotes and no brackets in it. */
export const plainName = (text) =>
  String(text)
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/[*`~[\]{}<>|"“”„«»\\]/g, '')
    .replace(/(^|\s)_+|_+(?=\s|$)/g, '$1')
    .replace(/[\p{Cc}\p{Cf}\s]+/gu, ' ')
    .replace(/\s*[:：]\s*$/, '')
    .trim()
    .slice(0, MAX_BLOCK_NAME)
    .trim();
/** A line that stands as a heading: one with #, or a short one that's all bold, which small models write instead. { level, text } or null. */
export function headingIn(whole, before, after) {
  const line = whole.length > LONGEST_HEAD ? whole.slice(0, LONGEST_HEAD) : whole;
  const h = /^(#{1,6})\s+(.*?)(?:\s#+)?\s*$/.exec(line);
  if (h) return { level: h[1].length, text: h[2] };
  const b = !before?.trim() && !after?.trim() && /^\s{0,3}(\*\*|__)([^*_].{0,80}?)\1\s*[:：]?\s*$/.exec(line);
  return b && !b[2].includes(b[1]) ? { level: 7, text: b[2] } : null;
}
/** The line after the list that starts at line i, as markdown.js draws it: its items, what's set in under them, and lines between two of them. */
function afterList(lines, i) {
  const own = indent(lines[i]),
    numbered = /\d/.test(lines[i].match(LI)[2]);
  let next = i + 1;
  while (next < lines.length) {
    let k = next;
    while (k < lines.length && !lines[k].trim()) k++;
    const m = lines[k]?.match(LI),
      deep = lines[k] ? indent(lines[k]) : 0;
    if (
      m
        ? deep >= own + 2 || (deep >= own && /\d/.test(m[2]) === numbered)
        : k === next && deep >= own + 2 && !BLOCK.test(lines[k])
    )
      next = k + 1;
    else break;
  }
  return next;
}

/**
 * The blocks of an answer, in its order: [{ name, kind, port, under, from, to, text }]. kind: table, list, code or section. under: the heading over it, ''
 * without one. from, to: its lines. text: its Markdown. A section is a heading with all that's under it. It isn't one of them when it's the whole answer,
 * or holds one other block and no words: then that block stands for it.
 */
export function blocksIn(answer) {
  const lines = String(answer || '')
      .replace(/\r\n?/g, '\n')
      .split('\n'),
    found = [],
    heads = []; // { level, text, from, words: lines of its own that aren't in a block }
  let head = null;
  const add = (kind, from, to) => found.push({ kind, from, to, under: head?.text || '' });
  let i = 0;
  while (i < lines.length && heads.length < MOST_HEADS && found.length < MOST_FOUND) {
    const line = lines[i],
      from = i;
    if (!line.trim() || /^\s*<!--[\s\S]*-->\s*$/.test(line)) {
      i++;
      continue;
    }
    const fence = line.match(/^\s{0,3}(`{3,}|~{3,})/);
    if (fence) {
      i++;
      while (i < lines.length && !lines[i].trim().startsWith(fence[1])) i++;
      add('code', from, Math.min(lines.length, ++i));
      continue;
    }
    const h = headingIn(line, lines[i - 1], lines[i + 1]);
    if (h) {
      head = { level: h.level, text: plainName(h.text), from, words: 0 };
      heads.push(head);
      i++;
      continue;
    }
    if (!/^\s{0,3}([-*_])(\s*\1){2,}\s*$/.test(line)) {
      if (LI.test(line)) {
        i = afterList(lines, i);
        add('list', from, i);
        continue;
      }
      if (tableAt(lines, i)) {
        i += 2;
        while (i < lines.length && lines[i].trim() && lines[i].includes('|')) i++;
        add('table', from, i);
        continue;
      }
      if (head) head.words++;
    }
    i++;
  }
  const end = lines.findLastIndex((l, n) => n < i && l.trim()) + 1,
    start = lines.findIndex((l) => l.trim());
  heads.forEach((h, n) => {
    const next = heads.slice(n + 1).find((x) => x.level <= h.level),
      to = next ? next.from : end,
      inside = found.filter((b) => b.kind !== 'section' && b.from > h.from && b.to <= to),
      parts = heads.filter((x) => x.from > h.from && x.from < to);
    if (!h.text || (h.from === start && to === end)) return;
    if (!parts.length && !h.words && inside.length < 2) return;
    found.push({ kind: 'section', from: h.from, to, under: h.text });
  });
  const taken = new Set(),
    seen = new Map();
  return found
    .toSorted((a, b) => a.from - b.from || b.to - a.to)
    .slice(0, MOST_BLOCKS)
    .flatMap((b) => {
      const said = b.kind === 'section' ? '' : WORDS[b.kind].toLowerCase(),
        base = !said ? b.under : b.under ? `${b.under}, ${said}` : WORDS[b.kind],
        n = (seen.get(base.toLowerCase()) || 0) + 1;
      seen.set(base.toLowerCase(), n);
      const name = n > 1 ? `${base} ${n}` : base,
        port = portFor(name);
      if (taken.has(port)) return []; // two that only differ in a mark or a capital: the first has the name
      taken.add(port);
      const own = lines.slice(b.from, b.to);
      while (own.length && !own.at(-1).trim()) own.pop();
      return [
        { name, kind: b.kind, port, under: b.under, from: b.from, to: b.from + own.length, text: own.join('\n') },
      ];
    });
}
/** A table's cells: { head, rows }, or null when the block is none. */
export function cellsOf(text) {
  const lines = String(text).split('\n');
  if (lines.length < 2 || !tableAt(lines, 0)) return null;
  const head = cells(lines[0]).map(plainCell);
  return { head, rows: lines.slice(2).map((l) => head.map((_, i) => plainCell(cells(l)[i] ?? ''))) };
}
/** What's in a cell, as words: a link keeps its address, and the marks for bold and code go. */
const plainCell = (text) =>
  text
    .replace(/(\*\*|__|~~|`)(.+?)\1/g, '$2')
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/\[([^\]]+)\]\((https?:[^)\s]+)\)/g, '$1 ($2)')
    .trim();
