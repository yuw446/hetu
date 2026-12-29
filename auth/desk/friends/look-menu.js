// The menu of a card that's only to look at, on the page of who works together on somebody else's board (shown.js): how it's seen, and its cords. The rest of a card's menu is its owner's.
import { group } from '../boards/fixed.js';
import { came } from './came.js';

/** Null for any other card. folded: it's only its bar now. wide: "Fill the window". cords: what plugs it in. */
export const lookMenu = (p, { folded, collapse, wide, cords }) =>
  came.has(p.id)
    ? [
        wide,
        {
          label: folded ? 'Open this card' : 'Collapse to its bar',
          icon: folded ? 'unfold' : 'fold',
          onSelect: () => collapse([p.id], !folded),
        },
        group('Connect', 'cord', cords),
      ].filter(Boolean)
    : null;
