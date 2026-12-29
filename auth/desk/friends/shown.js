// A Semantic, API call, Picture, Video or File card on the page of who works together on somebody else's board: what it came to, only to look at (came.js). What it was asked isn't here.
import { render } from '../notes/markdown.js';
import { tableOf } from '../cards/file-shown.js';
import { came } from './came.js';

export const SHOWN = new Set(['ai', 'api', 'paint', 'shot', 'file']);
const NONE = {
  ai: 'No answer yet',
  api: 'No answer yet',
  paint: 'No picture yet',
  shot: 'No clip yet',
  file: 'No file yet',
};

/** JSON in lines, so that it can be read. All else as it is. */
const inLines = (text) => {
  try {
    const v = JSON.parse(text);
    return v && typeof v === 'object' ? JSON.stringify(v, null, 2) : text;
  } catch {
    return text;
  }
};

/** The desk's helpers, and changed(): what it gives on is new. */
export function makeShown({ el, fill }, { changed }) {
  const cards = new Map(); // card → draws it anew
  /** The words of an answer, or a table, a text or code of a file. */
  function wordsOf({ text, as }, name) {
    if (as === 'csv' || as === 'tsv') {
      const table = tableOf(el, text, `${name}.${as}`);
      if (table) return { class: 'shown-table', node: table.node };
    }
    return as === 'plain'
      ? { class: 'text', node: el('pre', { class: 'shown-plain' }, inLines(text)) }
      : { class: 'text', node: el('div', { class: 'notes-view ai-text' }, render(text, {})) };
  }
  function view(p) {
    const name = p.name || 'Card',
      look = el('div', { class: 'card-look' }),
      said = el('p', { class: 'card-said', role: 'status' }),
      bar = el('div', { class: 'card-bar', hidden: true }, said);
    let had = '';
    function draw() {
      const is = came.of(p.id),
        key = JSON.stringify(is);
      if (key === had) return;
      had = key;
      const at = look.scrollTop,
        kind = is && ['picture', 'video', 'sound'].find((k) => is[k]),
        // Which one it is goes along, so that a new one is asked for.
        src = kind && `card/${p.id}?${is[kind]}`,
        gone = () => {
          look.className = 'card-look';
          fill(look, el('p', { class: 'card-empty' }, 'It can’t be shown in this browser.'));
        };
      bar.hidden = !is?.cut;
      said.textContent = is?.cut ? 'The rest is too long to show here' : '';
      if (!is) {
        look.className = 'card-look';
        fill(look, el('p', { class: 'card-empty' }, NONE[p.app]));
      } else if (kind === 'picture') {
        look.className = 'card-look full';
        fill(look, el('img', { src, alt: name, draggable: 'false', onerror: gone }));
      } else if (kind === 'video') {
        look.className = 'card-look full';
        fill(
          look,
          el('video', {
            src,
            controls: true,
            playsinline: true,
            preload: 'metadata',
            'aria-label': name,
            onerror: gone,
          }),
        );
      } else if (kind === 'sound') {
        look.className = 'card-look';
        fill(look, el('audio', { src, controls: true, preload: 'metadata', 'aria-label': name, onerror: gone }));
      } else {
        const words = wordsOf(is, name);
        look.className = `card-look ${words.class}`;
        fill(look, words.node);
        look.scrollTop = at;
      }
    }
    cards.set(p.id, draw);
    draw();
    return el('div', { class: 'card-root shown-card' }, look, bar);
  }
  came.onChange((ids) => {
    for (const id of ids) cards.get(id)?.();
    changed();
  });
  return { view };
}
