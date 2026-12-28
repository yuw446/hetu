// Writes ../../THIRD-PARTY.md: whose code comes with Hetu, and its licences. Run it after changing a version in any package.json below this folder:
//   for d in . viewers writer reader; do (cd $d && npm ci --ignore-scripts); done && node notices.mjs
// A test (../test/system/notices.test.js) says when it was forgotten. It names every package that's installed for building, also one of which nothing ends up in a built file.
import fs from 'node:fs';
import path from 'node:path';

const here = new URL('./', import.meta.url).pathname, desk = path.join(here, '../desk');
/** Only run while building, and never part of what's built. */
export const TOOLS = /^(@?esbuild(\/|$)|@napi-rs\/|fsevents$)/;
export const FOLDERS = ['.', 'viewers', 'writer', 'reader'];
/** The packages of a lock file: [{ name, version, license, at }]. */
export const packagesIn = (dir) => Object.entries(JSON.parse(fs.readFileSync(path.join(here, dir, 'package-lock.json'), 'utf8')).packages)
  .filter(([at]) => at).map(([at, p]) => ({ name: at.replace(/^.*node_modules\//, ''), version: p.version, license: p.license, at: path.join(here, dir, at) }))
  .filter((p) => !TOOLS.test(p.name));

/** What came another way than through npm, or is kept beside its own licence: [what, where, licence, the file with its text]. */
export const OTHERS = [
  ['Pure Data (libpd) and its library', 'auth/desk/pd', 'Standard Improved BSD', 'pd/LICENSE'],
  ['MediaPipe Tasks Vision 1.5.0 and EfficientDet-Lite0, by Google', 'auth/desk/seeing', 'Apache-2.0', 'seeing/LICENSE'],
  ['The word table made from potion-multilingual-128M (MinishLab) and bge-m3 (BAAI)', 'auth/desk/meaning', 'MIT', 'meaning/LICENSE'],
  ['The font Outfit', 'auth/desk/fonts/outfit.woff2', 'OFL-1.1', 'fonts/outfit-OFL.txt'],
  ['The font Shrikhand', 'auth/desk/fonts/shrikhand.woff2', 'OFL-1.1', 'fonts/shrikhand-OFL.txt'],
];

if (process.argv[1] === new URL(import.meta.url).pathname) {
  const texts = new Map(), none = [];
  for (const p of FOLDERS.flatMap(packagesIn)) {
    if (!fs.existsSync(p.at)) throw new Error(`${p.name} isn't installed`);
    const files = fs.readdirSync(p.at).filter((f) => /^(licen[cs]e|copying|notice)/i.test(f) && fs.statSync(path.join(p.at, f)).isFile()).sort();
    const text = files.map((f) => fs.readFileSync(path.join(p.at, f), 'utf8').replace(/\r/g, '').trim()).join('\n\n');
    const id = `${p.name} ${p.version}`;
    if (!text) { const { author } = JSON.parse(fs.readFileSync(path.join(p.at, 'package.json'), 'utf8')); none.push(`- ${id}: ${p.license}${author ? `, ${author.name ?? String(author).replace(/\s*[<(].*/, '')}` : ''}`); continue; }
    const one = texts.get(text) ?? { license: p.license, ids: new Set() };
    one.ids.add(id); texts.set(text, one);
  }
  const all = [...texts].map(([text, { license, ids }]) => ({ text, license, ids: [...ids].sort() })).sort((a, b) => (a.ids[0] < b.ids[0] ? -1 : 1));
  const fence = (t) => (t.includes('```') ? '~~~~' : '```');
  fs.writeFileSync(path.join(here, '../../THIRD-PARTY.md'), `# Other people's work in Hetu

Hetu's own licence doesn't cover what's here: each part keeps its own. Made by \`auth/libs/notices.mjs\`; don't change it by hand.

## Kept beside their licence

${OTHERS.map(([what, where, licence, file]) => { if (!fs.existsSync(path.join(desk, file))) throw new Error(file); return `- ${what} (\`${where}\`): ${licence}, \`auth/desk/${file}\``; }).join('\n')}
- Many icons are Lucide's (\`auth/desk/shared/more-icons.js\`): ISC, in that file.
- The certificates of Hue bridges (\`auth/client-go/hue-roots.pem\`) are from hb-hue-tools: Apache-2.0.

The client for one's own computer is built with Go and, on the Mac, purego and Node, which carry licences of their own; the Mac app has Node's inside.

## Built into \`auth/desk/libs\`, \`auth/desk/viewers\`, \`auth/desk/writer\` and \`auth/src/libs\`

${all.map(({ ids, license, text }) => `### ${ids.join(', ')}\n\n${license}\n\n${fence(text)}\n${text}\n${fence(text)}`).join('\n\n')}

## Without a licence text of their own

${none.sort().join('\n')}
`);
  console.log(`${all.length} texts, ${none.length} packages without one`);
}
