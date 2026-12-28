// Makes ../../desk/icon-names.js and ../../desk/more-icons.js from list.txt and Lucide's drawings. By hand, when the list changes:
//   npm pack lucide-static@1.96.0 && tar xf lucide-static-1.96.0.tgz && node build.mjs package
// Every drawing becomes one path, as Hetu's own icons are, so a card can be given it as text that is only a drawing.
import fs from 'node:fs';
import path from 'node:path';
import { ICONS } from '../../desk/shared/icons.js';

const from = process.argv[2], here = new URL('.', import.meta.url), n = (x) => String(+(+x).toFixed(3)).replace(/^(-?)0\./, '$1.');
if (!from) throw new Error('Which folder is lucide-static in?');
const tags = JSON.parse(fs.readFileSync(path.join(from, 'tags.json'), 'utf8')), { version } = JSON.parse(fs.readFileSync(path.join(from, 'package.json'), 'utf8'));
// For the few Lucide gives no words for.
const WORDS = { waves: 'water sea ocean', bin: 'trash rubbish garbage delete', music: 'song note tune sound', notes: 'song music tune', bike: 'bicycle cycle ride', building: 'office city house', smile: 'happy face emoji',
  laugh: 'happy face emoji joy', frown: 'sad face emoji', angry: 'mad face emoji', neutral: 'face emoji meh', accessible: 'wheelchair disability', standing: 'yoga person body stretch', history: 'past time back clock', warning: 'alert danger caution triangle', 'stop-sign': 'alert danger octagon' };
const oval = (x, y, a, b) => `M${n(x - a)} ${n(y)}a${n(a)} ${n(b)} 0 1 0 ${n(2 * a)} 0a${n(a)} ${n(b)} 0 1 0 ${n(-2 * a)} 0z`;
const SHAPES = {
  // A path that starts with a small m would go on from the one before it here. What follows that first point stays relative.
  path: ({ d }) => d.trim().replace(/^m\s*(-?(?:\d+\.?\d*|\.\d+))(?:\s*,\s*|\s+|(?=-))(-?(?:\d+\.?\d*|\.\d+))\s*(?=([-\d.])?)/, (_, x, y, more) => `M${x} ${y}${more ? 'l' : ''}`),
  circle: (a) => oval(+a.cx, +a.cy, +a.r, +a.r), ellipse: (a) => oval(+a.cx, +a.cy, +a.rx, +a.ry),
  line: (a) => `M${n(a.x1)} ${n(a.y1)}L${n(a.x2)} ${n(a.y2)}`,
  polyline: ({ points }) => `M${points.trim()}`, polygon: ({ points }) => `M${points.trim()}z`,
  rect: ({ x = 0, y = 0, width: w, height: h, rx, ry }) => {
    const r = Math.min(+(rx ?? ry ?? 0), w / 2, h / 2), turn = (dx, dy) => (r ? `a${n(r)} ${n(r)} 0 0 1 ${n(dx * r)} ${n(dy * r)}` : '');
    return `M${n(+x + r)} ${n(y)}h${n(w - 2 * r)}${turn(1, 1)}v${n(h - 2 * r)}${turn(-1, 1)}h${n(2 * r - w)}${turn(-1, -1)}v${n(2 * r - h)}${turn(1, -1)}z`;
  },
};
// A dot no wider than the line is solid already.
function drawing(name) {
  const svg = fs.readFileSync(path.join(from, 'icons', `${name}.svg`), 'utf8').replace(/<!--[^]*?-->/g, '');
  return [...svg.matchAll(/<([a-z]+)\b([^>]*?)\/?>/g)].filter((m) => m[1] !== 'svg').map(([, shape, rest]) => {
    const a = Object.fromEntries([...rest.matchAll(/([\w-]+)="([^"]*)"/g)].map((m) => [m[1], m[2]]));
    if (!SHAPES[shape] || a.transform || (a.fill && !(shape === 'circle' && a.r <= 1))) throw new Error(`${name}: can’t make a path of <${shape}${rest}>`);
    return SHAPES[shape](a);
  }).join('');
}

const groups = {}, more = {}, words = {}, seen = new Set(), used = new Set();
for (const line of fs.readFileSync(new URL('list.txt', here), 'utf8').split('\n').filter((l) => l && !l.startsWith('#'))) {
  const [group, list] = line.split(': ');
  groups[group] = list.split(' ').map((one) => {
    const [, name, how, other] = /^([^=~]+)(?:([=~])(.+))?$/.exec(one), theirs = how === '=' ? other : null;
    if (!/^[a-z][a-z0-9]*(-[a-z0-9]+)*$/.test(name) || seen.has(name) || (theirs && used.has(theirs)) || !!theirs === Object.hasOwn(ICONS, name)) throw new Error(`${one}: not one word, here twice, or Hetu’s own`);
    seen.add(name);
    if (theirs) { used.add(theirs); more[name] = drawing(theirs); }
    const like = other || name;
    if (!tags[like] && !WORDS[name]) console.log(`${one}: Lucide has no words for it`);
    words[name] = [...new Set([...(theirs || name).split('-'), ...(tags[like] || WORDS[name]?.split(' ') || [])].map((w) => w.toLowerCase()))].filter((w) => w !== name && /^[a-z][a-z -]*$/.test(w)).slice(0, 12).join(' ');
    return name;
  });
}
const lines = (o) => Object.entries(o).map(([k, v]) => `  ${/\W/.test(k) ? `'${k}'` : k}: '${v}',`).join('\n'), made = '// Made by libs/icons/build.mjs from libs/icons/list.txt. Change the list, not this file.';
fs.writeFileSync(new URL('../../desk/shared/icon-names.js', here), `${made}
/** The icons a card or a board can have, in the groups the picker shows. Only their names: the drawings are in icons.js and more-icons.js. */
export const ICON_GROUPS = Object.fromEntries(Object.entries({
${lines(Object.fromEntries(Object.entries(groups).map(([k, v]) => [k, v.join(' ')])))}
}).map(([group, names]) => [group, names.split(' ')]));
`);
fs.writeFileSync(new URL('../../desk/shared/more-icons.js', here), `${made}
// The drawings are from Lucide ${version} (https://lucide.dev), on the same grid and with the same line as Hetu's own. Its licence:
//
${fs.readFileSync(path.join(from, 'LICENSE'), 'utf8').trim().split('\n').map((l) => `// ${l}`.trimEnd()).join('\n')}

/** The drawings a page fetches only once a card or a board wears one, or the picker is open (icons.js). */
export const MORE_ICONS = {
${lines(more)}
};
/** What else each is found by. */
export const ICON_WORDS = {
${lines(words)}
};
`);
console.log(`${Object.keys(more).length} drawings, ${seen.size} names`);
