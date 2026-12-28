// Builds the writing box into ../../desk/writer, one compressed file. Run it after changing engine.js, plain.js or a version:
// npm ci --ignore-scripts && npm run build. The built file is committed, so the server installs nothing. When the file
// changes, so must the number in its address: WRITER in ../../src/system/desk-files.js and ENGINE in ../../desk/notes/writer.js.
import esbuild from 'esbuild';
import fs from 'node:fs';
import zlib from 'node:zlib';
const out = new URL('../../desk/writer/', import.meta.url);
fs.mkdirSync(out, { recursive: true });
const js = (await esbuild.build({ entryPoints: ['engine.js'], bundle: true, write: false, minify: true, format: 'esm', legalComments: 'inline', platform: 'browser', target: 'es2022', logLevel: 'error' })).outputFiles[0].contents;
const gz = zlib.gzipSync(js, { level: 9 });
fs.writeFileSync(new URL('engine.js.gz', out), gz);
console.log(`${Math.round(js.length / 1024)}K, ${Math.round(gz.length / 1024)}K compressed`);
