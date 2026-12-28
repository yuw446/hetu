// What an artifact's new ports do to the boards its cards are on (made.js).
import { KEY_IN, portsOf, withoutCircles } from '../../desk/cords/patch.js';
import { isToolCord, toolOf } from '../../desk/agents/uses.js';
import { EMPTY_IN_CORD } from '../agents/new-card.js';
import { firstPorts, isFirst } from './in-cord.js';

/** paneOf(artifact): what a card copies from it. hostOf(email, key): the host a saved API key goes to. */
export function makePortsOn({ paneOf, hostOf }) {
  /** An artifact's new ports on one layout: its cards get them, and the cords that no longer fit come out (into gone). Answers
   *  those that a card which was empty had at sockets it doesn't have any more. */
  return function portsOn(e, had, next, layout, gone) {
    const first = isFirst(had, next),
      moved = []; // the cords of a card that was empty, which go to the sockets of its first code
    for (const p of layout.panes)
      if (p.made === had.id) {
        if (first) moved.push(...firstPorts(layout, p, next.ports));
        else if (next.code === EMPTY_IN_CORD && had.code !== next.code) p.off = true; // back to when nothing was made
        Object.assign(p, paneOf(next));
      }
    // A cord needs its port, of the same type at both ends.
    const type = (id, side, name) =>
      portsOf(layout.panes.find((p) => p.id === id))[side].find((p) => p.name === name)?.type;
    layout.cables = layout.cables.filter((c) => {
      const t = type(c.from, 'out', c.out),
        into = type(c.to, 'in', c.in),
        ok = isToolCord(layout, c)
          ? !!toolOf(layout, c.from)
          : [c.from, c.to].some((x) => x.includes('.'))
            ? !!(t || into) || !layout.panes.some((p) => p.id === c.from || p.id === c.to)
            : !!t && t === into;
      if (!ok) gone.push(c);
      return ok;
    });
    // A socket of another type can turn a circle that was allowed, of touch say, into one that isn't. The cords that close it come out.
    const kept = withoutCircles(layout);
    gone.push(...layout.cables.filter((c) => !kept.includes(c)));
    layout.cables = kept;
    // A key stays plugged in for as long as the code still asks its service. New code needs a new yes for it (keycards.js).
    layout.cables = layout.cables.filter((c) => {
      const to = layout.panes.find((p) => p.id === c.to),
        key = layout.panes.find((p) => p.id === c.from)?.key,
        ok = c.in !== KEY_IN || to.made !== had.id || !key || next.hosts.includes(hostOf(e, key));
      if (!ok) gone.push(c);
      return ok;
    });
    return moved;
  };
}
