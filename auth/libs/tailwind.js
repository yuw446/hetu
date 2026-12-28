// Tailwind 3 for a card's page: reads the class names in the page and its code, and writes the styles they need. It's
// Tailwind's own package, with its preflight styles built in where it would read them from disk (build.mjs).
import postcss from 'postcss';
import tailwind from 'tailwindcss';

let sheet, last = '';
/** source: text to look for class names in, besides the page itself. */
export async function style(source = '', { page = false } = {}) {
  const own = [...document.querySelectorAll('style[type="text/tailwindcss"]')].map((s) => s.textContent).join('\n');
  const raw = source + (page ? document.documentElement.outerHTML : '');
  const css = `${own.includes('@tailwind') ? '' : '@tailwind base;@tailwind components;@tailwind utilities;'}\n${own}`;
  const out = (await postcss([tailwind({ ...(window.tailwind?.config || {}), content: [{ raw, extension: 'html' }] })]).process(css, { from: undefined })).css;
  if (out === last) return;
  last = out;
  if (!sheet) { sheet = document.createElement('style'); document.head.prepend(sheet); }
  sheet.textContent = out;
}
/** For a page that loaded Tailwind's script: write the styles, and again when the page changes. */
export function watch() {
  let timer = 0;
  const again = () => style('', { page: true });
  again();
  new MutationObserver(() => { clearTimeout(timer); timer = setTimeout(again, 60); }).observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['class'] });
}
