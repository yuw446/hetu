// How it ended last time. A card whose code never ends could freeze the desk, and one that takes too much can bring the whole page down, and again each
// time it opens. So two things are noted in this browser:
//  - each card as it starts, until it runs or the page is left. One that's still noted next time waits for a press of Start.
//  - which cards run on this page, until it's left or hidden. A page that went down couldn't take that back, so next time those cards wait too.
// Chrome and Edge on a computer run cards apart from the desk, but all in one process: there, such code stops the custom
// cards and not the desk, which then offers to start them again. Elsewhere it can stop the page.
const startKey = (id) => `hetu-made-start:${id}`,
  RAN = 'hetu-made-ran:';
export const CRASHED = 'crashed';
const AGAIN = 10 * 60_000, // ms in which a card may lose the graphics card once
  SAME = 2000; // ms within which another canvas of it lost it by the same failure

/** Note a card, or take the note back. how: CRASHED, when the page went down while it ran. */
export const mark = (id, on, how = '1') => {
  try {
    if (on) localStorage.setItem(startKey(id), how);
    else localStorage.removeItem(startKey(id));
  } catch {}
};
/** Why a card waits for a press of Start: '1', CRASHED, or '' when it doesn't. */
export const stuck = (id) => {
  try {
    return localStorage.getItem(startKey(id)) || '';
  } catch {
    return '';
  }
};

/**
 * Which cards run on this page, for the next one. The note has a lock beside it, which the browser lets go when the page ends, however it ends: so a note
 * without its lock is from a page that went down, and one with it is another tab's. Without locks nothing is noted.
 * Answers { note(views), clear(), known }: views, the cards' as in made.js. known, when the cards of a page that went down are marked.
 */
export function makeLastTime({
  disk = () => localStorage,
  locks = globalThis.navigator?.locks,
  hidden = () => document.hidden,
  name = `${RAN}${Math.random().toString(36).slice(2)}`,
} = {}) {
  let free = null, // lets go of the lock
    has = false,
    ids = '';
  const write = () => {
    try {
      if (has && ids) disk().setItem(name, ids);
    } catch {}
  };
  function note(views) {
    if (hidden()) return;
    const all = [...views].filter((v) => v.frame && !v.trial).map((v) => v.id),
      now = all.length ? JSON.stringify(all) : '';
    if (!now) return clear();
    if (!locks || now === ids) return;
    ids = now;
    if (free) return write();
    const held = new Promise((go) => {
      free = go;
    });
    // First the lock, then the note: the other way round, another tab could take this page for one that went down.
    locks
      .request(name, () => {
        has = true;
        write();
        return held;
      })
      .catch(() => {});
  }
  function clear() {
    if (!free) return;
    try {
      disk().removeItem(name);
    } catch {}
    free();
    free = null;
    has = false;
    ids = '';
  }
  async function look() {
    const store = disk(),
      notes = Object.keys(store).filter((k) => k.startsWith(RAN));
    if (!notes.length || !locks) return;
    const { held } = await locks.query(),
      live = new Set(held.map((l) => l.name));
    for (const k of notes.filter((x) => !live.has(x))) {
      const ran = JSON.parse(store.getItem(k) || '[]');
      store.removeItem(k);
      for (const id of ran) mark(id, true, CRASHED);
    }
  }
  return { note, clear, known: look().catch(() => {}) };
}

/** A card lost the graphics card: whether that's the second time in a while. When the browser's graphics fail over and over, the browser itself goes down, so a
 *  card that starts anew each time mustn't go on. */
export function lostTwice(v, now = performance.now()) {
  const after = now - (v.lostAt ?? -Infinity);
  if (after < SAME) return false;
  v.lostAt = now;
  return after < AGAIN;
}
