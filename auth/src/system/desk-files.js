// The desk’s page, scripts and styles, as they’re sent. They come from ../../desk.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
import { VIEWERS } from '../cards/viewers.js';
import { RUN_PATH } from '../custom/code-run.js';
import { FRAME_PATH } from '../cards/pages.js';
import { PREVIEWS } from '../cards/site-preview.js';
import { LOADING, LOADING_STYLE, LOADING_STYLE_HASH } from './loading.js';
import { WATCH, WATCH_HASH } from './watch.js';
import { ICON_LINKS } from './icon.js';
import { CARD_STYLES, STYLES } from './styles.js';
import { MADE_SCRIPTS } from '../basics/basics.js';
import { keepDesk } from './desk-kept.js';
import { schemed, keepScheme, Http, takesBrotli } from './web.js';
// Its page and scripts come from ../../desk (plain modules, no build step). The page may frame only the apps the
// signed-in person may use, and nothing may frame it.
export const DESK_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '../..', 'desk');
// The desk's files that are served: its scripts and styles in every folder by subject. Those in NOT_SENT are only read here: for a custom card's page, and the styles that make up desk.css.
const DESK_FOLDERS = [
    'agents',
    'basics',
    'boards',
    'friends',
    'cards',
    'cords',
    'custom',
    'notes',
    'repos',
    'settings',
    'shared',
    'shelf',
    'sound',
    'video',
  ],
  NOT_SENT = new Set(['custom/made-frame.js', 'custom/tryout-frame.js', ...STYLES, ...CARD_STYLES.slice(1)]);
export const DESK_FILES = Object.fromEntries(
  [
    'desk.css',
    'desk.js',
    'guide/card.css',
    'open.css',
    ...Object.keys(MADE_SCRIPTS),
    ...DESK_FOLDERS.flatMap((dir) => fs.readdirSync(path.join(DESK_DIR, dir)).map((f) => `${dir}/${f}`)),
  ]
    .filter((f) => /\.(js|css)$/.test(f) && !NOT_SENT.has(f))
    .map((f) => [`/desk/${f}`, f.endsWith('.css') ? 'text/css' : 'text/javascript']),
);
/** shelf: where the shelf is that packs may come from (src/shelf/packs.js), when that's another address than this one. */
export function deskPage(res, apps, origin, { first = '', scheme = '', apart = [], shelf = '' } = {}) {
  // The apps, custom cards' pages (made.js) and the one a repo's code runs in (code-run.js), and what reads a File card's file (viewers.js), which are on this address but sealed off from it.
  // The photos on item cards come from Invento itself, which decides who may see each (items.js).
  const photos = apps
    .filter((a) => a.name.replace(/_staging$/, '') === 'invento')
    .map((a) => ` https://${a.host}`)
    .join('');
  const frames = [
    `${origin}${VIEWERS}`,
    `${origin}/desk/made/`,
    `${origin}${PREVIEWS}`, // a website before it goes online
    ...apart.map((o) => `${o}/desk/made/`), // the same pages, in performance mode (custom/apart.js)
    `${origin}${FRAME_PATH}`,
    `${origin}${RUN_PATH}`,
    ...apps.map((a) => `https://${a.host}`),
  ].join(' ');
  res.writeHead(200, {
    'Content-Type': 'text/html; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Frame-Options': 'DENY',
    'X-Content-Type-Options': 'nosniff',
    ...keepScheme(res.req, scheme),
    'Referrer-Policy': 'same-origin',
    'Content-Security-Policy': `default-src 'none'; script-src 'self' ${WATCH_HASH} 'wasm-unsafe-eval'; style-src 'self' ${LOADING_STYLE_HASH}; img-src 'self' data:${photos}; media-src 'self' blob:; font-src 'self'; connect-src 'self'${shelf && shelf !== origin ? ` ${shelf}` : ''}; frame-src ${frames}; form-action 'self'; base-uri 'none'; frame-ancestors 'none'`,
  });
  const base = `/desk/v/${deskVersion()}/`;
  // The loading screen comes before the stylesheet and the scripts, so it shows while they're on their way.
  res.end(`<!doctype html><html lang="en"${schemed(scheme)}><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>Desk · Hetu</title>${ICON_LINKS}${LOADING_STYLE}${first ? `<script src="${base}${first}"></script>` : ''}${WATCH}</head><body>${LOADING}
<link rel="stylesheet" href="${base}guide/card.css"><link rel="stylesheet" href="${base}desk.css">
${deskModules()
  .map((f) => `<link rel="modulepreload" href="${base}${f}">`)
  .join('')}<script type="module" src="${base}desk.js"></script></body></html>`);
}
// What finds objects in video (desk/seeing/README.md), kept gzipped and sent as it is. The number changes when a file does,
// so a browser keeps them until then.
export const SEEING = '/desk/seeing/1/',
  SEEING_FILES = {
    'vision.mjs': 'text/javascript',
    'wasm.js': 'text/javascript',
    'wasm.wasm': 'application/wasm',
    'model.tflite': 'application/octet-stream',
  };
