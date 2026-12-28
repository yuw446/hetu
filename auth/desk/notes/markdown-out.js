// The other way round from markdown.js: what's in the writing box, back to Markdown. A block nobody touched is saved as
// it was written, to the letter, so opening a note and changing a word changes that one block and nothing else.
// Blocks come as plain objects, the way the editor describes them: { type, attrs, content, marks, text }.
import { SAFE_URL, fileMark, parts } from './markdown.js';

const MARKS = ['link', 'bold', 'italic', 'strike', 'code'];
const RULE = /^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/;
const has = (seg, type) => seg?.marks.some((m) => m.type === type);
const sameLink = (a, b) =>
  a?.marks.find((m) => m.type === 'link')?.attrs.href === b?.marks.find((m) => m.type === 'link')?.attrs.href;

const ORDER = { link: 0, bold: 1, italic: 2, strike: 3, code: 4 };

/** One line of text with its marks, as Markdown. careful: with a \ before every character that could mean something. slant:
 *  the sign for italics, which otherwise goes by what's beside it. apart: each stretch with marks of its own by itself. */
function write(segs, { careful = false, slant = '', apart = false } = {}) {
  const out = [];
  const text = (s) => (careful ? s.replace(/[\\`*_~[\]]/g, '\\$&') : s);
  const go = (list, types) => {
    for (let i = 0; i < list.length;) {
      const type = types.find((t) => has(list[i], t));
      if (!type) {
        out.push(
          list[i].as ??
            (/^\[(?!\[)/.test(list[i + 1]?.as || '') ? text(list[i].text).replace(/!$/, '\\!') : text(list[i].text)),
        ); /* a ! before a file would make it a picture */
        i++;
        continue;
      }
      let k = i + 1;
      while (k < list.length && has(list[k], type) && (type !== 'link' || sameLink(list[k], list[i]))) k++;
      const inside = list.slice(i, k),
        rest = types.filter((t) => t !== type),
        whole = inside.map((s) => s.text ?? '').join('');
      if (type === 'code') {
        const n = Math.max(0, ...[...whole.matchAll(/`+/g)].map((m) => m[0].length)) === 1 ? '``' : '`';
        out.push(n, whole, n);
      } else if (type === 'link') {
        const href = inside[0].marks.find((m) => m.type === 'link').attrs.href;
        if (whole === href && inside.length === 1 && /^https?:/.test(href)) out.push(href);
        else {
          out.push('[');
          go(inside, rest);
          out.push(
            `](${/^(?:[^()\s]|\([^()\s]*\))+$/.test(href) ? href : href.replace(/[()\s]/g, (c) => `%${c.charCodeAt(0).toString(16)}`)})`,
          );
        }
      } else {
        // **bold** ends where its last word does: a space at either end goes outside.
        const lead = whole.match(/^\s*/)[0],
          tail = whole.trim() ? whole.match(/\s*$/)[0] : '';
        const word = (c) => /\w/.test(c || ''),
          before = out.join('').at(-1),
          after = list[k]?.text?.[0];
        const sign =
          type === 'bold' ? '**' : type === 'strike' ? '~~' : slant ? slant : word(before) || word(after) ? '*' : '_';
        if (!whole.trim() && !inside.some((s) => s.as)) {
          go(inside, rest);
          i = k;
          continue;
        }
        const cut = inside.map((s) => ({ ...s }));
        for (let n = lead.length, j = 0; n > 0 && j < cut.length; j++) {
          const t = Math.min(n, cut[j].text?.length ?? 0);
          cut[j].text = cut[j].text?.slice(t);
          n -= t;
        }
        for (let n = tail.length, j = cut.length - 1; n > 0 && j >= 0; j--) {
          const l = cut[j].text?.length ?? 0,
            t = Math.min(n, l);
          cut[j].text = cut[j].text?.slice(0, l - t);
          n -= t;
        }
        out.push(lead, sign);
        go(
          cut.filter((s) => s.as || s.text),
          rest,
        );
        out.push(sign, tail);
      }
      i = k;
    }
  };
  if (apart) for (const s of segs) go([s], MARKS);
  else go(segs, MARKS);
  return out.join('');
}
/** A block's inline content as lines of { text, marks }, and { as, marks } for what's one thing: a [[note]], a file. */
function linesOf(content = []) {
  const lines = [[]];
  for (const n of content) {
    if (n.type === 'hardBreak') lines.push([]);
    else if (n.type === 'wiki') lines.at(-1).push({ as: `[[${n.attrs.title}]]`, marks: n.marks || [] });
    else if (n.type === 'file') lines.at(-1).push({ as: fileMark(n.attrs), marks: n.marks || [] });
    else if (n.type === 'text')
      n.text.split('\n').forEach((text, i) => {
        if (i) lines.push([]);
        if (text)
          lines.at(-1).push({ text, marks: [...(n.marks || [])].sort((a, b) => ORDER[a.type] - ORDER[b.type]) });
      });
  }
  return lines;
}
const WAYS = [{}, { careful: true }].flatMap((x) => [
  x,
  { ...x, slant: '*' },
  { ...x, slant: '_' },
  { ...x, apart: true },
  { ...x, apart: true, slant: '*' },
]);
/** A line the plainest way that reads back as it was. */
function line(segs) {
  const want = reading(segs);
  for (const way of WAYS) {
    const md = write(segs, way);
    if (reads(md) === want) return md;
  }
  return write(segs, { careful: true });
}
const marked = (on) => [...new Set(on)].sort().join();
/** Both as [character, its marks] pairs, spaces' marks left out, since **a **b and **a** b look the same. */
const reads = (md) => {
  const out = [];
  const walk = (list, on) => {
    for (const x of list) {
      if (typeof x === 'string') for (const c of x) out.push(c + (c.trim() ? marked(on) : ''));
      else if (x.is === 'wiki') out.push(`[[${x.text}]]`);
      else if (x.is === 'file') out.push(fileMark(x));
      else if (x.is === 'code') for (const c of x.text) out.push(c + (c.trim() ? marked([...on, 'code']) : ''));
      else if (x.is === 'link' && !SAFE_URL.test(x.href))
        for (const c of x.raw) out.push(c + (c.trim() ? marked(on) : ''));
      else
        walk(x.kids, [...on, x.is === 'link' ? `link ${x.href}` : { strong: 'bold', em: 'italic', s: 'strike' }[x.is]]);
    }
  };
  walk(parts(md), []);
  return out.join('\n');
};
const reading = (segs) =>
  segs
    .flatMap((s) =>
      s.as
        ? [s.as]
        : [...s.text].map(
            (c) =>
              c +
              (c.trim()
                ? s.marks
                    .map((m) => (m.type === 'link' ? `link ${m.attrs.href}` : m.type))
                    .sort()
                    .join()
                : ''),
          ),
    )
    .join('\n');

