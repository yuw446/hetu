// What a custom card's code may be besides a page of its own: an artifact copied from Claude or a page from ChatGPT's
// canvas, as they are. Those are a whole HTML page that loads libraries from the web, or one React file that imports them.
//
// A card's page still reaches no address. A library a page loads from the web is fetched here once, when the code is
// saved, kept, and written into the page. The libraries React files import are built beforehand (../libs, into
// ../desk/libs). Nothing of a card's runs on this server, not even to compile it: the sealed page does that (../libs/run.js).
import fs from 'node:fs';
import crypto from 'node:crypto';
import { promisify } from 'node:util';
import { gunzip } from 'node:zlib';
import { HOST } from '../people/keys.js';
import { nameOf } from './names.js';

export class Trouble extends Error {}
const LIBS = new URL('../../desk/libs/', import.meta.url),
  INDEX = JSON.parse(fs.readFileSync(new URL('index.json', LIBS), 'utf8'));
/** Changes when any library is built again (made.js puts it in a page's address). */
export const LIBS_EDITION = Object.values(INDEX)
  .reduce((h, x) => h.update(fs.readFileSync(new URL(x.file, LIBS))), crypto.createHash('sha256'))
  .digest('hex');
const OWN = ['react-dom/client', 'three/orbit', 'tailwind', 'run', 'apart', 'ui']; // not named to people
const CDNS = [
  'cdnjs.cloudflare.com',
  'cdn.jsdelivr.net',
  'unpkg.com',
  'code.jquery.com',
  'cdn.plot.ly',
  'cdn.tailwindcss.com',
  'fonts.googleapis.com',
  'fonts.gstatic.com',
];
const MAX_FILE = 6 * 1024 * 1024,
  MAX_FILES = 12,
  MAX_FONTS = 12,
  MAX_CARD = 12 * 1024 * 1024,
  MAX_ALL = 100 * 1024 * 1024;
// Services a page calls by itself in Claude or ChatGPT, or that people often have a key for.
const SERVICES = ['api.anthropic.com', 'api.openai.com', 'generativelanguage.googleapis.com'];

// Everything here reads code nobody has checked yet, on the one thread that also signs people in, so no pattern may
// start over from every place in it: spaces are [ \t] at a line's start, stretches have a length, and tags a number.
const MAX_TAGS = 300;
/** The code without the ``` fence it may have been copied with. */
export const unfenced = (code) => /^\s*```[^\n]*\n([\s\S]*?)\n?```\s*$/.exec(code)?.[1] ?? code;
/** 'react' for a file that imports or exports, 'page' for a whole HTML page, 'part' for the HTML that goes in one. */
export function kindOf(code) {
  const s = code.replace(/^\uFEFF/, '').trimStart();
  if (
    !s.startsWith('<') &&
    (/^[ \t]*export\s+default\b/m.test(s) || /^[ \t]*import\s[^;]{0,2000}?['"][^'"\n]+['"]/m.test(s))
  )
    return 'react';
  let at = 0; // past the comments a page may start with
  while (s.startsWith('<!--', at)) {
    const end = s.indexOf('-->', at + 4);
    if (end < 0) return 'part';
    at = end + 3;
    while (/\s/.test(s[at] ?? '')) at++;
  }
  return /^<(!doctype|html|head)\b/i.test(s.slice(at, at + 12)) ? 'page' : 'part';
}
const importsOf = (code) =>
  [
    ...code.matchAll(
      /(?:^|;)[ \t]*(?:import|export)\b(?!\s+type\b)[^;'"]{0,2000}?\bfrom\s*['"]([^'"\n]+)['"]|(?:^|;)[ \t]*import\s*['"]([^'"\n]+)['"]/gm,
    ),
  ].map((m) => m[1] || m[2]);
