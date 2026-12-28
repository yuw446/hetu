// Parts of the Add panel (adding.js): what's in the library, and the panel for somebody who works together on a board of someone else's (friends/visiting.js): the few kinds of card that can be added there, and nothing else.

/** Whether this kind is there for them: S.adds comes from the board's host, and is missing on one's own desk. */
export const few = (S, k) => !S.adds || S.adds.includes(k.key);
/** all: the kinds. row(kind): its row. */
export function addTogether(panel, { el, fill, all, row }) {
  fill(
    panel,
    el('h2', {}, 'Add for everyone here'),
    el(
      'ul',
      {},
      all.map((k) => row(k)),
    ),
  );
  panel.querySelector('button').focus();
}

/** What's in the library, each with a menu to rename it or take it out. */
export const keptRows = ({ all, row, iconButton, menu }) =>
  all
    .filter((k) => k.saved)
    .map((k) => {
      const li = row(k);
      li.classList.add('kept');
      li.append(
        iconButton('more', `More for ${k.name}`, (e) => menu(k.saved, e.currentTarget), { 'aria-haspopup': 'menu' }),
      );
      return li;
    });