export function packedFile(req, res, dir, name, type) {
  if (!/\bgzip\b/.test(req.headers['accept-encoding'] || '')) throw new Http(406, 'This is only sent gzipped');
  const file = path.join(DESK_DIR, dir, `${name}.gz`);
  res.writeHead(200, {
    'Content-Type': type,
    'Content-Encoding': 'gzip',
    'Content-Length': fs.statSync(file).size,
    'Cache-Control': 'public, max-age=31536000, immutable',
    'X-Content-Type-Options': 'nosniff',
  });
  fs.createReadStream(file)
    .on('error', () => res.destroy())
    .pipe(res);
}
// Pure Data itself, for Pd cards (libs/pd/build.sh makes it), and a patch to try. The same way.
export const PD = '/desk/pd/1/',
  PD_FILES = {
    'pd.js': 'text/javascript',
    'pd.wasm': 'application/wasm',
    'bells.pd': 'text/plain; charset=utf-8',
  };
// The table that finds a card by what's meant (desk/meaning/README.md), when the quick search is first opened. The same way.
export const MEANING = '/desk/meaning/1/',
  MEANING_FILES = { 'words.txt': 'text/plain; charset=utf-8', 'table.bin': 'application/octet-stream' };
// The writing box for notes and the field of the chats (libs/writer makes it), when the first note or chat is about to be written in. The same way.
export const WRITER = '/desk/writer/4/engine.js';
const kept = keepDesk(
  DESK_DIR,
  Object.keys(DESK_FILES).map((p) => p.slice('/desk/'.length)),
);
/**
 * Names the desk's files as they are now. The page asks for them under it (/desk/v/<version>/desk.js), and the scripts
 * import each other beside themselves, so a browser can keep them all and never mixes files from two releases: one
 * script that's missing or from another release leaves the whole page undrawn.
 */
export const deskVersion = kept.version;
/** Compresses the desk's files as the server starts, those of its start first: whoever opens Hetu right after a release shouldn't wait for that. */
export const warmDesk = () => kept.warm([...deskModules(), 'desk.css', 'guide/card.css']);
/** desk.js and every script it imports, so the browser fetches them together and not one level after another. What the
    cards need comes after (desk/parts.js). more: others wanted from the start. */
export function deskModules(more = []) {
  const version = deskVersion(),
    key = more.join();
  if (found.of !== version) found = { of: version, lists: new Map() };
  if (found.lists.has(key)) return found.lists.get(key);
  const all = ['desk.js', ...more];
  for (const f of all)
    for (const [, spec] of String(kept.body(f)).matchAll(/^import\b[^'"]*['"](\.{1,2}\/[\w/-]+\.js)['"]/gm)) {
      const name = path.posix.join(path.posix.dirname(f), spec);
      if (!all.includes(name)) all.push(name);
    }
  found.lists.set(key, all);
  return all;
}
let found = { of: '', lists: new Map() }; // of: the version they're for
/** version: the one in the address, if any. Only the present one may be kept. */
export async function deskFile(req, res, p, version = null) {
  const file = kept.file(p.slice('/desk/'.length)),
    keep = version !== null && version === file.version,
    small = takesBrotli(req) && (await file.small());
  res.writeHead(200, {
    'Content-Type': `${DESK_FILES[p]}; charset=utf-8`,
    'Cache-Control': keep ? 'public, max-age=31536000, immutable' : 'no-store',
    'X-Content-Type-Options': 'nosniff',
    Vary: 'Accept-Encoding',
    ...(small ? { 'Content-Encoding': 'br' } : {}),
    // It sees the video, so it may reach nothing but this site.
    ...(p === '/desk/video/spot-worker.js'
      ? { 'Content-Security-Policy': "default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; connect-src 'self'" }
      : {}),
  });
  res.end(small || file.body);
}
