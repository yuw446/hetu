// The cards of "Share live…" (friends-window.js): which ones friends see, and what goes along with each.
import { siteRow } from '../settings/site-rows.js';
import { fontsOf, fontsSay } from '../settings/site-care.js';
import { makeAlong } from './along.js';

const named = (list) => {
  const all = [...new Set(list)];
  return all.length > 3 ? `${all.slice(0, 2).join(', ')} and ${all.length - 2} more cards` : all.join(' and ');
};

/** what: the window's choices, changed here. behind, cards: what it was opened from. seen(): the last look. live(): how it stands. less(body): take something away at once. soon(ms): look again. */
export function makeCardList({ el, fill, what, behind, cards, seen, live, less, soon }) {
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
  const along = makeAlong({ el, what, box, named: (ids) => named(ids), mayWrite, soon: (ms) => soon(ms) });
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
              ? [`Shown as new: ${named(c.after)} ${new Set(c.after).size > 1 ? 'aren’t' : 'isn’t'} included`]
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
  function draw() {
    const open = new Set([...list.querySelectorAll('details[open][data-key]')].map((n) => n.dataset.key)),
      at = list.contains(document.activeElement) ? document.activeElement.dataset.key : '';
    const can = seen().cards.filter((c) => !c.why),
      near = can.filter((c) => c.on || c.note || (c.near && !cards)), // a note is never ticked by itself, so it's in sight
      rest = can.filter((c) => !near.includes(c)),
      lacks = can.filter((c) => c.on && c.after?.length && !c.keeps),
      all = () => {
        what.cards = can.map((c) => c.id);
        if (what.together) what.writes = can.filter((c) => c.note).map((c) => c.id);
        soon(0);
      },
      cant = (c) => siteRow({ el }, { key: `row ${c.id}`, name: c.name, hot: c.why, sum: [] }),
      asked = seen().cards.filter((c) => c.why && (c.id === behind || cards?.includes(c.id))), // what it was opened for is never folded away
      not = seen().cards.filter((c) => c.why && !asked.includes(c));
    fill(
      list,
      el('h3', {}, 'Cards they see', el('small', {}, `${can.filter((c) => c.on).length} of ${seen().cards.length}`)),
      el(
        'p',
        { class: 'site-stays' },
        `Friends get the ticked cards and no trace of the others. Their browser gets each card’s code and the names of its sockets too.${what.together ? ' Cards they add are shown to everyone here.' : ''}`,
      ),
      lacks.length
        ? el(
            'p',
            { class: 'show-lacks' },
            `${named(lacks.map((c) => c.title || c.name))} ${lacks.length > 1 ? 'need' : 'needs'} ${named(lacks.flatMap((c) => c.after))}, which friends don’t see, so ${lacks.length > 1 ? 'they start' : 'it starts'} empty there. Tick what’s missing too.`,
          )
        : null,
      can.some((c) => !c.on) && can.length > 1
        ? el(
            'button',
            { type: 'button', class: 'plain show-all', 'data-key': 'all', onclick: all },
            `Tick all ${can.length} that can be shown`,
          )
        : null,
      el('div', {}, ...asked.map(cant), ...near.map(row)),
      ...[
        [rest, `${rest.length} more on this board`, row, 'others'],
        [not, not.length === 1 ? '1 card can’t be shown' : `${not.length} cards can’t be shown`, cant, 'not'],
      ].map(([all, label, draw, key]) =>
        all.length
          ? el('details', { class: 'site-fold', 'data-key': key }, el('summary', {}, label), ...all.map(draw))
          : null,
      ),
      el(
        'p',
        { class: 'site-stays' },
        'An AI that may change this board can also change what friends see. New code in a card waits until you press Update.',
      ),
    );
    for (const n of list.querySelectorAll('details[data-key]')) n.open = open.has(n.dataset.key);
    if (at) list.querySelector(`[data-key="${CSS.escape(at)}"]`)?.focus();
  }
  return { el: list, draw };
}
