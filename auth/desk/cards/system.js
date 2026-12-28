// System cards: Hetu itself on a board. Each shows one page of Settings as it is there, live: the mods in use in this browser, how the server is
// doing, or the computers paired with Hetu. One shows the agents trusted now (trust.js), and stays on the System board. The board holds only which one, never what it says, so no agent can read it there. What asks a
// question in Settings asks the same one here, since both are drawn by the same code.
import { computersPart } from '../settings/computers.js';
import { performancePart } from '../settings/performance.js';
import { windowParts } from '../settings/window.js';
import { mappingsOf } from '../cords/text-kinds.js';
import { SHOWS, homeOnly } from './system-rules.js';

/** h: the desk's helpers. mods(): what mods.js made, or null until it's here. settings(page, from): open Settings there. trust(): what trust.js made, once it's here. home(): whether the open board is the System board. made(): their custom cards. */
export function makeSystem(h, { mods, settings, trust, home, made }) {
  const { el, fill, iconButton } = h,
    waiting = new Set(), // cards to draw again when the mods change
    maps = new Set(); // and those that show what turns into what

  function view(p) {
    const shows = SHOWS[p.shows],
      heard = el('p', { class: 'sr-only', role: 'status' }),
      hear = (text) => {
        heard.textContent = text;
      };
    if (!shows)
      return el(
        'div',
        { class: 'gone' },
        el('p', {}, 'This card is from a newer version of Hetu. Reload the page to see it.'),
      );
    if (homeOnly(p) && !home())
      return el('div', { class: 'gone' }, el('p', {}, 'This card works only on the System board. You can close it.'));
    const parts = windowParts({ el, iconButton, hear }),
      its = { el, fill, iconButton, hear, ...parts, info: (id, ...rest) => parts.info(`${id}-${p.id}`, ...rest) };
    const look = el('div', { class: 'card-look text system-look' }),
      said = el('span', { class: 'card-said' }),
      bar = el('div', { class: 'card-bar' }, said);
    const root = el('div', { class: `card-root system-${p.shows}` }, look, bar, heard);
    if (shows.page)
      bar.append(iconButton('gear', `${shows.name} in Settings`, (e) => settings(shows.page, e.currentTarget))); // the first stands at the right end
    if (p.shows === 'performance') {
      const part = performancePart(its);
      fill(look, part.view);
      part.load();
    }
    if (p.shows === 'computers') {
      const part = computersPart(its);
      fill(look, part.view);
      bar.append(part.add, part.about);
    }
    if (p.shows === 'trust')
      trust().then(
        (t) => t.card({ root, look, said, bar, info: its.info }),
        () => {
          fill(look, el('p', { class: 'card-empty' }, 'This didn’t arrive. Reload the page to try again.'));
        },
      );
    if (p.shows === 'mappings') {
      const its = { root, look, said, shown: '' };
      maps.add(its);
      drawMap(its);
    }
    if (p.shows === 'mods') {
      const draw = () => {
        const m = mods();
        if (m) m.card({ fill, look, said, bar });
      };
      waiting.add({ root, draw });
      draw();
    }
    return root;
  }
  /** What their custom cards turn into what, a line for each card. */
  function drawMap(v) {
    const rows = mappingsOf(made()),
      key = JSON.stringify(rows);
    if (key === v.shown) return;
    v.shown = key;
    const cards = Map.groupBy(rows, (r) => r.card);
    fill(
      v.look,
      rows.length
        ? el(
            'ul',
            { class: 'system-list system-maps' },
            [...cards].map(([name, list]) =>
              el(
                'li',
                {},
                el('b', {}, name),
                [...Map.groupBy(list, (r) => r.from)].map(([from, x]) =>
                  el('span', {}, `${from} to ${x.map((r) => r.to).join(', ')}`),
                ),
              ),
            ),
          )
        : el('p', { class: 'card-empty' }, 'None of your custom cards turns one kind of thing into another yet.'),
    );
    v.said.textContent = rows.length ? `${rows.length} mapping${rows.length === 1 ? '' : 's'}, by their sockets` : '';
  }
  /** Their cards may have changed: called whenever something goes along the cords. */
  function mapped() {
    for (const v of maps) {
      if (v.root.isConnected) v.seen = true;
      else if (v.seen) {
        maps.delete(v);
        continue;
      }
      drawMap(v);
    }
  }
  /** Which mods are in use has changed, or they're here now. */
  function changed() {
    for (const w of waiting) {
      if (w.root.isConnected) w.seen = true;
      else if (w.seen) {
        waiting.delete(w);
        continue;
      }
      w.draw();
    }
  }
  return { view, changed, mapped };
}