/** A line that would start a list, heading, quote, table or code block, though it's only text. */
const guard = (s) =>
  /^\s*\d+[.)](\s|$)/.test(s)
    ? s.replace(/[.)]/, '\\$&')
    : /^\s*(#{1,6}\s|>|[-*+](\s|$)|`{3,}|~{3,}|<!--.*-->\s*$)/.test(s) ||
        RULE.test(s) ||
        /^\s*([-*_])(\s*\1){2,}\s*$/.test(s)
      ? s.replace(/\S/, '\\$&')
      : s;
const text = (node) =>
  linesOf(node.content)
    .map((l) => guard(line(l)))
    .join('\n')
    .replace(/\n+$/, '');
const flat = (node) => linesOf(node.content).map(line).join(' ').trim();

function list(node) {
  const numbered = node.type === 'orderedList',
    start = node.attrs?.start ?? 1;
  return (node.content || [])
    .map((li, i) => {
      const mark = numbered ? `${start + i}. ` : '- ',
        done = li.attrs?.checked,
        pad = ' '.repeat(mark.length);
      const [first, ...rest] = (li.content || []).map((x) => (x.type === 'paragraph' ? text(x) : block(x)));
      return `${mark}${typeof done === 'boolean' ? `[${done ? 'x' : ' '}] ` : ''}${[first, ...rest]
        .filter((x, k) => !k || x)
        .join('\n')
        .replace(/\n/g, `\n${pad}`)}`;
    })
    .join('\n');
}
function table(node) {
  const rows = node.content.map((r) =>
    r.content.map((c) => ({
      text: (c.content || []).map(flat).join(' ').replace(/\|/g, '\\|'),
      align: c.attrs?.align,
    })),
  );
  const row = (cells) => `| ${cells.join(' | ')} |`;
  return [
    row(rows[0].map((c) => c.text)),
    row(rows[0].map((c) => ({ center: ':-:', right: '--:' })[c.align] || '---')),
    ...rows.slice(1).map((r) => row(r.map((c) => c.text))),
  ].join('\n');
}
/** One block as Markdown. */
export function block(node) {
  switch (node.type) {
    case 'heading':
      return `${'#'.repeat(node.attrs.level)} ${flat(node).replace(/(\s)(#+)$/, '$1\\$2')}`;
    case 'bulletList':
    case 'orderedList':
      return list(node);
    case 'blockquote':
      return blocks(node.content || [])
        .split('\n')
        .map((l) => (l ? `> ${l}` : '>'))
        .join('\n');
    case 'codeBlock': {
      const code = (node.content || []).map((t) => t.text).join(''),
        fence = '`'.repeat(Math.max(3, 1 + Math.max(0, ...[...code.matchAll(/`+/g)].map((m) => m[0].length))));
      return `${fence}${node.attrs?.language || ''}\n${code}\n${fence}`;
    }
    case 'horizontalRule':
      return '---';
    case 'table':
      return table(node);
    default:
      return text(node);
  }
}
/** Several blocks, one under the other. */
export const blocks = (list) =>
  list
    .map(block)
    .filter((s) => s.trim())
    .join('\n\n');

/** The whole note. was: { lead, blocks: [{ node, raw, after }] } as it was opened. now: the blocks now; one that's the same
 *  object as before is untouched. plain(node): a block as a plain object. */
export function whole(was, now, plain) {
  const at = new Map(was.blocks.map((b, i) => [b.node, i])),
    from = now.map((n) => at.get(n));
  // Between two untouched blocks, as many as there were: those are the same ones, changed.
  for (let i = 0; i < now.length;) {
    if (from[i] !== undefined) {
      i++;
      continue;
    }
    let k = i;
    while (k < now.length && from[k] === undefined) k++;
    const a = i ? from[i - 1] + 1 : 0,
      z = k < now.length ? from[k] : was.blocks.length;
    if (z - a === k - i) for (let j = i; j < k; j++) from[j] = a + j - i;
    i = k;
  }
  let out = '',
    last; // last: the block before, { i, kept, one }
  now.forEach((node, j) => {
    const i = from[j],
      b = was.blocks[i],
      kept = b?.node === node,
      md = kept ? b.raw : block(plain(node));
    if (!md.trim()) return;
    const gap = last && was.blocks[last.i]?.after;
    if (!last) out += i === 0 ? was.lead : hidden(was.lead);
    else if (last.i + 1 === i && (/\n[^\S\n]*\n/.test(gap) || (kept && last.kept))) out += gap;
    else out += `\n\n${hidden(gap)}`;
    out += md;
    last = { i, kept };
  });
  return (
    out +
    (last
      ? last.i === was.blocks.length - 1
        ? was.blocks[last.i].after
        : hidden(was.blocks[last.i]?.after)
      : was.lead)
  );
}
/** The lines of a gap that don't show: comments, such as the garden's dates. */
const hidden = (gap = '') => {
  const kept = gap.split('\n').filter((l) => l.trim());
  return kept.length ? `${kept.join('\n')}\n\n` : '';
};
