// Hetu's own cards whose code anyone may read and change: one file each in desk/basics/, written like any custom card, against window.hetu.
//
// - As Hetu ships it, the desk runs that code itself, without a frame (desk/basics/host.js). The browser can't make code out of text on the desk, so the
//   server hands the same file out as a module. Which code runs that way is decided here, by the file: no board, file or agent has a say in it.
// - Changed, it's a custom card like any other, sealed (own.js).
import crypto from 'node:crypto';
import fs from 'node:fs';
import { OPEN_KINDS } from '../../desk/basics/open-kinds.js';

const FOLDER = new URL('../../desk/basics/', import.meta.url),
  PARTS = /^<!-- (\{.*\}) -->\n([\s\S]*)$/,
  BODY = /^<main class="(card-root[^"]*)">\n([\s\S]*?)<\/main>\s*<script>\n([\s\S]*?)<\/script>\s*$/;

/** A card's file taken apart: { name, about, icon, colour, inlets, outlets, width, height, code, look, markup, script }. code is what somebody who changes it starts from. */
export function readCard(text) {
  const [, head, code] = PARTS.exec(text) || [];
  const [, look, markup, script] = BODY.exec(code || '') || [];
  if (script === undefined)
    throw new Error('A card in desk/basics/ is its settings, one main with its markup, and one script.');
  const settings = JSON.parse(head),
    no = ['hosts', 'item'].find((k) => k in settings);
  if (no)
    throw new Error(`A card in desk/basics/ can’t state ${no} yet: the desk has nothing behind it (host-calls.js).`);
  return { ...settings, code, look, markup: markup.trim(), script };
}
/** Names a card's code, so that a copy of it can tell when Hetu's is another by now. */
export const printOf = (code) => crypto.createHash('sha256').update(code).digest('hex').slice(0, 16);

const read = (kind) => fs.readFileSync(new URL(`${kind}.html`, FOLDER), 'utf8');
/** The card as Hetu ships it, or null when its code isn't open. */
export const basic = (kind) => {
  if (!Object.hasOwn(OPEN_KINDS, kind)) return null;
  const card = readCard(read(kind));
  return { kind, ...card, print: printOf(card.code) };
};

/** The desk's scripts that are made of a card's file: script → file, both from the desk's folder. */
export const MADE_SCRIPTS = Object.fromEntries(
  Object.keys(OPEN_KINDS).map((kind) => [`basics/card-${kind}.js`, `basics/${kind}.html`]),
);
/** Such a script: the card's markup, and its code as a function of all it may use of a page (host.js). */
export function scriptOf(text) {
  const { look, markup, script } = readCard(text);
  return `// Made of the card's file in desk/basics/ by src/basics/basics.js.
export const look = ${JSON.stringify(look)};
export const markup = ${JSON.stringify(markup)};
export function run(hetu, document, requestAnimationFrame, setInterval, setTimeout) {
${script}}
`;
}
