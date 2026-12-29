// A small Markdown renderer for notes on the desk, building DOM nodes (never HTML strings), so nothing in a note can
// run or load. Covers what notes use: headings, paragraphs, lists and task lists, quotes, code, tables, rules, **bold**,
// *italic*, `code`, ~~struck~~, [links](https://…) and [[Another note]]. Raw HTML shows as text.
// JSON, as a code block or on its own, is laid out on lines of its own.

export const SAFE_URL = /^(https?:|mailto:)/i;
const LONG = 20000; // characters in one line before it shows as plain text
const WIDE = 40; // columns in a table
const DEEP = 16; // quotes inside quotes before the rest shows as plain text

// A file kept with the notes (Hetu's pieces, src/cards/files.js): ![a picture](/desk/files/<id>/<name>#1600x1200), and anything
// else without the !. After the # is what's known of it, so its room is kept while it comes: a picture's or video's size, how
// many seconds it lasts, or a plain file's bytes.
export const FILE_URL = /^\/desk\/files\/[0-9a-f]{16}\/([^/#?\s]{1,400})(?:#[\dx,]{1,40})?$/;
/** A file the way it's written in a note. */
export const fileMark = ({ name, href, shown }) => `${shown ? '!' : ''}[${name.replace(/[[\]\\]/g, '\\$&')}](${href})`;

const RE =
  /\\([!-/:-@[-`{-~])|(?<!`)(`{1,8})(?!`)([^\n]*?[^`\n])\2(?!`)|\[\[([^\]\n]{1,300})\]\]|!?\[((?:\\.|[^\]\n\\]){1,300})\]\(((?:[^()\s]|\([^()\s]*\))+)\)|\*\*\*((?:\\.|[^*\n\\])+)\*\*\*|\*\*((?:\\.|[^*\n\\])+)\*\*|(?<!\w)__((?:\\.|[^_\n\\])+)__(?!\w)|~~((?:\\.|[^~\n\\])+)~~|\*(?!\s)((?:\\.|[^*\n\\])+)(?<!\s)\*|(?<!\w)_(?!\s)((?:\\.|[^_\n\\])+)(?<!\s)_(?!\w)|(https?:\/\/[^\s<>()]+[^\s<>().,;:!?'"])/g;
/** Inline text to parts: a string, or { is: 'code' | 'wiki' | 'link' | 'strong' | 'em' | 's', text or kids, href }, or
 *  { is: 'file', name, href, shown }: shown, when it's a picture. */
export function parts(text) {
  // A very long line shows as it is, so no note can stall the desk.
  if (text.length > LONG) return [text];
  const out = [],
    put = (s) => {
      if (!s) return;
      if (typeof out.at(-1) === 'string') out[out.length - 1] += s;
      else out.push(s);
    };
  let at = 0;
  for (const m of text.matchAll(RE)) {
    put(text.slice(at, m.index));
    at = m.index + m[0].length;
    if (m[1])
      put(m[1]); // \* is a star and nothing more
    else if (m[2]) out.push({ is: 'code', text: m[3] });
    else if (m[4]) out.push({ is: 'wiki', text: m[4].trim() });
    else if (m[5] && FILE_URL.test(m[6]))
      out.push({ is: 'file', name: m[5].replace(/\\(.)/g, '$1'), href: m[6], shown: m[0][0] === '!' });
    else if (m[5]) {
      const bang = m[0][0] === '!';
      if (bang) put('!');
      out.push({ is: 'link', href: m[6], kids: parts(m[5]), raw: m[0].slice(bang ? 1 : 0) });
    } else if (m[7]) out.push({ is: 'strong', kids: [{ is: 'em', kids: parts(m[7]) }] });
    else if (m[8] || m[9]) out.push({ is: 'strong', kids: parts(m[8] || m[9]) });
    else if (m[10]) out.push({ is: 's', kids: parts(m[10]) });
    else if (m[11] || m[12]) out.push({ is: 'em', kids: parts(m[11] || m[12]) });
    else out.push({ is: 'link', href: m[13], kids: [m[13]] });
  }
  put(text.slice(at));
  return out;
}
/** The same, by its places in the text, for a field that draws what's written as it is: [{ is, from, to, a, b }], where what's from a to b is the words and
 *  the rest is the signs that make it so. href: where a link leads, or what a [[…]] names. What's inside one comes after it. */
export function spans(text, by = 0) {
  if (text.length > LONG) return [];
  const out = [];
  for (const m of text.matchAll(RE)) {
    const from = by + m.index,
      to = from + m[0].length,
      add = (is, open, close, deeper = true, href = '') => {
        const a = from + open,
          b = to - close;
        out.push({ is, from, to, a, b, ...(href ? { href } : {}) });
        if (deeper) out.push(...spans(text.slice(a - by, b - by), a));
      };
    if (m[1]) add('plain', 1, 0, false);
    else if (m[2]) add('code', m[2].length, m[2].length, false);
    else if (m[4]) add('wiki', 2, 2, false, m[4].trim());
    else if (m[5]) {
      const open = m[0][0] === '!' ? 2 : 1;
      if (SAFE_URL.test(m[6]) || FILE_URL.test(m[6])) add('link', open, m[0].length - open - m[5].length, true, m[6]);
    } else if (m[7]) {
      add('strong', 3, 3, false);
      add('em', 3, 3);
    } else if (m[8] || m[9]) add('strong', 2, 2);
    else if (m[10]) add('s', 2, 2);
    else if (m[11] || m[12]) add('em', 1, 1);
    else add('link', 0, 0, false, m[13]);
  }
  return out;
}
/** Inline text to nodes. onWiki(title) makes a [[link]]'s node, or it shows as plain text. onFile({ name, href, shown }) makes
 *  a file's, or it's a link. */
export function inline(text, opts = {}) {
  return nodes(parts(text), opts);
}
const nodes = (list, { onWiki, onFile, onBlock } = {}) =>
  list.map((x) => {
    if (typeof x === 'string') return document.createTextNode(x);
    if (x.is === 'wiki') return onWiki ? onWiki(x.text) : document.createTextNode(x.text);
    if (x.is === 'file') return onFile ? onFile(x) : away(x.href, [x.name]);
    if (x.is === 'link')
      return onBlock && !SAFE_URL.test(x.href)
        ? document.createTextNode(x.raw)
        : link(x.href, nodes(x.kids, { onWiki, onFile, onBlock })); // to be written in: nothing left out
    const n = document.createElement(x.is);
    if (x.is === 'code') n.textContent = x.text;
    else n.append(...nodes(x.kids, { onWiki, onFile, onBlock }));
    return n;
  });
function link(href, kids) {
  if (!SAFE_URL.test(href)) {
    const s = document.createElement('span');
    s.append(...kids);
    return s;
  }
  return away(href, kids);
}
function away(href, kids) {
  const a = document.createElement('a');
  a.href = href;
  a.target = '_blank';
  a.rel = 'noopener noreferrer';
  a.append(...kids);
  return a;
}

/** JSON on one line, laid out; anything else as it is. Numbers stay as they were written, so it's laid out by hand and only checked by parsing. */
function tidy(text) {
  const t = text.trim();
  if (!/^[[{]/.test(t) || t.includes('\n') || t.length > LONG) return text;
  try {
    JSON.parse(t);
  } catch {
    return text;
  }
  let out = '',
    deep = 0;
  const line = () => `\n${'  '.repeat(Math.min(deep, DEEP))}`;
  for (const [x] of t.matchAll(/"(?:[^"\\]|\\.)*"|\[\s*\]|\{\s*\}|[[\]{},:]|[^\s[\]{},:"]+/g)) {
    if (x === '{' || x === '[') {
      deep++;
      out += x + line();
    } else if (x === '}' || x === ']') {
      deep--;
      out += line() + x;
    } else if (x === ',') out += x + line();
    else if (x === ':') out += ': ';
    else out += x.replace(/^([[{])\s+/, '$1');
  }
  return out;
}
/** A table row's cells: split at each |, but not at \|. */
export const cells = (line) => {
  const out = [''];
  for (const [x] of line
    .trim()
    .replace(/^\|/, '')
    .matchAll(/\\\||\||[^\\|]+|\\/g)) {
    if (x === '|') out.push('');
    else out[out.length - 1] += x === '\\|' ? '|' : x;
  }
  if (out.length > 1 && !out.at(-1).trim()) out.pop();
  return out.map((c) => c.trim());
};
/** Whether a table starts here: a row with a | in it, over a line of dashes with as many cells. */
export function tableAt(lines, i) {
  if (
    !lines[i].includes('|') ||
    lines[i].length > LONG ||
    !/^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/.test((lines[i + 1] || '').slice(0, 1000))
  )
    return null;
  const head = cells(lines[i]),
    rule = cells(lines[i + 1]);
  return head.length === rule.length && head.length <= WIDE
    ? { head, side: rule.map((c) => (/^:.*:$/.test(c) ? 'center' : c.endsWith(':') ? 'end' : '')) }
    : null;
}

export const LI = /^(\s*)([-*+]|\d{1,9}[.)])(?:\s+(.*)|)$/;
export const BLOCK = /^(#{1,6}\s|\s*>|\s*([-*+]|\d+[.)])\s|\s{0,3}(`{3,}|~{3,}))/;
export const indent = (line) => line.match(/^\s*/)[0].replace(/\t/g, '    ').length;
/** The list that starts at line i, with the lists inside it: { list, next }, next being the line after it. */
function listAt(lines, i, opts, deep = 0) {
  const own = indent(lines[i]),
    numbered = /\d/.test(lines[i].match(LI)[2]),
    first = parseInt(lines[i].match(LI)[2], 10);
  const list = document.createElement(numbered ? 'ol' : 'ul');
  if (numbered && first !== 1) list.start = first;
  let item = null,
    says = null; // says: where the item's own text goes, a paragraph when it's to be written in
  while (i < lines.length) {
    let k = i;
    while (k < lines.length && !lines[k].trim()) k++; // an empty line between two items
    const line = lines[k],
      m = line?.match(LI),
      in_ = m && indent(line);
    if (m && item && in_ >= own + 2 && deep < DEEP) {
      const l = listAt(lines, k, opts, deep + 1);
      item.append(l.list);
      i = l.next;
      continue;
    }
    if (m && (in_ >= own || !item) && /\d/.test(m[2]) === numbered) {
      const rest = m[3] ?? '',
        task = rest.match(/^\[([ xX])\](?:\s+(.*)|)$/);
      item = document.createElement('li');
      says = opts.onBlock ? document.createElement('p') : item;
      if (task) {
        const box = document.createElement('input');
        box.type = 'checkbox';
        box.disabled = true;
        box.ariaLabel = task[2] || 'To do';
        box.checked = task[1] !== ' ';
        item.className = 'task';
        item.append(box);
      }
      says.append(...inline(task ? (task[2] ?? '') : rest, opts));
      if (says !== item) item.append(says);
      list.append(item);
      i = k + 1;
      continue;
    }
    // A line under an item, set in like its text, goes on with it.
    if (
      item &&
      k === i &&
      line &&
      !m &&
      !item.querySelector?.('ul, ol') &&
      indent(line) >= own + 2 &&
      !BLOCK.test(line)
    ) {
      const more = [document.createElement('br'), ...inline(line.trim(), opts)];
      says.append(...more);
      i++;
      continue;
    }
    break;
  }
  return { list, next: i };
}

/** A note's Markdown to a fragment of block nodes. opts.onBlock(node, from, to): called with each outer block and its lines, which are drawn to be
 *  written in. opts.onPlace(node, from, to): the same, for those that are only read. */
export function render(md, opts = {}) {
  const frag = document.createDocumentFragment();
  const lines = String(md || '')
    .replace(/\r\n?/g, '\n')
    .split('\n');
  const el = (tag, kids = []) => {
    const n = document.createElement(tag);
    n.append(...kids);
    return n;
  };
  if (!opts.depth) {
    const whole = lines.join('\n').trim(),
      laid = tidy(whole);
    if (laid !== whole && !opts.onBlock) {
      const c = document.createElement('code');
      c.textContent = laid;
      frag.append(el('pre', [c]));
      return frag;
    }
  }
  let i = 0,
    at = 0;
  const put = (node, next = i) => {
    i = next;
    frag.append(node);
    if (!opts.depth) {
      opts.onBlock?.(node, at, i);
      opts.onPlace?.(node, at, i);
    }
  };
  while (i < lines.length) {
    const line = lines[i];
    at = i;
    if (!line.trim()) {
      i++;
      continue;
    }
    // Hidden date lines and other HTML comments on a line of their own.
    if (/^\s*<!--[\s\S]*-->\s*$/.test(line)) {
      i++;
      continue;
    }
    const fence = line.match(/^\s{0,3}(`{3,}|~{3,})/);
    if (fence) {
      const code = [];
      i++;
      while (i < lines.length && !lines[i].trim().startsWith(fence[1])) code.push(lines[i++]);
      i++;
      const c = document.createElement('code'),
        pre = el('pre', [c]),
        lang = line.slice(line.indexOf(fence[1]) + fence[1].length).trim();
      c.textContent = opts.onBlock ? code.join('\n') : tidy(code.join('\n'));
      if (lang && opts.onBlock) pre.dataset.lang = lang;
      put(pre);
      continue;
    }
    const h = line.match(/^(#{1,6})\s+(.*)$/);
    if (h) {
      const n = el(`h${Math.min(6, h[1].length + 1)}`, inline(h[2].replace(/\s#+\s*$/, ''), opts));
      if (opts.onBlock) n.dataset.level = h[1].length;
      put(n, i + 1);
      continue;
    }
    if (/^\s{0,3}([-*_])(\s*\1){2,}\s*$/.test(line)) {
      put(el('hr'), i + 1);
      continue;
    }
    if (/^\s*>/.test(line)) {
      const q = [];
      while (i < lines.length && /^\s*>/.test(lines[i])) q.push(lines[i++].replace(/^\s*>\s?/, ''));
      const depth = (opts.depth || 0) + 1;
      if (depth > DEEP) {
        const p = el('p');
        p.textContent = q.join('\n');
        put(el('blockquote', [p]));
        continue;
      }
      put(el('blockquote', [render(q.join('\n'), { ...opts, depth })]));
      continue;
    }
    if (LI.test(line)) {
      const l = listAt(lines, i, opts);
      put(l.list, l.next);
      continue;
    }
    const t = tableAt(lines, i);
    if (t) {
      const row = (tag, kids) =>
        el(
          'tr',
          t.side.map((side, k) => {
            const c = el(tag, inline(kids[k] || '', opts));
            if (side) c.className = side;
            return c;
          }),
        );
      const body = [];
      i += 2;
      while (i < lines.length && lines[i].trim() && lines[i].includes('|')) body.push(row('td', cells(lines[i++])));
      const box = el('div', [el('table', [el('thead', [row('th', t.head)]), el('tbody', body)])]);
      box.className = 'table';
      box.tabIndex = 0;
      put(box);
      continue;
    }
    const para = [];
    while (i < lines.length && lines[i].trim() && !(para.length && tableAt(lines, i)) && !BLOCK.test(lines[i]))
      para.push(lines[i++]);
    if (!para.length) {
      para.push(lines[i++]);
    }
    const p = el('p');
    para.forEach((t, k) => {
      if (k) p.append(document.createElement('br'));
      p.append(...inline(t, opts));
    });
    put(p);
  }
  return frag;
}
