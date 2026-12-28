// Which cards on a board are at work, by what they say of themselves in their look (the classes on their panes): for their glow (../cords/tracing.js) and for the bar
// that lists what runs (../agents/jobs.js).
import { isFolder } from './folder.js';

/** These say "working" for as long as they're on, for days maybe. */
const STAYS_ON = new Set(['timer', 'arrival', 'hook', 'usage', 'browser']),
  LIGHTS = new Set(['homelight', 'lights']); // they glow while they're on, and are nothing to wait for

/** The cards that glow. node(id): a card's pane, if it's in the page. */
export const glowing = (layout, node) =>
  layout.panes.filter((p) => {
    const c = node(p.id)?.classList;
    return (
      !!c &&
      !isFolder(p) &&
      (c.contains('recording') || c.contains('in-use') || (c.contains('working') && !STAYS_ON.has(p.app)))
    );
  });
/** { works, stays }: the ids of the cards that will be done, and of those that go on until someone turns them off. */
export function busyIn(layout, node) {
  const works = [],
    stays = [];
  for (const p of layout.panes) {
    const c = node(p.id)?.classList;
    if (!c || isFolder(p)) continue;
    if (c.contains('recording') || (c.contains('working') && (STAYS_ON.has(p.app) || LIGHTS.has(p.app))))
      stays.push(p.id);
    else if (c.contains('working') || c.contains('in-use')) works.push(p.id);
  }
  return { works, stays };
}
