// Whether using a card may change or send something. Claude Code on a computer gets only cards that don't (ai-takes.js), so this errs on the side of yes.
import { changesRows, workers } from '../../desk/agents/uses.js';

/** spot: a card that's switched on, as live() in uses.js gives it: { b, p, row, offs }. lamps: the cards that lead to real ones, as a Map or Set of ids. */
export const mayWrite = ({ b, p, row, offs }, lamps) =>
  p.app === 'slider' ||
  row.may === 'change' ||
  offs.length > 0 ||
  workers(b.layout, p.id).some((w) => lamps.has(w.id)) ||
  changesRows(
    b.layout,
    workers(b.layout, p.id).map((w) => w.id),
  ).length > 0;
