// Code as text, whatever its layout, for the tests that look for something in it: write what they look for on one line.
import fs from 'node:fs';
import { joinCardStyles, joinStyles } from '../src/system/styles.js';

/** Code on one line: single spaces, none just inside brackets, and no comma after the last thing in a list. */
export const flat = (code) =>
  code
    .replace(/\s+/g, ' ')
    .replace(/([([]) /g, '$1')
    .replace(/,? ([)\]])/g, '$1')
    .replace(/, \}/g, ' }');

/** Styles with one rule to a line, without comments. */
export const flatCss = (css) =>
  flat(css.replace(/\/\*[\s\S]*?\*\//g, ''))
    .replace(/([{}]) (?=[^{}]*\{)/g, '$1\n')
    .trim();

const DESK = new URL('../desk/', import.meta.url);

/** Every script of the desk's own, by its place in its folders: not what's in it from elsewhere, nor its packages. */
export const deskScripts = fs
  .readdirSync(DESK, { recursive: true })
  .map((f) => f.replaceAll('\\', '/'))
  .filter((f) => f.endsWith('.js') && !/^(guide|libs|meaning|packages|pd|seeing|viewers|writer)\//.test(f))
  .sort();

/** Where a file of the desk is: its name is enough for a script, as no two have the same. */
export const deskAt = (name) => new URL(deskScripts.find((f) => f === name || f.endsWith(`/${name}`)) || name, DESK);

/** A file of the desk, as it's written. desk.css is all of its styles, joined as they're sent, and so is guide/card.css. */
export const deskText = (name) =>
  ({ 'desk.css': joinStyles, 'guide/card.css': joinCardStyles })[name]?.() ?? fs.readFileSync(deskAt(name), 'utf8');

/** A file of the desk, flat. */
export const deskFile = (name) => (name.endsWith('.css') ? flatCss : flat)(deskText(name));

/** desk.js, the kinds of cards and the parts taken out of desk.js, flat: what a test looks for in the desk may be in any of them. A part is handed the desk, by the name desk. */
export const wholeDesk = () =>
  flat(
    ['desk.js', 'kinds.js', ...deskScripts.filter((f) => /^export function make\w+\(desk\) \{/m.test(deskText(f)))]
      .map(deskText)
      .join('\n'),
  );
