// How often someone who isn't an owner may use the code editor (desk/custom/editor.js). They share one server with its owner, and unpacking,
// reading and building a card's code all happen on its one thread, so it's a little at a time.
const MINUTE = 60_000,
  HOUR = 60 * MINUTE;
const LOOKS = 40; // a minute: what's typed, and the editor's looks for something new
const TRIES = 60; // an hour: code tried or saved
const AT_ONCE = 2,
  WAITING = 8; // unpacked at the same time for all of them together, and how many more may wait

export function makeGuestTurns({ isOwner, now = Date.now }) {
  const people = new Map(); // person → { looks, tries: when each was, busy }
  let running = 0;
  const line = [];
  const none = { looks: [], tries: [], busy: false };
  function of(email) {
    const e = String(email).toLowerCase(),
      t = now();
    for (const [k, p] of people) {
      p.looks = p.looks.filter((x) => x > t - MINUTE);
      p.tries = p.tries.filter((x) => x > t - HOUR);
      if (!p.busy && !p.looks.length && !p.tries.length) people.delete(k);
    }
    if (!people.has(e)) people.set(e, structuredClone(none));
    return people.get(e);
  }
  const no = (error) => ({ status: 429, error });
  return {
    /** Before anything of a request is read: null, or the answer that says why not. */
    look(email) {
      if (isOwner(email)) return null;
      const p = of(email);
      if (p.looks.length >= LOOKS)
        return no('That’s a lot of changes in one minute. What you type is kept again in a moment.');
      p.looks.push(now());
      return null;
    },
    /** Before code is tried or saved. */
    try(email) {
      if (isOwner(email)) return null;
      const p = of(email);
      if (p.tries.length >= TRIES)
        return no('You’ve tried or saved code 60 times in the last hour. Try again later. What you typed is kept.');
      p.tries.push(now());
      return null;
    },
    /** Do this work, one at a time for each of them and two for all. Answers what it does, or { status, error }. */
    async alone(email, work) {
      if (isOwner(email)) return work();
      const p = of(email);
      if (p.busy) return no('Your last change is still being read. Try again in a moment.');
      if (running >= AT_ONCE && line.length >= WAITING) return no('Hetu is busy just now. Try again in a moment.');
      p.busy = true;
      try {
        // A place is handed on, never let go in between, so nobody slips in before those who wait.
        if (running >= AT_ONCE) await new Promise((go) => line.push(go));
        else running++;
        try {
          return await work();
        } finally {
          const next = line.shift();
          if (next) next();
          else running--;
        }
      } finally {
        p.busy = false;
      }
    },
  };
}
