import { KEY_IN, portsOf, refusal } from './patch.js';
// The cords of a Switch whose sockets change. One that decides another way has other sockets, and a socket that goes takes its cords along. They're kept
// while the desk is open, so that trying another way and going back puts them back. Not one from a Key card: that is a yes to use a key, and it's asked for again.

export function makeSwitchCords() {
  const kept = new Map(); // a Switch's id → the cords it lost
  /** After a change to Switch p on this layout: its cords that are left, and those that can come back. Answers the board's cords. */
  return function sorted(layout, p) {
    const names = (side) => new Set(portsOf(p)[side].map((x) => x.name)),
      outs = names('out'),
      ins = names('in'),
      fits = (c) => (c.from !== p.id || outs.has(c.out)) && (c.to !== p.id || ins.has(c.in)),
      cables = layout.cables.filter(fits),
      still = [];
    for (const c of kept.get(p.id) || []) {
      const to = layout.panes.find((x) => x.id === c.to),
        there = to && layout.panes.some((x) => x.id === c.from);
      if (!there) continue;
      const taken = cables.some((x) => x.to === c.to && x.in === c.in),
        single = portsOf(to).in.find((x) => x.name === c.in)?.single;
      if (!fits(c)) still.push(c);
      else if (!(taken && single) && !refusal({ ...layout, cables }, c)) cables.push(c);
    }
    kept.set(p.id, [...still, ...layout.cables.filter((c) => !fits(c) && c.in !== KEY_IN)]);
    return cables;
  };
}
