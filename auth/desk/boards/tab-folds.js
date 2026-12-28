// What's folded away among the boards' tabs: which groups, whether the side bar is only its icons,
// whether the rows at its foot are (bar-few.js), and whether the narrow bar opens by itself (bar-peek.js). It goes with the account
// (settings.folded, src/boards/folded.js), so every device shows the same. A window under SMALL wide keeps a side bar of its
// own on the device, since it has no room to spare. So does everything without an account. What a device had
// from before the account kept it shows until the first change.
import { api, OPEN } from '../shared/api.js';

const FOLDED = 'hetu-desk:groups',
  NARROW = 'hetu-desk:side',
  FEW = 'hetu-desk:foot',
  SMALL = 1000;
const onDevice = (key) => {
  try {
    return JSON.parse(localStorage.getItem(key));
  } catch {
    return null;
  }
};
const keep = (key, value) => {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {}
};

/** desk: S, groups(): the groups there are; cacheSave(); saving(by): one more is being saved, or one less; after(): what's being saved to the tabs already, since a new group has to be there first. */
export function makeTabFolds({ S, groups, cacheSave, saving, after }) {
  const small = () => innerWidth < SMALL,
    mine = () => S.settings.folded || {};
  let unsent = null, // stays when it couldn't be sent, and goes with the next change
    sent = Promise.resolve();
  /** Two changes as one, the later on top. */
  const joined = (a, b) => ({
    ...a,
    ...b,
    ...(a?.groups || b?.groups ? { groups: { ...a?.groups, ...b?.groups } } : {}),
  });
  /** here: what this device shows from now on; change: what the server is told. */
  function save(here, change) {
    S.settings.folded = { ...mine(), ...here };
    unsent = joined(unsent, change);
    cacheSave();
    saving(1);
    sent = Promise.all([sent, after()]).then(async () => {
      const now = unsent;
      unsent = null;
      if (now) {
        const r = await api('/desk/api/settings', {
          method: 'PUT',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ folded: now }),
        }).catch(() => null);
        if (!r?.ok) unsent = joined(now, unsent);
      }
      saving(-1);
    });
  }
  /** The ids of the folded groups. */
  const folded = () => (!OPEN && mine().groups) || onDevice(FOLDED) || [];
  /** Keep these as the folded ones. */
  function setFolded(ids) {
    const there = groups().map((g) => g.id),
      was = folded(),
      next = there.filter((id) => ids.includes(id)),
      first = !mine().groups; // then the account hears of all the folded ones, and not that the others are open: another device may have folded them
    keep(FOLDED, next);
    if (OPEN) return;
    const changed = there.filter((id) => was.includes(id) !== next.includes(id) || (first && next.includes(id)));
    if (!changed.length) return;
    save({ groups: next }, { groups: Object.fromEntries(changed.map((id) => [id, next.includes(id)])) });
  }
  const narrow = () => (OPEN || small() ? null : mine().narrow) ?? onDevice(NARROW) ?? small();
  function setNarrow(on) {
    if (OPEN || small()) return keep(NARROW, on);
    save({ narrow: on }, { narrow: on });
  }
  /** Whether the rows at the side bar's foot are one row of icons. */
  const few = () => (OPEN ? null : mine().foot) ?? onDevice(FEW) ?? false;
  function setFew(on) {
    keep(FEW, on);
    if (!OPEN) save({ foot: on }, { foot: on });
  }
  /** Whether the narrow bar opens by itself while it's wanted (bar-peek.js). */
  const peeks = () => (!OPEN && mine().peek) || false;
  const setPeeks = (on) => save({ peek: on }, { peek: on });
  return { folded, setFolded, narrow, setNarrow, few, setFew, peeks, setPeeks };
}
