// Back and forward through where they have been on the boards: the rules, with no page in here, so tests can run them (desk.js does the going).
//
// A place is { board, way, card, how, full, cam }. way: the way to the board card they went into (nest.js), or ''. card: the card they were at, as its
// own board knows it, or ''. how: 'chosen' or 'traced' when it was singled out, or ''. full: the card that filled the window, or ''. cam: the view.
//
// It's no undo: going somewhere changes nothing on a board. Neither moving the view nor letting go of a card is a place of its own.
const MOST = 60;
export const LINGERS = 900; // ms at a card before it counts as a place, so that quick presses on the way don't

const onSame = (a, b) => a.board === b.board && a.way === b.way;
export const samePlace = (a, b) => onSame(a, b) && a.card === b.card && a.full === b.full;

/** keep: { get(), set(text) }, where the places wait while the page loads again. */
export function makePlaces({ keep = null } = {}) {
  let list = [],
    at = -1;
  const good = (p) => p && [p.board, p.way, p.card, p.full].every((x) => typeof x === 'string');
  try {
    const had = JSON.parse(keep?.get() || 'null');
    if (Array.isArray(had?.list) && had.list.every(good) && had.list[had.at]) ({ list, at } = had);
  } catch {}
  const save = () => keep?.set(JSON.stringify({ list, at }));
  const put = (i, p) => {
    list = [...list.slice(0, i), p].slice(-MOST);
    at = list.length - 1;
    save();
  };
  return {
    save,
    here: () => list[at] || null,
    get: (i) => list[i] || null,
    /** This is where they are. inSight: the card is still in view, so this view is the one to come back to. */
    be(now, inSight = true) {
      const was = list[at];
      if (!was || !onSame(was, now)) return put(at + 1, now);
      const p = now.card ? now : { ...now, card: was.card, how: '' },
        before = list[at - 1]; // letting go of a card is no step
      // Making a card small again leads back to where it was made large.
      const back = was.full && !p.full && before && onSame(before, p) && (before.card === p.card || !before.card);
      if (back) at--;
      const from = list[at];
      if (samePlace(from, p) || back) {
        list[at] = { ...p, how: p.how || from.how, cam: inSight || !from.cam ? p.cam : from.cam };
        if (back) save();
        return;
      }
      put(!from.card && !p.full ? at : at + 1, p); // the first card on a board belongs to coming there
    },
    /** The places before this one (by: -1) or after it (1), the nearest first, as [index, place]. there(place): whether it still exists. */
    ahead(by, there) {
      const out = [];
      let last = list[at];
      for (let i = at + by; list[i]; i += by)
        if (!samePlace(list[i], last) && there(list[i])) {
          out.push([i, list[i]]);
          last = list[i];
        }
      return out;
    },
    /** They went to one of them. */
    went(i) {
      if (list[i]) {
        at = i;
        save();
      }
    },
  };
}
