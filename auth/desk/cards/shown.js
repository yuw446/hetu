// With Stable layout off, a card whose picture the next card shows as well folds to its bar by itself: a webcam plugged into a filter
// is the same picture twice. No page in here, only the rules, so tests can run them; showOnce in desk.js does what they answer.
//
// It happens as the first such cord is plugged in, and it opens again when the last one goes. In between nothing is done, so one that was
// opened by hand stays open, and one that was collapsed by hand (true, 'brief') stays that. collapsed: 'aside' says that it was done here.
import { coverOf } from '../boards/folder.js';

/** Cards that are only a picture once they're on: what they're set to is there before that, or a press away on their bar. A filter or a
 *  custom card isn't one, since it's also where its slider or its buttons are, and its own picture is another than the next card's. */
export const PICTURES = new Set(['camera', 'screen', 'media']);
/** Cards that show the video plugged into them, large. A Lights card shows a room, and a custom card may show anything. */
const SHOWS = new Set(['filter', 'capture', 'spot']);

const shownOn = (l, id) =>
  l.cables
    .filter((c) => c.from === id && c.out === 'video')
    .map((c) => l.panes.find((p) => p.id === c.to))
    .filter((p) => SHOWS.has(p?.app));
const inSight = (l, p) => !p.off && (!p.collapsed || p.collapsed === 'brief') && !coverOf(l, p);

/** What folds or opens by itself after cords or cards changed: [[pane id, 'aside' or false]]. was, now: { panes, cables } before and after. */
export function foldsAfter(was, now) {
  const out = [];
  for (const p of now.panes)
    if (PICTURES.has(p.app) && !p.empty) {
      const on = shownOn(now, p.id);
      if (p.collapsed === 'aside' && !on.length) out.push([p.id, false]);
      else if (!p.collapsed && !coverOf(now, p) && !shownOn(was, p.id).length && on.some((z) => inSight(now, z)))
        out.push([p.id, 'aside']);
    }
  return out;
}
