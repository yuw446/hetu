// Builds the viewers of File cards into ../../desk/viewers, one compressed file each. Run it after changing a file here or a
// version: npm ci --ignore-scripts && npm run build. The built files are committed, so the server installs nothing. When one
// changes, so must the number in its address: VERSION in ../../src/viewers.js and VIEWERS in ../../desk/file.js.
// They read files from anywhere, so look for new holes in pdfjs-dist and three (npm audit) at each release. PDF.js has to stay
// at 6.2.108 or newer (CVE-2026-16633).
import esbuild from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { MOST_UNPACKED } from './bounds.js';

const out = new URL('../../desk/viewers/', import.meta.url), here = (f) => new URL(`node_modules/${f}`, import.meta.url).pathname;
fs.mkdirSync(out, { recursive: true });
const usual = { bundle: true, write: false, minify: true, format: 'iife', platform: 'browser', target: 'es2022', logLevel: 'error', legalComments: 'inline' };

/** PDF.js's worker as one plain script, in a string: a sealed page can't start a worker that's a module. What a stream in a PDF
 *  unpacks to gets a limit, which PDF.js has no setting for. A place that isn't there any more stops the build. */
const LIMITS = [
  ['  ensureBuffer(requested) {\n    const buffer = this.buffer;\n', `  ensureBuffer(requested) {\n    if (requested > ${MOST_UNPACKED}) throw new Error('Too big unpacked');\n    const buffer = this.buffer;\n`],
  ['        totalLength += chunk.byteLength;\n', `        totalLength += chunk.byteLength;\n        if (totalLength > ${MOST_UNPACKED}) { reader.cancel().catch(() => {}); throw new Error('Too big unpacked'); }\n`],
];
/** Some checks (bounds.js) go inside three.js's loaders, on what they read themselves: a file read twice can be read in two ways.
 *  [the check, where it goes, what stands there then]. */
const CHECKS = {
  '3MFLoader.js': [
    ['checkXml', "parseFromString( fileText, 'application/xml' )", "parseFromString( checkXml( fileText ), 'application/xml' )"],
    ['checkXml', "parseFromString( relsFileText, 'application/xml' )", "parseFromString( checkXml( relsFileText ), 'application/xml' )"],
    ['check3mf', '\t\tconst objects = buildObjects( data3mf );\n', '\t\tcheck3mf( data3mf );\n\t\tconst objects = buildObjects( data3mf );\n'],
  ],
  'GLTFLoader.js': [['checkPicture', 'pending = Promise.resolve( sourceURI ).then(', 'pending = Promise.resolve( sourceURI ).then( checkPicture ).then(']],
  'PLYLoader.js': [['checkPly', 'const header = parseHeader( headerText, headerLength );', 'const header = checkPly( parseHeader( headerText, headerLength ), data.byteLength );']],
};
const checks = { name: 'checks', setup(b) {
  b.onLoad({ filter: /examples[\\/]jsm[\\/]loaders[\\/](3MF|GLTF|PLY)Loader\.js$/ }, ({ path: file }) => {
    const all = CHECKS[path.basename(file)];
    let code = fs.readFileSync(file, 'utf8');
    for (const [, was, now] of all) { if (code.split(was).length !== 2) throw new Error(`three.js changed where a check goes:\n${was}`); code = code.replace(was, () => now); }
    return { contents: `import { ${[...new Set(all.map(([name]) => name))].join(', ')} } from ${JSON.stringify(new URL('bounds.js', import.meta.url).pathname)};\n${code}`, loader: 'js', resolveDir: path.dirname(file) };
  });
} };
const worker = { name: 'worker', setup(b) {
  b.onResolve({ filter: /^worker$/ }, () => ({ path: 'worker', namespace: 'worker' }));
  b.onLoad({ filter: /.*/, namespace: 'worker' }, async () => {
    let code = fs.readFileSync(here('pdfjs-dist/build/pdf.worker.mjs'), 'utf8');
    for (const [was, now] of LIMITS) { if (code.split(was).length !== 2) throw new Error(`PDF.js changed where a limit goes:\n${was}`); code = code.replace(was, () => now); }
    const made = await esbuild.build({ ...usual, stdin: { contents: code, resolveDir: here('pdfjs-dist/build'), loader: 'js' }, define: { 'import.meta.url': '"blob:x"' } });
    return { contents: made.outputFiles[0].text, loader: 'text' };
  });
} };
for (const name of ['model', 'pdf']) {
  const js = (await esbuild.build({ ...usual, entryPoints: [`${name}.js`], plugins: [worker, checks], define: { 'import.meta.url': '""' } })).outputFiles[0].contents, gz = zlib.gzipSync(js, { level: 9 });
  fs.writeFileSync(new URL(`${name}.js.gz`, out), gz);
  console.log(`${name}: ${Math.round(js.length / 1024)}K, ${Math.round(gz.length / 1024)}K compressed`);
}