/** The files of these libraries, each after those it needs. */
function files(names) {
  const list = [],
    add = (n) => {
      if (list.includes(n)) return;
      for (const u of INDEX[n].uses) add(u);
      list.push(n);
    };
  names.forEach(add);
  return list;
}
function known(code) {
  const names = [
    ...new Set(
      importsOf(code).map((at) => {
        const n = nameOf(at);
        if (!Object.hasOwn(INDEX, n) || ['run', 'apart', 'tailwind'].includes(n))
          throw new Trouble(
            `The code imports "${at.slice(0, 100)}", which Hetu doesn’t have. It has: ${Object.keys(INDEX)
              .filter((x) => !OWN.includes(x))
              .join(', ')}, and the usual @/components/ui ones.`,
          );
        return n;
      }),
    ),
  ];
  return names;
}
/** The services the code asks by itself, for when nobody said. At most three. */
export function hostsIn(code) {
  const found = SERVICES.filter(
    (h) => code.includes(`https://${h}`) || (h === SERVICES[0] && /\bclaude\.complete\b/.test(code)),
  );
  for (const m of code.matchAll(/\bfetch\(\s*[`'"]https:\/\/([a-z0-9.-]+)/gi))
    if (HOST.test(m[1].toLowerCase())) found.push(m[1].toLowerCase());
  return [...new Set(found)].slice(0, 3);
}

const WAY =
  /\bhetu-key:[ \t]{0,9}([a-z0-9.-]{4,253})[ \t]{1,9}(none|bearer|header|query)(?:[ \t]{1,9}([a-z][\w-]{0,59}))?/gi;
/** How the services want their keys, or that they need none, as a comment in the code says it ("hetu-key: api.example.com query appid"): { host: { how, field } }. It only
 *  fills in the form that adds a key, for the person to check: nothing is sent by it. */
export function waysIn(code) {
  const ways = Object.create(null);
  for (const [, host, how, field = ''] of code.matchAll(WAY)) {
    const h = host.toLowerCase(),
      w = how.toLowerCase();
    if (HOST.test(h) && ['bearer', 'none'].includes(w) === !field && Object.keys(ways).length < 3)
      ways[h] ||= { how: w, field };
  }
  return { ...ways };
}

// ---------- a page's tags ----------
const MAX_TAG = 4_000; // characters of one tag's attributes
const TAG = { script: /<script\b/gi, link: /<link\b/gi },
  NONE = -1;
/** Where the tag whose attributes start at i ends (its >, outside quotes), when that's within MAX_TAG characters; else NONE. A stretch is worked out from
 *  its end back, once for all the tags that start in it: reading on from each of thousands of unclosed ones took half a second for one card. */
function endsOf(code) {
  let from = 0,
    to = 0,
    ends = []; // ends holds the answer for the places from…to
  return (i) => {
    if (i >= code.length) return NONE;
    if (i < from || i >= to) {
      const n = Math.min(2 * MAX_TAG, code.length - i),
        next = { '"': NONE, "'": NONE }; // next: the nearest quote of each kind after this place
      from = i;
      to = i + (n < 2 * MAX_TAG ? n : MAX_TAG);
      ends = new Int32Array(n + 1).fill(NONE);
      for (let k = n - 1; k >= 0; k--) {
        const c = code[i + k];
        if (c === '>') ends[k] = i + k;
        else if (c === '"' || c === "'") {
          ends[k] = next[c] === NONE ? NONE : ends[next[c] + 1];
          next[c] = k;
        } else ends[k] = ends[k + 1];
      }
    }
    const end = ends[i - from];
    return end - i < MAX_TAG ? end : NONE;
  };
}
/** The page's script tags, each with what's in it up to its end tag, or its link tags: [{ at, end, tag, body }]. A tag that never closes isn't one. The code is
 *  gone through once: looking for the end of each unclosed tag again, over all of the rest, took seconds with 300 of them. */
function tagsOf(code, name) {
  const list = [],
    start = new RegExp(TAG[name]),
    close = /<\/script\s*>/gi,
    endOf = endsOf(code);
  for (let m; (m = start.exec(code));) {
    const from = start.lastIndex,
      last = endOf(from);
    if (last === NONE) continue;
    const tag = code.slice(from, last);
    let end = last + 1,
      body = '';
    if (name === 'script') {
      close.lastIndex = end;
      const c = close.exec(code);
      if (!c) break; // no end tag from here on, so none for a later one either
      body = code.slice(end, c.index);
      end = close.lastIndex;
    }
    list.push({ at: m.index, end, tag, body });
    start.lastIndex = end;
  }
  return list;
}
/** The code with each of those tags as by(all, tag, body) gives it back. */
function swapped(code, name, by) {
  let out = '',
    at = 0;
  for (const t of tagsOf(code, name)) {
    out += code.slice(at, t.at) + by(code.slice(t.at, t.end), t.tag, t.body);
    at = t.end;
  }
  return out + code.slice(at);
}
const attr = (tag, name) => {
  const m = new RegExp(`(?:^|\\s)${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i').exec(tag);
  return m ? (m[1] ?? m[2] ?? m[3]).replaceAll('&amp;', '&').trim() : '';
};
const address = (s) => (s.startsWith('//') ? `https:${s}` : s);
const isTailwind = (url) =>
    /^https:\/\/cdn\.tailwindcss\.com(\/|\?|$)/.test(url) && !/^https:\/\/cdn\.tailwindcss\.com\/[012]\./.test(url),
  isBabel = (url) => /babel-standalone|@babel\/standalone/.test(url);
const isStyle = (tag) => /\bstylesheet\b/i.test(attr(tag, 'rel'));
/** What a page loads: [{ url, type, integrity }]. */
export function loads(code) {
  const list = [];
  for (const { tag } of tagsOf(code, 'script')) {
    const url = address(attr(tag, 'src'));
    if (!url || isTailwind(url) || isBabel(url)) continue;
    if (/module/i.test(attr(tag, 'type')))
      throw new Trouble(
        `The page loads ${url.slice(0, 150)} as a module. Load it as a plain script, or import it in an inline module script.`,
      );
    list.push({ url, type: 'script', integrity: attr(tag, 'integrity') });
  }
  for (const { tag } of tagsOf(code, 'link'))
    if (isStyle(tag) && attr(tag, 'href'))
      list.push({ url: address(attr(tag, 'href')), type: 'style', integrity: attr(tag, 'integrity') });
  return list;
}
const inScript = (text) => text.replace(/<\/(script)/gi, '<\\/$1').replace(/<!--/g, '<\\!--');
const asString = (text) =>
  JSON.stringify(text)
    .replace(/</g, '\\u003c')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
const GONE = ';document.currentScript?.remove();'; // a library's text isn't part of the page: Tailwind reads the page for class names

/** The address of a file that a card may load, or throws Trouble. */
function allowed(url) {
  let u;
  try {
    u = new URL(url);
  } catch {
    u = null;
  }
  if (u?.protocol !== 'https:' || u.port || u.username || !CDNS.includes(u.hostname))
    throw new Trouble(
      `The page loads ${String(url).slice(0, 150)}. A card can use files from ${CDNS.slice(0, 6).join(', ')} and Google Fonts; anything else has to be in its code.`,
    );
  return u;
}
/** One file from a CDN, following redirects only between those. room: { left }, the bytes this card may still get. Answers a Buffer. */
async function download(url, fetchImpl, room, hops = 0) {
  const u = allowed(url);
  let r;
  // Google Fonts gives each browser what it can read, so it's asked as one.
  try {
    r = await fetchImpl(u, {
      redirect: 'manual',
      signal: AbortSignal.timeout(15_000),
      headers: {
        'user-agent':
          'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36',
      },
    });
  } catch {
    throw new Trouble(`${u.hostname} can’t be reached just now, and the page needs ${url.slice(0, 150)}.`);
  }
  if (r.status >= 300 && r.status < 400 && r.headers.get('location') && hops < 4) {
    await r.body?.cancel();
    return download(new URL(r.headers.get('location'), u).href, fetchImpl, room, hops + 1);
  }
  if (!r.ok) {
    await r.body?.cancel();
    throw new Trouble(`${url.slice(0, 150)} answered ${r.status}, and the page needs it.`);
  }
  const parts = [];
  let size = 0;
  // The rest of a file that's too big is never read: leaving the loop ends the request.
  for await (const c of r.body) {
    size += c.length;
    if (size > MAX_FILE) throw new Trouble(`${url.slice(0, 150)} is too big for a card.`);
    if ((room.left -= c.length) < 0) throw new Trouble(TOO_MUCH);
    parts.push(c);
  }
  return Buffer.concat(parts);
}
/** A stylesheet with its fonts written in. Google's: only the Latin ones, since every script of a font would be many megabytes. */
async function withFonts(css, from, fetchImpl, room) {
  if (from.startsWith('https://fonts.googleapis.com/') && /\/\* latin \*\//.test(css))
    css = [...css.matchAll(/\/\* (latin|latin-ext) \*\/\s*@font-face\s*\{[^}]*\}/g)].map((m) => m[0]).join('\n');
  let n = 0;
  const got = new Map();
  for (const [, at] of css.matchAll(/url\(\s*["']?([^"')]+\.woff2[^"')]*)["']?\s*\)/g)) {
    if (got.has(at) || at.startsWith('data:') || ++n > MAX_FONTS) continue;
    try {
      got.set(
        at,
        `data:font/woff2;base64,${(await download(new URL(at, from).href, fetchImpl, room)).toString('base64')}`,
      );
    } catch {} // without one, the text shows in another font
  }
  return css.replace(/url\(\s*["']?([^"')]+)["']?\s*\)/g, (all, at) => (got.has(at) ? `url(${got.get(at)})` : all));
}

const TOO_MUCH = `What this card loads from the web is over ${MAX_CARD / 1024 / 1024} MB together, which is too much for one card.`;

export function makeBring({ db, fetchImpl = fetch, now = Date.now }) {
  db.exec('CREATE TABLE IF NOT EXISTS desk_made_files (url TEXT PRIMARY KEY, body TEXT NOT NULL, at INTEGER NOT NULL)');
  const q = {
    get: db.prepare('SELECT body FROM desk_made_files WHERE url = ?'),
    has: db.prepare('SELECT LENGTH(body) AS n FROM desk_made_files WHERE url = ?'),
    add: db.prepare('INSERT OR IGNORE INTO desk_made_files (url, body, at) VALUES (?, ?, ?)'),
    size: db.prepare('SELECT COALESCE(SUM(LENGTH(body)), 0) AS n FROM desk_made_files'),
  };

  /** What the code loads from the web: [{ url, type, integrity }]. Throws Trouble when it names something no card can have. Gets nothing. */
  function check(code) {
    if (kindOf(code) === 'react') {
      known(code);
      return [];
    }
    if ((code.match(/<(?:script|link)\b/gi)?.length ?? 0) > MAX_TAGS)
      throw new Trouble(`A card’s page can have ${MAX_TAGS} script and link tags.`);
    for (const { tag, body } of tagsOf(code, 'script'))
      if (/^(module|text\/babel)$/i.test(attr(tag, 'type')) && !attr(tag, 'src')) known(body);
    const need = loads(code);
    if (need.length > MAX_FILES)
      throw new Trouble(`A card can load ${MAX_FILES} files; this page loads ${need.length}.`);
    for (const x of need) allowed(x.url);
    return need;
  }
  /** Get what the code needs before it's saved. keep: false, for a test of code nobody saved: the store isn't touched, and what it
   *  lacks comes back as a Map of url → text, for whole(). Throws Trouble, saying what can't be had. One card at a time and one file at a
   *  time, since the files are held in memory; and all of a card's files or none are kept. */
  let last = Promise.resolve();
  function prepare(code, { keep = true } = {}) {
    const turn = last.then(() => fetchAll(code, keep));
    last = turn.catch(() => {});
    return turn;
  }
  async function fetchAll(code, keep) {
    const need = [...new Map(check(code).map((x) => [x.url, x])).values()],
      room = { left: MAX_CARD },
      got = [];
    for (const { url } of need) room.left -= q.has.get(url)?.n ?? 0;
    if (room.left < 0) throw new Trouble(TOO_MUCH);
    for (const { url, type, integrity } of need) {
      if (q.has.get(url)) continue;
      const raw = await download(url, fetchImpl, room),
        sums = integrity
          .split(/\s+/)
          .map((s) => /^(sha256|sha384|sha512)-([A-Za-z0-9+/=]+)/.exec(s))
          .filter(Boolean);
      if (sums.length && !sums.some(([, how, sum]) => crypto.createHash(how).update(raw).digest('base64') === sum))
        throw new Trouble(`${url.slice(0, 150)} isn’t the file the page expects (its integrity doesn’t match).`);
      got.push([
        url,
        type === 'style' ? await withFonts(raw.toString('utf8'), url, fetchImpl, room) : raw.toString('utf8'),
      ]);
    }
    if (!keep) return new Map(got);
    if (got.length && q.size.get().n + got.reduce((n, [, text]) => n + text.length, 0) > MAX_ALL)
      throw new Trouble('Hetu keeps no more library files for cards.');
    for (const [url, text] of got) q.add.run(url, text, now());
  }

  /** Whether all that the code loads from the web is here already, so that opening it gets nothing. Throws Trouble as check does. */
  const ready = (code) => check(code).every(({ url }) => q.has.get(url));

  const open = promisify(gunzip);
  const built = async (names) =>
    (
      await Promise.all(
        files(names).map(
          async (n) =>
            `<script>${(await open(await fs.promises.readFile(new URL(INDEX[n].file, LIBS)))).toString('utf8')}${GONE}</script>`,
        ),
      )
    ).join('');

  /** The body of a React file's page. */
  const reactPage = async (code) =>
    `<div id="root"></div>${await built([...new Set(['react-dom/client', 'tailwind', ...known(code), 'run'])])}<script>__libs.run.react(${asString(code)})</script>`;
  /** A page's HTML with what it loads written in. more: files that aren't in the store (prepare). */
  async function whole(code, more = null) {
    const names = new Set();
    let tailwind = false;
    const file = (url, tag) => {
      const r = more?.get(url) ?? q.get.get(url)?.body;
      return r !== undefined
        ? r
        : `throw new Error(${JSON.stringify(`Hetu doesn’t have ${tag}. Save the card’s code again.`)})`;
    };
    // Styles first: a library's own text may name a stylesheet, and has to stay as it is.
    const styled = swapped(code, 'link', (all, tag) =>
      isStyle(tag) && attr(tag, 'href')
        ? `<style>${file(address(attr(tag, 'href')), '').replace(/<\/(style)/gi, '<\\/$1')}</style>`
        : all,
    );
    let out = swapped(styled, 'script', (all, tag, body) => {
      const url = address(attr(tag, 'src')),
        type = attr(tag, 'type').toLowerCase();
      if (url) {
        if (isBabel(url)) return '';
        if (isTailwind(url)) {
          tailwind = true;
          return '<script>window.tailwind ||= {};</script>';
        }
        return `<script>${inScript(file(url, url))}\n${GONE}</script>`;
      }
      if (type === 'text/babel' || (type === 'module' && importsOf(body).length)) {
        for (const n of known(body)) names.add(n);
        names.add('run');
        return `<script>addEventListener('DOMContentLoaded', () => __libs.run.script(${asString(body)}))</script>`;
      }
      return type === 'importmap' ? '' : all;
    });
    if (tailwind) names.add('tailwind');
    if (names.size) out += await built([...names]);
    if (tailwind) out += `<script>__libs.tailwind.watch()</script>`;
    return out;
  }
  return { check, prepare, ready, reactPage, whole };
}
