// More cards for a socket that takes several: another one like a card that's plugged into it, or a new one of any kind that fits. They're lines in the socket's menu.
//
// The desk hands over what it needs, by the names it has there (wiring.js).
import { portsOf, refusal } from './patch.js';
import { takesOf } from './takes.js';
import { roomsOf } from '../boards/folder.js';
import { ownId } from '../boards/nest.js';
import { GRID } from '../boards/space.js';

/** The most cards that are plugged in to offer another of. */
const LIKE = 3;

export function makeAnother(desk, plug) {
  const { board, held, paneById, iconOf, nameOnFor, openFinder, portPoint, duplicate, joinStep, kinds } = desk;
  const here = (id) => ownId(id) === id; // a card on this very board, not in a board that lies on it

  /** One card of each kind that's plugged in, the first of its kind. Not a chain's way in: it has one. */
  function likes(id, name) {
    const found = new Map();
    for (const c of board().layout.cables) {
      const p = c.to === id && c.in === name && here(c.from) && paneById(c.from);
      if (p && p.app !== 'enter' && !found.has(p.made || p.app)) found.set(p.made || p.app, c);
    }
    return [...found.values()].slice(0, LIKE);
  }
  /** A card like the one this cord comes from, beside it, plugged in the same way. */
  async function like(cord) {
    const [id] = (await duplicate([cord.from])) || [];
    if (id) join({ from: id, out: cord.out, to: cord.to, in: cord.in });
  }
  /** Plug it in, as part of the step that made its card: one undo takes both back. */
  function join(cord) {
    if (!paneById(cord.from) || !paneById(cord.to)) return;
    joinStep();
    plug(cord);
  }
  /** The outlet by which a card would go into this inlet: one named like it first. '' when none fits. */
  function outletFor(pane, id, name) {
    const l = board().layout,
      layout = l.panes.some((p) => p.id === pane.id) ? l : { ...l, panes: [...l.panes, pane] };
    return (
      portsOf(pane)
        .out.filter((o) => !refusal(layout, { from: pane.id, out: o.name, to: id, in: name }))
        .sort((a, b) => (b.name === name) - (a.name === name))[0]?.name || ''
    );
  }
  const finds = (id, name) => ({
    title: 'Find a card to plug in',
    fits: (k) => !!k.pane && !!outletFor({ ...k.pane, id: 'new' }, id, name),
    async make(k, create) {
      const at = portPoint(id, 'in', name),
        p = await create(k, at && { x: at.x, y: at.y - 8 * GRID, free: roomsOf(board().layout) }),
        out = p && paneById(id) && outletFor(p, id, name);
      if (out) join({ from: p.id, out, to: id, in: name });
      return p;
    },
  });

  /** The lines for an inlet's menu: none where one cord takes the place of another, or where nobody said that it takes several. */
  return (id, name) => {
    const p = paneById(id),
      port = p && portsOf(p).in.find((x) => x.name === name);
    if (!port || takesOf(port, p) !== 'many' || !here(id) || held(id)) return [];
    const way = finds(id, name);
    return [
      ...likes(id, name).map((c) => ({
        fix: true,
        label: `Another ${nameOnFor(c.from)}`,
        icon: iconOf(paneById(c.from)),
        onSelect: () => like(c),
      })),
      ...(kinds().some(way.fits)
        ? [{ fix: true, label: 'Add a card…', icon: 'plus', onSelect: () => openFinder(null, null, way) }]
        : []),
    ];
  };
}
