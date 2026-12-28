// "Copy to Work…", in the menus of a board and of its cards. The Hetu menu sets what it does (settings/hetu-menu.js), and the window is work-copy.js.

export const toWork = {
  /** Whether it's there: with Personal open, once Work was opened before. */
  can: () => false,
  /** cards: the ids of the ones to begin with, or null for the whole board. restore: what gets the focus back. */
  open: () => {},
  /** The line in a menu, or null. */
  item: (onSelect, offline = false) =>
    toWork.can() ? { label: 'Copy to Work…', icon: 'work', disabled: offline, onSelect } : null,
};
