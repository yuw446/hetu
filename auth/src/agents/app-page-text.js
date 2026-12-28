// A page of a connected app as Hetu's own Markdown, for the card that shows it (app-pages.js). Notion writes pages in Markdown with tags of its own
// (notion://docs/notion-flavored-markdown-spec, as it was on Dec 28, 2026). Here the words stay and the tags go.
//
// - What isn't the page's own words is left out: the names of the pages above it, who somebody is behind a mention, comments, icons and colours.
// - Nothing that's shown can load anything: a picture or an embed becomes its caption in words, or a link to press.
// - A tag that isn't known goes, and what's in it stays. So a new kind of block shows as plain text.
import { inNotion } from './app-notion.js';
import { clean } from './app-net.js';

export const MOST = 50_000; // characters of a page that are kept
const DEEP = 24, // tags in tags
  COLUMNS = 40;
const TAG = /<(\/?)([a-z][a-z0-9_-]{0,40})((?:\s+[a-z-]{1,40}(?:="[^"]{0,4000}")?){0,20})\s*(\/?)>/y;
const ALONE = new Set(['br', 'date', 'col', 'table-of-contents', 'link-preview', 'custom-block']);
/** Gone with all that's in them. */
const DROPS = new Set(['colgroup', 'table-of-contents', 'meeting-notes-section-transcript', 'page-discussions']);
const MEDIA = { image: 'Picture', video: 'Video', audio: 'Sound', file: 'File', pdf: 'PDF' };
const INLINE = { b: '**', strong: '**', i: '*', em: '*', s: '~~' };

const plain = (s) =>
  s
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, '’')
    .replace(/&amp;/g, '&');
/** A caption or a name inside [ ]. */
const label = (s) =>
  s
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/(?<!\\)[[\]]/g, '\\$&');
const web = (v) => {
  try {
    const u = new URL(plain(v ?? ''));
    return ['https:', 'http:'].includes(u.protocol) && !u.username && !u.password
      ? u.href.replace(/[()\s<>]/g, encodeURIComponent).replace(/[()]/g, (c) => (c === '(' ? '%28' : '%29'))
      : '';
  } catch {
    return '';
  }
};
/** A day the way a person writes it: 2026-12-20 → Dec 20, 2026. */
const day = (v) => {
  const d = /^\d{4}-\d{2}-\d{2}$/.test(v ?? '') ? new Date(`${v}T12:00:00Z`) : null;
  return d && !Number.isNaN(d.getTime())
    ? d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' })
    : '';
};

