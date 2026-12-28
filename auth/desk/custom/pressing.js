// Presses on questions that are drawn again and again while a board loads (access.js). A question takes no press until it has stood for a moment, so none lands on what
// wasn't there yet. What's drawn anew but says the same in the same place has stood since it first came, so its buttons go on taking presses.
// Only the rules are in here, so tests can run them.

export const HOLD = 600; // ms a question must have stood when it's pressed
const NEAR = 4; // px
const same = (a, b) => a.every((n, i) => Math.abs(n - b[i]) <= NEAR);

/** now: the clock that events have. frame: calls back when the page is next painted. Until then nobody has seen what was drawn. */
export function makeStanding({ now = () => performance.now(), frame = (f) => requestAnimationFrame(f) } = {}) {
  let buttons = new Map(),
    listed = new Map();
  const fresh = (at) => {
    const one = { since: Infinity, at };
    frame(() => {
      one.since = Math.min(one.since, now());
    });
    return one;
  };
  const long = (one, at) => !!one && at - one.since >= HOLD;
  return {
    /** What the page has now. buttons: [{ key: what a press on it means, at: [x, y, width, height] }]. lists: the keys of what one press on all of them covers. */
    drawn(theButtons, lists = []) {
      buttons = new Map(
        theButtons.map(({ key, at }) => {
          const old = buttons.get(key);
          return [key, old && same(old.at, at) ? old : fresh(at)];
        }),
      );
      listed = new Map(lists.map((key) => [key, listed.get(key) || fresh()]));
    },
    /** Whether a press on this button, made at that time, was meant for it. */
    takes: (key, at) => long(buttons.get(key), at),
    /** Whether a press on it counts by now. */
    stands: (key) => long(buttons.get(key), now()),
    /** Whether this was on the list long enough by then to be covered. */
    covers: (key, at) => long(listed.get(key), at),
  };
}

/** Presses that take a while, one after the other in the order they came. does(job): carries one out. changed(): one was done, or all are. */
export function makeLine({ does, changed }) {
  let jobs = [],
    now = null;
  async function go() {
    while (jobs.length) {
      now = jobs.shift();
      await does(now);
      now = null;
      changed();
    }
  }
  const find = (key) => (now?.key === key ? now : jobs.find((j) => j.key === key)),
    has = (key) => !!find(key);
  return {
    has,
    /** The press under way or waiting with this key, or undefined. */
    find,
    /** What a button with this key is drawn with: it stays held while its press is carried out, also when it's drawn anew, and what moves on it goes on from where it was. */
    held(key) {
      const job = find(key);
      return job && { 'aria-busy': 'true', style: { '--busy-for': `${Math.round(performance.now() - job.since)}ms` } };
    },
    busy: () => !!now,
    /** job: { key, card }. The same press again while it waits is the same press. */
    add(job) {
      if (has(job.key)) return;
      jobs.push({ ...job, since: performance.now() });
      if (!now) go();
    },
    /** They said no to this card since: what still waits for it is off. */
    drop(card) {
      jobs = jobs.filter((j) => j.card !== card);
    },
  };
}
