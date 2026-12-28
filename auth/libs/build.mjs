// Builds the libraries custom cards may import into ../desk/libs, one file each, compressed. Run it after changing a
// version or a file here: npm ci --ignore-scripts && npm run build. The built files are committed, so the server installs nothing.
import esbuild from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
const out = new URL('../desk/libs/', import.meta.url).pathname;
fs.rmSync(out, { recursive: true, force: true }); fs.mkdirSync(out, { recursive: true });

const all = (at) => `export * from '${at}'; export { default } from '${at}';`, names = (at) => `export * from '${at}'; export * as default from '${at}';`;
// name → { code, uses: libraries that have to be in the page before it }
const LIBS = {
  react: { code: `export * from 'react'; export { default } from 'react'; export * from 'react/jsx-runtime';` },
  'react-dom': { code: all('react-dom'), uses: ['react'] },
  'react-dom/client': { code: all('react-dom/client'), uses: ['react', 'react-dom'] },
  recharts: { code: names('recharts'), uses: ['react', 'react-dom'] },
  'lucide-react': { file: 'lucide.js', uses: ['react'] },
  'framer-motion': { code: names('framer-motion'), uses: ['react', 'react-dom'] },
  zustand: { code: `export * from 'zustand'; export * from 'zustand/middleware'; export { create as default } from 'zustand';`, uses: ['react'] },
  d3: { code: names('d3') }, three: { code: names('three') },
  'three/orbit': { code: `export { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';`, uses: ['three'] },
  'chart.js': { code: `import Chart from 'chart.js/auto'; export * from 'chart.js'; export { Chart as default };` },
  lodash: { code: all('lodash') }, mathjs: { code: names('mathjs') }, papaparse: { code: all('papaparse') }, tone: { code: names('tone') },
  plotly: { code: `export { default } from 'plotly.js-dist-min';` },
  clsx: { code: all('clsx') }, 'tailwind-merge': { code: names('tailwind-merge') }, 'class-variance-authority': { code: names('class-variance-authority') }, 'date-fns': { code: names('date-fns') },
  ui: { file: 'ui.jsx', uses: ['react', 'react-dom'] },
  tailwind: { file: 'tailwind.js' }, run: { file: 'run.js' }, apart: { file: 'apart.js' },
};
const shared = { name: 'shared', setup(b) {
  // A library that's in the page already is taken from there, so there's one React and not five.
  b.onResolve({ filter: /^(react|react-dom|three)$/ }, (a) => (b.initialOptions.define.SELF === JSON.stringify(a.path) || (a.path === 'react-dom' && a.importer.includes('react-dom')) ? null : { path: a.path, namespace: 'shared' }));
  b.onLoad({ filter: /.*/, namespace: 'shared' }, (a) => ({ contents: `module.exports = __libs[${JSON.stringify(a.path)}];`, loader: 'js' }));
  // What Tailwind reads from disk or asks of Node.
  b.onLoad({ filter: /tailwindcss\/lib\/corePlugins\.js$/ }, (a) => ({ loader: 'js', contents: fs.readFileSync(a.path, 'utf8').replace(/_fs\.default\.readFileSync\(.*?"utf8"\)/, () => JSON.stringify(fs.readFileSync('node_modules/tailwindcss/lib/css/preflight.css', 'utf8'))) }));
  b.onLoad({ filter: /tailwindcss\/lib\/lib\/load-config\.js$/ }, () => ({ loader: 'js', contents: 'exports.loadConfig=()=>({})' }));
  b.onResolve({ filter: /^(fs|path|url|os|util|module|crypto|worker_threads|source-map-js|jiti|fast-glob|chokidar|perf_hooks|v8|glob-parent|is-glob|postcss-load-config|lilconfig)$/ }, (a) => ({ path: a.path, namespace: 'none' }));
  b.onLoad({ filter: /.*/, namespace: 'none' }, (a) => ({ loader: 'js', contents: a.path === 'path' ? 'const j=(...a)=>a.filter(Boolean).join("/");module.exports={resolve:j,join:j,relative:(a,b)=>b,dirname:(a)=>a,extname:()=>"",isAbsolute:()=>true,sep:"/",basename:(a)=>a}' : a.path === 'fast-glob' ? 'module.exports={generateTasks:()=>[],sync:()=>[]}' : a.path === 'util' ? 'module.exports={deprecate:(f)=>f,inspect:String}' : 'module.exports=new Proxy(function(){},{get:(t,k)=>k==="__esModule"?false:k==="default"?undefined:()=>undefined})' }));
} };
const index = {};
for (const [name, { code, file, uses = [] }] of Object.entries(LIBS)) {
  const js = (await esbuild.build({ ...(file ? { entryPoints: [file] } : { stdin: { contents: code, resolveDir: '.' } }), bundle: true, write: false, minify: true, format: 'iife', globalName: '__lib', legalComments: 'inline', platform: 'browser', target: 'es2022',
    jsx: 'transform', loader: { '.js': 'jsx' }, define: { 'process.env.NODE_ENV': '"production"', 'process.env': '{}', global: 'globalThis', __dirname: '""', __filename: '""', SELF: JSON.stringify(name === 'react-dom/client' ? 'x' : name) }, plugins: [shared], logLevel: 'error' })).outputFiles[0].text;
  // A block, so nothing here is a global but __libs.
  const text = `{const process={env:{},cwd:()=>"/",versions:{},emitWarning(){}};${js.replace(/^(["']use strict["'];)?var __lib=/, 'const __lib=')}(window.__libs??={})[${JSON.stringify(name)}]=__lib;${name === 'ui' ? `__libs.ui_source=${JSON.stringify(fs.readFileSync(file, 'utf8'))};` : ''}}`.replace(/<\/(script)/gi, '<\\/$1').replace(/<!--/g, '<\\!--');
  const at = `${name.replace(/[^a-z0-9.-]/g, '-')}.js.gz`;
  fs.writeFileSync(path.join(out, at), zlib.gzipSync(text, { level: 9 }));
  index[name] = { file: at, uses, size: text.length };
}
fs.writeFileSync(path.join(out, 'index.json'), `${JSON.stringify(index, null, 1)}\n`);
console.log(Object.entries(index).map(([n, x]) => `${n} ${Math.round(x.size / 1024)}K`).join(', '));
