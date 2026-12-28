// A card that was made for a wish: which cards Claude Code read before it wrote the code (src/agents/new-card.js). What was on them can be in that code.
const count = (ids) => `${ids.length} ${ids.length === 1 ? 'card' : 'cards'}`;

/** What asks the bar of the AIs' suggestions (board-gate.js) to show one of them, by its id. It's here since a card asks too, and may be there before the bar is. */
export const SEE = 'hetu-suggested';
/** In a question for a site or a key. ids: the cards, or nothing. */
export const readBefore = (ids) =>
  ids?.length ? ` Its code was written after reading ${count(ids)} on this board.` : '';

/** Beside "Use it": how many, and their names on a press. name(id): a card's name, or nothing for one that's gone. */
export function readFor(el, ids, name) {
  if (!ids?.length) return null;
  const names = el('span', { hidden: true }, `: ${ids.map((id) => name(id) || 'a card that’s gone').join(', ')}`),
    all = el(
      'button',
      {
        type: 'button',
        class: 'talk-word',
        'aria-expanded': 'false',
        onclick: () => {
          names.hidden = !names.hidden;
          all.setAttribute('aria-expanded', String(!names.hidden));
        },
      },
      count(ids),
    );
  return el('span', { class: 'read-for' }, 'It read ', all, ' on this board', names, '.');
}

/** The same as a line in the card's chat. desk: { has(id), name(id) }, as in talks.js. */
export const readLine = (el, icon, ids, desk) =>
  ids?.length
    ? el(
        'p',
        { class: 'talk-reach' },
        icon('eye'),
        readFor(el, ids, (id) => desk.has(id) && desk.name(id)),
      )
    : null;

export const listed = (all) => all.map((x, i) => (i ? (i < all.length - 1 ? ', ' : ' and ') : '') + x).join('');
/** Which other boards it read from, before a press on what it suggests: names, or nothing. */
export const farSaid = (names) =>
  names?.length ? `It read from ${listed(names)}${names.length > 1 ? '' : ', another board'}.` : '';
export const farLine = (el, icon, names) =>
  names?.length ? el('p', { class: 'talk-reach' }, icon('eye'), el('span', {}, farSaid(names))) : null;
/** What goes along with a press: what a run may then read on other boards. may: [{ name, on }], as named.js has it. who: 'It' or 'Each card’s run'. */
export const mayLine = (el, icon, may, who) =>
  may?.length
    ? el(
        'p',
        { class: 'talk-reach' },
        icon('eye'),
        el(
          'span',
          {},
          `${who} may read ${listed(may.map((x) => (x.on ? `${x.name} on ${x.on}` : `all of ${x.name}`)))}.`,
        ),
      )
    : null;
