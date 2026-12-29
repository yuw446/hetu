// Takes the window's icons from the desk's (../../desk/shared/icons.js): node page/icons.mjs
import fs from 'node:fs';
import { ICONS } from '../../desk/shared/icons.js';
const all = [
  'laptop',
  'spark',
  'window',
  'bulb',
  'disk',
  'into',
  'info',
  'plus',
  'trash',
  'close',
  'link',
  'bell',
  'reload',
  'history',
  'folder',
  'pencil',
  'play',
  'check',
  'stop',
  'copy',
  'key',
];
const own = { window: 'M4 5h16v14H4zM4 9h16M7 7h.01' };
fs.writeFileSync(
  new URL('icons.json', import.meta.url),
  `${JSON.stringify(Object.fromEntries(all.map((n) => [n, own[n] ?? ICONS[n]])), null, 2)}\n`,
);
