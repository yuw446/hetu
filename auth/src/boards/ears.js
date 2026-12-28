// Whoever hears that someone's boards were saved, and how a change is tried out: done on the boards as they are, and taken back at once.
//
// What hears a save is of two kinds. One works out what is closed to agents, and only writes that in the database. It hears every save, a tried
// one too, since the next step has to stand to it. The others act: they end a question that waits, tell the log, free a key. They hear a save only
// once it stays. Which kind it is has to be said, and nothing is tried out while one hasn't.

/** db: the desk's. rules(email): the one that works out what's closed. forget(email): drop what's remembered of these boards. */
export function makeEars({ db, rules, forget }) {
  const ears = [];
  let quiet = false,
    unsaid = 0;
  const low = (email) => String(email).toLowerCase();
  /** Someone's boards were saved. */
  function hear(email) {
    rules(low(email));
    if (quiet) return;
    // The boards are saved by now. When one of these goes wrong the others still hear of it, and whoever saved isn't told that it failed.
    for (const fn of ears)
      try {
        fn(low(email));
      } catch (err) {
        console.error('after a save:', err);
      }
  }
  /** fn(email) is called after any of a person's boards is saved or removed, or what a Semantic card on one is asked. kind: 'acts'. */
  function onChange(fn, kind) {
    ears.push(fn);
    if (kind !== 'acts') unsaid++;
  }
  function apart(email, fn, stays) {
    if (quiet) throw new Error('One thing is tried out at a time.');
    if (unsaid)
      throw new Error('Something that hears a save hasn’t said that it acts (ears.js), so nothing can be tried out.');
    db.exec('SAVEPOINT apart');
    quiet = true;
    let done = false;
    try {
      const r = fn();
      if (typeof r?.then === 'function') throw new Error('Nothing that waits can be tried out.');
      done = stays;
      return r;
    } finally {
      quiet = false;
      db.exec(done ? 'RELEASE apart' : 'ROLLBACK TO apart; RELEASE apart');
      forget(low(email));
      if (done) hear(email);
    }
  }
  return {
    hear,
    onChange,
    /** What fn answers, with all it did to this person's boards taken back. fn may not wait for anything. */
    trying: (email, fn) => apart(email, fn, false),
    /** All that fn does, or none when it throws, and told of once at the end. */
    asOne: (email, fn) => apart(email, fn, true),
  };
}
