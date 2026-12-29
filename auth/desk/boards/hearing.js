// How soon other screens have what's saved here, and this one what's saved elsewhere. Hetu tells each open page as a board is saved (src/agents/live.js), on the line ais.js holds open, and the page
// asks for it then. The look every 4 seconds (syncing.js) stays, for a page without that line.
import { friends } from '../friends/friends.js';
import { WITH } from '../shared/api.js';

const ALONE = 600, // ms after a change until it's saved
  WATCHED = 150, // the same while somebody else has the board open, or they have it on another screen
  MOST = 500, // and while it goes on changing, as under a slider, no longer than this: nginx lets a friend's page through twice a second
  AGAIN = 200,
  TRIES = 5,
  LONGEST = 16_000; // a look gives up after 15 s

/** boards(): those this page has. dirty: the ones not saved yet. look(): take in what changed. busy(): whether the board can't change now, as in a drag. away(): whether it won't for a while. closed(id): one that was closed here. */
export function makeHearing({
  boards,
  dirty,
  look,
  busy,
  away = () => false,
  closed = () => false,
  later = setTimeout,
}) {
  let told = {},
    going = false;
  const missed = {}; // versions that didn't come after all the looks: not asked for again until there's a newer one
  /** What's told of and isn't here. */
  const newer = () =>
    Object.entries(told)
      .filter(
        ([id, version]) =>
          !closed(id) && missed[id] !== version && !(boards().find((b) => b.id === id)?.version >= version),
      )
      .map(([id]) => id);
  async function go() {
    going = true;
    try {
      for (let tries = 0; tries < TRIES && !away();) {
        const ids = newer();
        if (!ids.length) break;
        // One of this page's own on its way: what's told may be just that, and its answer says how the board is.
        if (busy() || ids.some((id) => dirty.has(id))) {
          await new Promise((r) => later(r, AGAIN / 2));
          continue;
        }
        await look();
        if (++tries < TRIES && newer().length) await new Promise((r) => later(r, AGAIN));
        else if (tries === TRIES) for (const id of newer()) missed[id] = told[id];
      }
    } finally {
      told = {};
      going = false;
    }
  }
  return (stamps) => {
    Object.assign(told, stamps);
    return going ? null : go();
  };
}

/** Do it one at a time: asked for while it's under way, it's done once more after that. The first begins at once. */
export function oneByOne(does) {
  let last = null;
  return () => {
    const mine = (last = last ? last.then(does, does) : does()),
      over = () => {
        if (last === mine) last = null;
      };
    mine.then(over, over);
    return mine;
  };
}

/** Looks one after another. Asked for while one is under way, which may have begun before what's sought was there, it's done once more after that, for all who asked meanwhile.
 *  idle, back: at once, as look() itself passes by the first while it's busy, and gives up one that hangs for the second. No look is waited for longer than LONGEST. */
export function inTurn(look, later = setTimeout) {
  let under = null,
    next = null;
  function go(how) {
    const done = Promise.all([under, look(how)]),
      mine = (under = Promise.race([done, new Promise((r) => later(r, LONGEST))])),
      over = () => {
        if (under === mine) under = null;
      };
    mine.then(over, over);
    return mine;
  }
  function after() {
    next = null;
    return go({});
  }
  return (how = {}) => (!under || how.back || how.idle ? go(how) : (next ||= under.then(after, after)));
}

/** When the desk saves: flush() now, flushSoon() a moment after the last change. send(): save what's changed. */
export function makeSaves(desk, send) {
  let since = 0; // when the first change came that isn't sent yet
  const flush = oneByOne(() => {
    since = 0;
    return send();
  });
  return {
    flush,
    flushSoon() {
      clearTimeout(desk.saveTimer);
      since ||= performance.now();
      desk.saveTimer = setTimeout(flush, waitFor(performance.now() - since, WITH || pages > 1 || friends.watched()));
    },
  };
}
/** ms until a change is saved. since: how long there's been something to save. */
export const waitFor = (since, watched) => (watched ? Math.max(0, Math.min(WATCHED, MOST - since)) : ALONE);

let hears = null,
  pages = 1; // theirs that are open now, this one too
export const hearing = {
  /** S, dirty, deleted: the desk's. look(): take in what changed elsewhere. */
  begin({ S, deleted, dirty, look }) {
    hears = makeHearing({
      boards: () => S.boards,
      ...{ dirty, look, busy: () => document.body.classList.contains('dragging') },
      away: () => !!S.focused || document.hidden || S.offline, // the look that comes then has it
      closed: (id) => deleted.has(id),
    });
  },
  /** Boards were saved: { id: version }. */
  told: (stamps) => hears?.(stamps),
  pages: (n) => (pages = n),
};
