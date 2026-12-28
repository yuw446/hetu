// What a web page says, as plain lines of text, for a Web page card (web-page.js). It gives words only: no links, no markup, nothing that can't be seen.
//
// The page is a stranger's, so it's read in one pass from start to end, and whatever isn't closed ends the reading. That way no page, however it's
// made, takes longer than its length. It's no browser: what a page's own scripts would add isn't there.
import { DROP } from '../../desk/cards/source-rules.js';

export const MOST = 40_000; // characters kept of a page
const LINE = 500;
/** What's in these isn't read at all, up to where they end. */
const RAW = new Set(['script', 'style', 'noscript', 'template', 'textarea', 'iframe', 'svg', 'math', 'title']);
/** Round the text of a page, and not part of it. */
const ASIDE = new Set(['nav', 'footer', 'aside', 'button', 'select', 'dialog']);
/** These stay within a line. Any other tag ends it. */
const INLINE = new Set(
  'a abbr b bdi bdo cite code data del dfn em font i img ins kbd label mark q s samp small span strong sub sup time u var wbr'.split(
    ' ',
  ),
);
const NAMED = {
  ...{ amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', copy: '©', reg: '®', trade: '™', deg: '°' },
  ...{ ndash: '–', mdash: '—', hellip: '…', middot: '·', bull: '•', lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”' },
  ...{ laquo: '«', raquo: '»', pound: '£', euro: '€', yen: '¥', cent: '¢', times: '×', eacute: 'é', egrave: 'è' },
  ...{ agrave: 'à', aacute: 'á', uuml: 'ü', ouml: 'ö', auml: 'ä', szlig: 'ß', ntilde: 'ñ', ccedil: 'ç' },
};
const entities = (s) =>
  s.replace(/&(?:#(\d{1,7})|#x([0-9a-f]{1,6})|([a-z]{2,8}));/gi, (all, ten, hex, name) => {
    if (name) return Object.hasOwn(NAMED, name) ? NAMED[name] : all;
    const n = ten ? Number(ten) : parseInt(hex, 16);
    return n > 0 && n <= 0x10ffff && !(n >= 0xd800 && n < 0xe000) ? String.fromCodePoint(n) : '';
  });
const one = (s) => entities(s).replace(DROP, ' ').replace(/\s+/g, ' ').trim();

/** Where a tag that starts at i ends, past its quoted parts, or -1. */
function endOf(html, i) {
  let quote = '';
  for (let k = i + 1; k < html.length; k++) {
    const c = html[k];
    if (quote) {
      if (c === quote) quote = '';
    } else if (c === '>') return k;
    else if ((c === '"' || c === "'") && html[k - 1] === '=') quote = c;
  }
  return -1;
}
/** One reading of a page: { title, all, main }, each a list of lines. main: what's in its <main>, or its first article. */
function read(html, skips) {
  const low = html.replace(/[A-Z]+/g, (s) => s.toLowerCase()), // the same length, which toLowerCase() alone wouldn't keep
    all = [],
    main = [],
    depth = { aside: 0, main: 0 };
  let title = '',
    line = [],
    at = 0;
  const end = () => {
    const t = one(line.join(''));
    line = [];
    if (!t) return;
    all.push(t.slice(0, LINE));
    if (depth.main) main.push(t.slice(0, LINE));
  };
  while (at < html.length) {
    let i = low.indexOf('<', at);
    if (i < 0) i = html.length;
    if (i > at && !depth.aside) line.push(html.slice(at, i));
    if (i === html.length) break;
    if (low.startsWith('<!--', i)) {
      const k = low.indexOf('-->', i + 4);
      if (k < 0) break;
      at = k + 3;
      continue;
    }
    const tag = /^<(\/?)([a-z][a-z0-9-]{0,40})/.exec(low.slice(i, i + 44));
    if (!tag && !/[!?/]/.test(low[i + 1] || '')) {
      if (!depth.aside) line.push('<');
      at = i + 1;
      continue;
    }
    const k = endOf(html, i);
    if (k < 0) break;
    at = k + 1;
    if (!tag) continue;
    const [, shut, name] = tag;
    if (RAW.has(name)) {
      if (shut || html[k - 1] === '/') continue;
      const stop = low.indexOf(`</${name}`, at);
      if (stop < 0) break;
      if (name === 'title' && !title) title = one(html.slice(at, stop)).slice(0, 200);
      at = stop;
      continue;
    }
    if (INLINE.has(name)) continue;
    if (['td', 'th'].includes(name) && !shut) {
      line.push(' '); // a table's row is one line
      continue;
    }
    if (['td', 'th'].includes(name)) continue;
    end();
    const by = shut ? -1 : 1;
    if (skips && ASIDE.has(name)) depth.aside = Math.max(0, depth.aside + by);
    if (name === 'main' || name === 'article') depth.main = Math.max(0, depth.main + by);
  }
  end();
  return { title, all, main };
}
const long = (list) => list.reduce((n, l) => n + l.length, 0);

/** A feed's entries, a line each: what it's called, and when. */
function feed(xml) {
  const out = [],
    part = (s, name) => {
      const a = s.indexOf(`<${name}`),
        b = a < 0 ? -1 : s.indexOf('>', a),
        c = b < 0 ? -1 : s.indexOf(`</${name}>`, b);
      if (c < 0) return '';
      const t = s.slice(b + 1, c).trim();
      return one(read(entities(t.startsWith('<![CDATA[') ? t.slice(9, -3) : t), false).all.join(' ')).slice(0, LINE);
    };
  const kind = xml.includes('<entry') ? 'entry' : 'item';
  let at = xml.indexOf(`<${kind}`);
  const title = part(at < 0 ? xml : xml.slice(0, at), 'title');
  while (at >= 0 && out.length < 500) {
    const stop = xml.indexOf(`</${kind}>`, at);
    if (stop < 0) break;
    const s = xml.slice(at, stop),
      said = [part(s, 'title'), part(s, 'pubDate') || part(s, 'published') || part(s, 'updated')].filter(Boolean);
    if (said.length) out.push(said.join(', '));
    at = xml.indexOf(`<${kind}`, stop);
  }
  return { title, lines: out };
}
const plainLines = (text) =>
  text
    .slice(0, MOST * 4)
    .split('\n')
    .map((l) => l.replace(DROP, ' ').replace(/\s+/g, ' ').trim().slice(0, LINE))
    .filter(Boolean);

/** What a JSON answer says, a line for each value with its name. It's gone through once, as text, and never built or written out again: lists within lists
 *  cost many times their length that way. Null when it doesn't begin as an object or a list. */
function jsonLines(text) {
  if (!/^\s*[[{]/.test(text)) return null;
  const out = [];
  let name = '',
    last = null,
    size = 0,
    at = 0;
  const end = () => {
    const line = last === null ? '' : one(name ? `${name}: ${last}` : last).slice(0, LINE);
    if (line) out.push(line);
    size += line.length;
    last = null;
    name = '';
  };
  while (at < text.length && size <= MOST) {
    const c = text[at],
      from = at++;
    if (c === '"') {
      while (at < text.length && text[at] !== '"') at += text[at] === '\\' ? 2 : 1;
      last = unquoted(text.slice(from + 1, Math.min(at, from + LINE * 6)));
      at++;
    } else if (c === ':') {
      name = last ?? '';
      last = null;
    } else if (',[]{}'.includes(c)) end();
    else if (!/\s/.test(c)) {
      while (at < text.length && !/[\s,:"[\]{}]/.test(text[at])) at++;
      last = text.slice(from, Math.min(at, from + LINE));
    }
  }
  end();
  return out;
}
/** A string in JSON as it reads. */
const unquoted = (s) => {
  const t = s.replace(/\\(?:u[0-9a-f]{0,3})?$/i, ''); // cut in the middle of a letter
  try {
    return JSON.parse(`"${t}"`);
  } catch {
    return t;
  }
};

/** text: a page as it came. type: what the site calls it. Answers { title, lines, cut }, or null when it's nothing that can be read. */
export function pageText(text, type) {
  const t = String(type || 'text/html')
    .split(';')[0]
    .trim()
    .toLowerCase();
  let got = null;
  if (/^(text\/html|application\/xhtml\+xml)$/.test(t)) {
    const r = read(text, true);
    let lines = long(r.main) >= 200 ? r.main : r.all;
    if (long(lines) < 100) lines = read(text, false).all; // all of it stood in a menu or a dialog
    got = { title: r.title, lines };
  } else if (/[/+]xml$/.test(t)) got = feed(text);
  else if (/[/+]json$/.test(t)) {
    const said = jsonLines(text);
    if (!said) return null;
    got = { title: '', lines: said };
  } else if (t.startsWith('text/')) got = { title: '', lines: plainLines(text) };
  if (!got) return null;
  const lines = [];
  let room = MOST;
  for (const l of got.lines) {
    if ((room -= l.length + 1) < 0) break;
    lines.push(l);
  }
  return { title: got.title, lines, cut: lines.length < got.lines.length };
}