/** Where code in a line ends, for each run of ` that begins some: the next run as long as it, in the same line. */
function codeEnds(text, firsts) {
  const ends = new Map();
  let last = new Map(); // how long a run is → where the last one began, in this line
  for (const m of text.matchAll(/`+|\n/g)) {
    const long = m[0].length;
    if (m[0] === '\n') last = new Map();
    else if (last.has(long)) {
      ends.set(last.get(long), m.index + long);
      last.set(long, m.index);
    } else if (long < 3 || !firsts.has(m.index)) last.set(long, m.index); // else a block of code begins
  }
  return ends;
}
/** Where a block of code that begins at i ends, or 0 when none does. */
function blockEnd(text, i, firsts) {
  if (!firsts.has(i)) return 0;
  const sign = text[i];
  let n = i;
  while (text[n] === sign) n++;
  if (n - i < 3) return 0;
  const fence = sign.repeat(n - i);
  for (let at = text.indexOf('\n', n); at >= 0;) {
    const next = text.indexOf('\n', at + 1),
      line = text.slice(at + 1, next < 0 ? undefined : next);
    if (line.trim().startsWith(fence)) return next < 0 ? text.length : next;
    at = next;
  }
  return text.length;
}
/** The text as a tree: { tag, attrs, kids }, where a kid is one of those or a string. It takes one look at each part, so no page is slow. */
function tree(text) {
  const root = { tag: '', attrs: {}, kids: [] },
    open = [root],
    firsts = new Set([...text.matchAll(/^[ \t]*/gm)].map((m) => m.index + m[0].length)), // where the words of each line begin
    ends = codeEnds(text, firsts),
    signs = /[`~<]|\\[<>]/g;
  let at = 0;
  const upTo = (i) => i > at && open.at(-1).kids.push(text.slice(at, i));
  /** Code, or a sign that stands for itself. */
  const raw = (i, end) => {
    upTo(i);
    open.at(-1).kids.push({ raw: text.slice(i, end) });
    at = end;
  };
  for (let m; (m = signs.exec(text)); signs.lastIndex = Math.max(at, signs.lastIndex)) {
    const i = m.index,
      c = m[0];
    if (c.length > 1) raw(i, i + 2);
    else if (c !== '<') {
      const end = blockEnd(text, i, firsts) || ends.get(i);
      if (end) raw(i, end);
      else while (text[signs.lastIndex] === c) signs.lastIndex++;
    } else {
      TAG.lastIndex = i;
      const found = TAG.exec(text);
      if (!found) continue;
      upTo(i);
      at = TAG.lastIndex;
      const [, closes, tag, attrs, self] = found;
      if (closes) {
        const n = open.findLastIndex((x) => x.tag === tag);
        if (n > 0) open.length = n;
        continue;
      }
      const node = {
        tag,
        attrs: Object.fromEntries([...attrs.matchAll(/([a-z-]+)(?:="([^"]*)")?/g)].map(([, k, v = '']) => [k, v])),
        kids: [],
      };
      open.at(-1).kids.push(node);
      if (!self && !ALONE.has(tag) && open.length < DEEP) open.push(node);
    }
  }
  upTo(text.length);
  return root;
}
const block = (s) => (s.trim() ? `\n\n${s.replace(/^\n+/, '').trimEnd()}\n\n` : '');
const quoted = (s) =>
  s
    .trim()
    .split('\n')
    .map((l) => (l ? `> ${l}` : '>'))
    .join('\n');
const oneLine = (s) =>
  s
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
    .join(' ');
/** Its first line, and what comes after it. */
const headed = (s) => {
  const t = s.trim(),
    i = t.indexOf('\n');
  return i < 0 ? [t, ''] : [t.slice(0, i), t.slice(i + 1)];
};

function table(node, inside) {
  const rows = node.kids
    .filter((r) => r.tag === 'tr')
    .map((r) =>
      r.kids
        .filter((c) => c.tag === 'td' || c.tag === 'th')
        .map((c) => oneLine(inside(c)).replace(/(?<!\\)\|/g, '\\|')),
    );
  const wide = Math.min(COLUMNS, Math.max(0, ...rows.slice(0, 1000).map((r) => r.length)));
  if (!wide) return '';
  const line = (r) => `| ${Array.from({ length: wide }, (_, i) => r[i] ?? '').join(' | ')} |`;
  return block([line(rows[0]), line(Array(wide).fill('---')), ...rows.slice(1).map(line)].join('\n'));
}
function items(node, inside) {
  let n = 0;
  return block(
    node.kids
      .filter((k) => k.tag === 'li')
      .map((k) => {
        const mark = node.tag === 'ol' ? `${++n}. ` : '- ',
          [first, rest] = headed(inside(k));
        return (
          mark +
          first +
          (rest.trim()
            ? `\n${rest
                .replace(/^\n+/, '')
                .split('\n')
                .map((l) => (l ? ' '.repeat(mark.length) + l : l))
                .join('\n')}`
            : '')
        );
      })
      .join('\n'),
  );
}

function say(node) {
  if (typeof node === 'string') return plain(node);
  if (node.raw !== undefined) return node.raw;
  const { tag, attrs, kids } = node,
    inside = (n) => n.kids.map(say).join('');
  if (DROPS.has(tag)) return '';
  if (Object.hasOwn(INLINE, tag)) {
    // Its spaces stay outside the signs, or they'd show as signs.
    const all = inside(node),
      words = all.trim();
    return words && !words.includes('\n') ? all.replace(words, () => INLINE[tag] + words + INLINE[tag]) : all;
  }
  if (tag === 'code') {
    const words = plain(kids.map((k) => (typeof k === 'string' ? k : (k.raw ?? sourceOf(k)))).join('')),
      ticks = '`'.repeat(Math.max(0, ...[...words.matchAll(/`+/g)].map((m) => m[0].length)) + 1);
    return words.trim() ? ticks + oneLine(words) + ticks : '';
  }
  if (tag === 'br') return ' ';
  if (tag === 'date')
    return [day(attrs.start), attrs['start-time'], attrs.end && `to ${day(attrs.end)}`, attrs['end-time']]
      .filter(Boolean)
      .join(' ');
  if (tag === 'mention') {
    const name = label(inside(node)),
      url = web(attrs.url);
    return url && inNotion(url) ? `[${name || 'A page'}](${url})` : name;
  }
  if (tag === 'page' || tag === 'database' || tag === 'folder') {
    const url = web(attrs.url),
      name = label(inside(node)) || 'Untitled';
    return block(url && inNotion(url) ? `[${name}](${url})` : name);
  }
  if (Object.hasOwn(MEDIA, tag)) {
    const says = oneLine(inside(node));
    return block(`(${MEDIA[tag]}${says ? `: ${says}` : ''})`);
  }
  if (['bookmark', 'embed', 'link-preview', 'external_object_instance'].includes(tag)) {
    const url = web(attrs.source ?? attrs.url),
      name = label(inside(node));
    return block(url ? `[${name || new URL(url).hostname}](${url})` : name);
  }
  if (/^h[1-4]$/.test(tag)) return block(`${'#'.repeat(Number(tag[1]))} ${oneLine(inside(node))}`);
  if (tag === 'toggle' || tag === 'tab') {
    const [first, rest] = headed(inside(node)),
      deep = /^h([1-4])$/.exec(attrs.heading)?.[1];
    return (
      block(first && (deep ? `${'#'.repeat(Number(deep))} ${first}` : `**${first.replace(/\*\*/g, '')}**`)) +
      block(rest)
    );
  }
  if (tag === 'quote' || tag === 'callout') {
    const words = inside(node); // once: twice in each of 24 quotes in quotes is millions of times
    return words.trim() ? block(quoted(words)) : '';
  }
  if (tag === 'table') return table(node, inside);
  if (tag === 'ul' || tag === 'ol') return items(node, inside);
  if (tag === 'todo') return block(`- [${attrs.checked === 'true' ? 'x' : ' '}] ${oneLine(inside(node))}`);
  if (tag === 'span' || tag === 'u') return inside(node);
  return block(inside(node));
}
/** A tag inside `code`, which is only text there. */
const sourceOf = ({ tag, kids }) =>
  `<${tag}>${kids.map((k) => (typeof k === 'string' ? k : (k.raw ?? sourceOf(k)))).join('')}`;

/** Notion's Markdown → Hetu's. */
export function toMarkdown(raw) {
  // A picture by its address, in Markdown: its caption alone, so nothing is loaded and no address is passed on.
  return say(tree(String(raw)))
    .split(/(`{3,}[\s\S]*?(?:`{3,}|$))/)
    .map((s, i) =>
      i % 2
        ? s
        : s
            .replace(/!\[((?:\\.|[^\]\n\\]){0,500})\]\((?:[^()\s]|\([^()\s]{0,500}\)){0,4000}\)/g, (_, c) =>
              c.trim() ? `(Picture: ${c.trim()})` : '(Picture)',
            )
            .split('\n')
            .map((l) => l.trimEnd())
            .join('\n')
            .replace(/\n{3,}/g, '\n\n'),
    )
    .join('')
    .trim();
}

/** The id in a page's link, or an id by itself, as 32 signs; '' when it's neither. */
export function pageId(v) {
  const s = String(v ?? '').trim(),
    bare = (x) =>
      /(?:^|[^0-9a-f])([0-9a-f]{32})$/i
        .exec(x.replace(/([0-9a-f]{8})-([0-9a-f]{4})-([0-9a-f]{4})-([0-9a-f]{4})-([0-9a-f]{12})$/i, '$1$2$3$4$5'))?.[1]
        ?.toLowerCase() ?? '';
  if (s.length > 1000) return '';
  if (!/^https?:/i.test(s)) return /^[0-9a-f-]{32,36}$/i.test(s) ? bare(s) : '';
  if (!inNotion(s)) return '';
  const u = new URL(s);
  return bare(u.searchParams.get('p') ?? '') || bare(u.pathname.replace(/\/+$/, '')); // p: a page that's open over another
}

/** What notion-fetch answered → { title, url, text, edited, cut }, or { table: true } for a database, or null when it can't be read. */
export function readPage(answer, id) {
  let a = null;
  try {
    a = JSON.parse(answer);
  } catch {}
  if (!a || typeof a !== 'object' || typeof a.text !== 'string') return null;
  const kind = a.metadata?.type;
  if (kind === 'database' || kind === 'data_source' || kind === 'view') return { table: true };
  if (kind !== 'page') return null;
  const from = a.text.indexOf('<content>'),
    to = a.text.lastIndexOf('</content>'),
    text = from < 0 ? '' : toMarkdown(a.text.slice(from + 9, to > from ? to : undefined)),
    edited = Date.parse(a.page_last_edited_at);
  return {
    title: clean(a.title, 200) || 'Untitled',
    url: `https://www.notion.so/${id}`,
    text: text.slice(0, MOST),
    edited: Number.isFinite(edited) ? edited : 0,
    cut: text.length > MOST || a.truncated === true || Number(a.unknown_block_count) > 0,
  };
}
/** What notion-search answered → pages, [{ id, title, path }]. */
export function readFound(answer) {
  let a = null;
  try {
    a = JSON.parse(answer);
  } catch {}
  return (Array.isArray(a?.results) ? a.results : [])
    .filter((r) => r?.type === 'page' && pageId(r.id))
    .slice(0, 10)
    .map((r) => ({ id: pageId(r.id), title: clean(r.title, 200) || 'Untitled', path: clean(r.path, 200) }));
}
