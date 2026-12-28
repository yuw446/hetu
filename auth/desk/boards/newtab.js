// Opening a board in another tab of the browser, from its menu or with the middle button on its tab, and which board each tab of the browser is at.
//
// ⌘ or Ctrl and a press on a board's tab chooses it (tabs.js), so that doesn't open one.
import { boardLink } from '../shared/links.js';

const HERE = 'hetu-desk:here';
/** The board this tab of the browser is at. Another tab has its own, so loading one again doesn't bring the board of the other. */
export function keepHere(id, store = () => sessionStorage) {
  try {
    store().setItem(HERE, id);
  } catch {}
}
/** The first of these that's one of the boards: what the address asks for, where this tab was, where they were last on this device. */
export function boardAtStart(boards, { asked, last }, store = () => sessionStorage) {
  let here = '';
  try {
    here = store().getItem(HERE);
  } catch {}
  return [asked, here, last].find((id) => id && boards.some((b) => b.id === id)) || boards[0]?.id;
}

/** From the Home Screen or the Dock Hetu has no tabs, and the browser it would open keeps a sign-in of its own. */
const alone = () => navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;

/** S: what the desk knows. can: whether boards here have an address (addresses.js). */
export function makeNewTab({ S, can, behind, endBehind, flash }) {
  const may = () => can() && !alone();
  function open(b) {
    window.open(boardLink(b.id, location.origin), '_blank', 'noopener');
    if (!behind.has(b.id)) return;
    endBehind([b.id]); // or its sound and its cards would run twice
    flash(`“${b.name}” stopped here, since it’s open in the other tab.`);
  }
  const at = (e) => {
    const x =
        e.button === 1 && may() && !S.offline && e.target.closest?.('.tabs :is([data-board], [data-top])')?.dataset,
      id = x && (x.board || x.top);
    return id && S.boards.find((b) => b.id === id);
  };
  document.addEventListener('mousedown', (e) => {
    if (at(e)) e.preventDefault(); // or a list that scrolls would start to, by itself
  });
  document.addEventListener('auxclick', (e) => {
    const b = at(e);
    if (!b) return;
    e.preventDefault();
    open(b);
  });
  return (b) =>
    may() ? { label: 'Open in a new browser tab', icon: 'open', disabled: S.offline, onSelect: () => open(b) } : null;
}
