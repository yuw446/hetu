// Getting about with the keys: the arrows in a menu that isn't one of menu.js, and the way past the side bar.

/** What the keys can go to in it, from the top. */
export const rowsIn = (menu) =>
  [...menu.querySelectorAll('button, a[href], select')].filter((n) => !n.disabled && n.offsetParent !== null);
/** The row that a key leads to from the one at `at` (-1: none yet), of n. Answers -1 for a key that leads nowhere. */
export function rowFor(key, at, n) {
  if (!n) return -1;
  if (key === 'Home') return 0;
  if (key === 'End') return n - 1;
  if (key === 'ArrowDown') return (at + 1) % n;
  if (key === 'ArrowUp') return at < 0 ? n - 1 : (at - 1 + n) % n;
  return -1;
}
/** For a menu's onkeydown. Tab goes on working as it does everywhere. */
export function menuKeys(e) {
  if (e.target.matches('input, textarea, select')) return;
  const rows = rowsIn(e.currentTarget),
    to = rowFor(e.key, rows.indexOf(document.activeElement), rows.length);
  if (to < 0) return;
  e.preventDefault();
  e.stopPropagation();
  rows[to].focus();
}
/** The first stop of the page: a button that shows once the keys are on it, and leads past all the boards to the first card. phone: whether the cards are
 *  in a list (ui.deck) and not on a board. That gets the keys itself when it has no cards. */
export const skipTo = ({ el }, ui, phone) =>
  el(
    'button',
    {
      type: 'button',
      class: 'skip',
      onclick: () => {
        const place = phone.matches ? ui.deck : ui.stage,
          first = [...place.querySelectorAll('.pane-bar button')].find(
            (n) => n.offsetParent !== null && getComputedStyle(n).visibility !== 'hidden',
          );
        if (first) return first.focus();
        place.tabIndex = -1;
        place.focus();
      },
    },
    'Skip to cards',
  );
