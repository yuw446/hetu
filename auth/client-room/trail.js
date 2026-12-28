// Back and forward in the room: where you stood, on which board, and which way you looked. Like the desk's own (desk/boards/places.js), it's no undo:
// it changes nothing on a board. No page in here, so tests can run it.
const MOST = 60;

/** A place is { board, name, x, z, yaw, pitch }. */
export function makeTrail() {
  let list = [],
    at = -1;
  return {
    /** You went somewhere: from is how you stood until now, and to is where you are. */
    go(from, to) {
      if (at >= 0 && from) list[at] = { ...list[at], ...from };
      list = [...list.slice(0, at + 1), to].slice(-MOST);
      at = list.length - 1;
    },
    /** The place one step back (-1) or on (1), or nothing. there(place): whether its board still exists. */
    ahead(by, there = () => true) {
      for (let i = at + by; list[i]; i += by) if (there(list[i])) return list[i];
      return null;
    },
    /** Take that step. from: how you stand now. */
    step(by, from, there = () => true) {
      const to = this.ahead(by, there);
      if (!to) return null;
      if (from) list[at] = { ...list[at], ...from };
      at = list.indexOf(to);
      return to;
    },
    clear() {
      list = [];
      at = -1;
    },
  };
}
