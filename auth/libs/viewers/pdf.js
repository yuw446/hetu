import { wire } from './wire.js';
import * as pdf from 'pdfjs-dist/build/pdf.min.mjs';
import worker from 'worker';
import { canvasSize, MOST_PAGES, MOST_TEXT, MOST_UNPACKED } from './bounds.js';

const PATIENCE = 30_000;   // ms for one page: a file can be made so that drawing it never ends
// PDF.js draws a page bit by bit, each at the browser's next picture. None comes while the card is out of view, and a page that waits
// for one would look like a page that never ends.
window.requestAnimationFrame = (go) => setTimeout(() => go(performance.now()));
let far = 1, again = () => {};
const zoom = (by) => { far = Math.min(4, Math.max(1, far * by)); again(); };

addEventListener('wheel', (e) => { if (e.ctrlKey || e.metaKey) { e.preventDefault(); zoom(Math.exp(-e.deltaY / 200)); } }, { passive: false });

wire(async ({ bytes }, tell) => {
  const at = URL.createObjectURL(new Blob([worker], { type: 'text/javascript' })), w = new Worker(at);
  pdf.GlobalWorkerOptions.workerPort = w;
  let over = false;
  const stop = (why) => { if (!over) { over = true; w.terminate(); tell({ failed: why }); } };
  const soon = (work) => {
    let t;
    return Promise.race([work, new Promise((_, no) => {
      const late = () => { if (document.hidden) { t = setTimeout(late, PATIENCE); return; } stop('took too long'); no(new Error('took too long')); };
      t = setTimeout(late, PATIENCE);
    })]).finally(() => clearTimeout(t));
  };
  // No forms with code in them, nothing fetched, no pictures of a size no screen has. The page's rules would refuse the first two as well.
  const doc = await soon(pdf.getDocument({ data: bytes, isEvalSupported: false, enableXfa: false, useWasm: false, useWorkerFetch: false, disableAutoFetch: true, disableStream: true, useSystemFonts: true,
    maxImageSize: MOST_UNPACKED / 4, canvasMaxAreaInBytes: 64 * 1024 * 1024, verbosity: 0 }).promise);
  const many = doc.numPages, shown = Math.min(many, MOST_PAGES), box = document.createElement('main'), pages = [];
  document.body.append(box);
  const first = (await soon(doc.getPage(1))).getViewport({ scale: 1 });

  // Only the pages in view hold a picture: a long file's would fill an iPad's memory.
  const near = new Set(), look = new IntersectionObserver((all) => { for (const x of all) { if (x.isIntersecting) { near.add(x.target); paint(x.target); } else { near.delete(x.target); x.target.job?.cancel(); x.target.at = 0; x.target.replaceChildren(); } } }, { rootMargin: '600px' });
  async function paint(node) {
    const wide = Math.round((document.documentElement.clientWidth - 24) * far);
    if (over || wide <= 0 || node.at === wide) return;
    node.job?.cancel(); node.at = wide;
    try {
      const page = await soon(doc.getPage(node.n)), one = page.getViewport({ scale: 1 }), size = canvasSize(wide, wide * one.height / one.width, Math.min(2, devicePixelRatio));
      if (node.at !== wide) return;
      node.style.aspectRatio = `${one.width} / ${one.height}`;
      const c = document.createElement('canvas'); c.width = size.w; c.height = size.h;
      node.job = page.render({ canvas: c, viewport: page.getViewport({ scale: wide / one.width * size.by }) });
      await soon(node.job.promise);
      if (node.at === wide) node.replaceChildren(c);
    } catch (e) { if (e?.name !== 'RenderingCancelledException' && !over) { node.classList.add('bad'); node.textContent = 'This page can’t be shown.'; } }
  }
  again = () => { const el = document.scrollingElement, h = el.scrollHeight, y = (el.scrollTop + innerHeight / 2) / h; box.style.width = `${far * 100}%`; el.scrollTop = y * el.scrollHeight - innerHeight / 2; for (const d of near) paint(d); };
  for (let n = 1; n <= shown; n++) {
    const d = document.createElement('div');
    d.n = n; d.className = 'page'; d.style.aspectRatio = `${first.width} / ${first.height}`; d.setAttribute('role', 'img'); d.setAttribute('aria-label', `Page ${n}`);
    pages.push(d); box.append(d);
  }
  await paint(pages[0]);
  if (over) throw new Error('took too long');
  for (const d of pages) look.observe(d);
  let wait; new ResizeObserver(() => { clearTimeout(wait); wait = setTimeout(() => { for (const d of near) paint(d); }, 120); }).observe(document.documentElement);

  // The words, for the card's outlet, after the first page is there to look at.
  (async () => {
    let text = '';
    for (let n = 1; n <= shown && text.length < MOST_TEXT; n++) { const t = await soon((await soon(doc.getPage(n))).getTextContent()); text += `${t.items.map((i) => `${i.str ?? ''}${i.hasEOL ? '\n' : ''}`).join('')}\n\n`; }
    tell({ text: text.trim().slice(0, MOST_TEXT) });
  })().catch(() => { if (!over) tell({ text: '' }); });
  return { says: `${many} page${many === 1 ? '' : 's'}${many > shown ? `, the first ${shown} shown` : ''}` };
}, { closer: () => zoom(1.25), away: () => zoom(0.8) });
