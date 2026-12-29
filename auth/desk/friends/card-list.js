// The cards of "Share live…" (friends-window.js): which ones friends see, and what goes along with each.
import { siteRow } from '../settings/site-rows.js';
import { fontsOf, fontsSay } from '../settings/site-care.js';
import { makeAlong } from './along.js';
import { resultSays } from './along-result.js';
import { outSays } from './presets.js';

const named = (list) => {
  const all = [...new Set(list)];
  return all.length > 3 ? `${all.slice(0, 2).join(', ')} and ${all.length - 2} more cards` : all.join(' and ');
};

/** what: the window's choices, changed here. behind, cards: what it was opened from. seen(): the last look. live(): how it stands. less(body): take something away at once. soon(ms): look again. presets: from presets.js. */
export function makeCardList({ el, info, fill, what, behind, cards, seen, live, less, soon, presets }) {
  const list = el('div', { class: 'site-out' }, el('p', { role: 'status' }, 'Looking at what they’d see…'));
  const box = (key, checked, name, change) =>
    el('input', {
      type: 'checkbox',
      'data-key': key,
      checked,
      'aria-label': name,
      onchange: (e) => change(e.currentTarget.checked),
    });
  async function tick(id, on) {
    const were =
      what.cards ||
      seen()
        .cards.filter((c) => c.on)
        .map((c) => c.id);
    what.cards = on ? [...were, id] : were.filter((x) => x !== id);
    if (on && what.together && seen().cards.find((c) => c.id === id)?.note) what.writes = [...(what.writes || []), id];
    if (!on && live()?.cards.includes(id)) await less({ cards: [id] });
    soon(0);
  }
  async function mayWrite(id, on) {
    what.writes = on ? [...(what.writes || []), id] : (what.writes || []).filter((x) => x !== id);
    if (!on && live()?.cards.includes(id)) await less({ writes: [id] });
    soon(0);
  }
  const along = makeAlong({ el, info, what, box, named: (ids) => named(ids), mayWrite, soon: (ms) => soon(ms) });
  const row = (c) => {
    const fonts = c.on ? fontsOf(c).length : 0,
      held = live()?.held.includes(c.id);
    return siteRow(
      { el },
      {
        key: `row ${c.id}`,
        name: c.title || c.name,
        hot: held
          ? 'Held back since a hidden card led to it. Look at what it saved, then press Update'
          : fonts
            ? fontsSay(fonts)
            : '',
        sum: !c.on
          ? ['Not shown']
          : c.note
            ? [c.writes ? 'Live, and friends may write in it' : 'Live, only to read']
            : c.after?.length && !c.keeps
              ? [
                  `Shown ${c.result ? 'empty' : 'as new'}: ${named(c.after)} ${new Set(c.after).size > 1 ? 'aren’t' : 'isn’t'} included`,
                ]
              : c.result
                ? [resultSays(c)]
                : ['Live, with what it saved']
                    .slice(0, 'keeps' in c ? 1 : 0)
                    .concat('keeps' in c ? [] : [`${c.kind}, live`]),
        tick: el(
          'label',
          { class: 'site-pick' },
          box(`card ${c.id}`, c.on, c.title || c.name, (on) => tick(c.id, on)),
        ),
        kids: c.on ? along(c) : [],
      },
    );
  };
  const fold = (all, label, draw, key) =>
    el('details', { class: 'site-fold', 'data-key': key }, el('summary', {}, label), ...all.map(draw));
  function draw() {
    const open = new Set([...list.querySelectorAll('details[open][data-key]')].map((n) => n.dataset.key)),
      reads = list.querySelector('.card-info > [aria-expanded="true"]')?.getAttribute('aria-describedby'), // the info text that's open
      at = list.contains(document.activeElement) ? document.activeElement.dataset.key : '';
    const can = seen().cards.filter((c) => !c.why),
      near = can.filter((c) => c.on || c.note || (c.near && !cards)), // a note is never ticked by itself, so it's in sight
      rest = can.filter((c) => !near.includes(c)),
      lacks = can.filter((c) => c.on && c.after?.length && !c.keeps),
      cant = (c) => siteRow({ el }, { key: `row ${c.id}`, name: c.name, hot: c.why, sum: [] }),
      asked = seen().cards.filter((c) => c.why && (c.id === behind || cards?.includes(c.id))), // what it was opened for is never folded away
      not = seen().cards.filter((c) => c.why && !asked.includes(c));
    fill(
      list,
      el('h3', {}, 'Cards they see', el('small', {}, `${can.filter((c) => c.on).length} of ${seen().cards.length}`)),
      can.length ? presets.row() : null,
      not.length ? fold(not, outSays(not), cant, 'not') : null,
      el(
        'div',
        { class: 'show-more site-stays' },
        el('p', {}, 'Friends see only the ticked cards.'),
        info(
          'show-cards',
          'About what friends get',
          `Their browser gets each ticked card’s code and the names of its sockets too, and no trace of the others.${what.together ? ' Cards they add are shown to everyone here.' : ''} An AI that may change this board can also change what friends see. New code in a card waits until you press Update.`,
        ),
      ),
      lacks.length
        ? el(
            'p',
            { class: 'show-lacks' },
            `${named(lacks.map((c) => c.title || c.name))} ${lacks.length > 1 ? 'start' : 'starts'} empty without ${named(lacks.flatMap((c) => c.after))}, so tick what’s missing too.`,
          )
        : null,
      el('div', {}, ...asked.map(cant), ...near.map(row)),
      rest.length ? fold(rest, `${rest.length} more on this board`, row, 'others') : null,
    );
    for (const n of list.querySelectorAll('details[data-key]')) n.open = open.has(n.dataset.key);
    if (reads) list.querySelector(`[aria-describedby="${CSS.escape(reads)}"]`)?.setAttribute('aria-expanded', 'true');
    if (at) list.querySelector(`[data-key="${CSS.escape(at)}"]`)?.focus();
  }
  return { el: list, draw };
}
