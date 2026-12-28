// Runs a React file, or a page's module script, in a card. Sucrase turns it into plain JavaScript line for line, so an
// error's line number is the code's own, and import becomes a look in the libraries that src/bring.js put in the page.
import { transform } from 'sucrase';
import { nameOf } from '../src/custom/names.js';

const need = (at) => { const name = nameOf(at), lib = window.__libs[name]; if (!lib) throw new Error(`This card imports "${at}", which Hetu doesn’t have.`); return name === 'lucide-react' ? lib.all : lib; };
const plain = (code) => transform(code, { transforms: ['jsx', 'typescript', 'imports'], jsxRuntime: 'classic', production: true, filePath: 'card.tsx' }).code;
let count = 0;
async function run(code, asked = '') {
  const module = { exports: {} }, key = `__run${++count}`;
  const names = /\bReact\b/.test(asked) || !window.__libs.react ? '' : 'React';
  let done, fail; const ended = new Promise((a, b) => { done = a; fail = b; });
  window[key] = { module, need, done, fail };
  const s = document.createElement('script');
  s.textContent = `(async (require, module, exports${names ? ', React' : ''}) => { try { ${plain(code)}\n; ${key}.done(); } catch (e) { ${key}.fail(e); } })(${key}.need, ${key}.module, ${key}.module.exports${names ? ', __libs.react.default' : ''});\n//# sourceURL=card.tsx`;
  document.head.append(s); s.remove();
  await ended;
  return module.exports;
}
/** What the code imports or names React itself, so ours doesn't clash with it. */
const ownNames = (code) => [...code.matchAll(/^\s*(?:import\s+([^'"]*?)\s+from|(?:const|let|var|function|class)\s+(\w+))/gm)].map((m) => m[1] || m[2]).join(' ');

/** A React file: its default export fills the card. */
export async function react(code) {
  const root = document.getElementById('root'), React = window.__libs.react, { createRoot } = window.__libs['react-dom/client'];
  await window.__libs.tailwind.style(code + (window.__libs.ui_source || ''));
  const App = (await run(code, ownNames(code))).default;
  if (!App) { if (!root.childNodes.length) throw new Error('This file has no "export default", so there’s nothing to show.'); return; }
  createRoot(root).render(React.createElement(App));
}
/** A page's <script type="module">, or one written for Babel. */
export const script = (code) => run(code, ownNames(code));
