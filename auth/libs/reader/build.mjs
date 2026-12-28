// Builds the parser (acorn), and what takes TypeScript and JSX out of code first (sucrase), into ../../src/libs/reader.js. Run it
// after changing a version: npm ci --ignore-scripts && npm run build. The built file is committed, so the server installs nothing.
import esbuild from 'esbuild';
import fs from 'node:fs';
const out = new URL('../../src/libs/', import.meta.url);
fs.mkdirSync(out, { recursive: true });
const notes = ['acorn', 'sucrase'].map((x) => `${x} ${JSON.parse(fs.readFileSync(`node_modules/${x}/package.json`)).version}\n${fs.readFileSync(`node_modules/${x}/LICENSE`, 'utf8').trim()}`).join('\n\n');
const js = (await esbuild.build({ stdin: { contents: `export { Parser } from 'acorn'; export { transform } from 'sucrase';`, resolveDir: '.' }, bundle: true, write: false, minify: true, format: 'esm', legalComments: 'none', banner: { js: `/*\n${notes}\n*/` }, platform: 'neutral', mainFields: ['module', 'main'], target: 'es2022', logLevel: 'error' })).outputFiles[0].contents;
fs.writeFileSync(new URL('reader.js', out), js);
console.log(`${Math.round(js.length / 1024)}K`);
