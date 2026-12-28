// What's closed to AIs is asked for by nearly everything: each chat, each tool, each look for work (../agents/agent.js, every ten seconds). Working it
// out goes over every cord of every board, several times for each private card, and the whole server waits meanwhile. So an answer is kept
// until anything at all is written in the database.
//
// - Any write counts, whatever it was for: nobody has to remember to say that a mark, a board or a yes changed.
// - Inside a transaction nothing is kept or taken from here: steps that are only tried out (ears.js) are taken back, and what they closed with them.
// - An answer is kept for a second at most, for what goes by the clock alone.
const KEEP = 1000,
  PEOPLE = 20;

/** once(what, email, work): what work() answers, worked out again only when something was written since. It's shared, so whoever gets it doesn't change it. */
export function makeOnce({ db, now = () => performance.now() }) {
  const here = db.prepare('SELECT total_changes() AS n'), // by this server
    others = db.prepare('PRAGMA data_version'); // by another program on the same file
  const stand = () => `${here.get().n} ${others.get().data_version}`,
    kept = new Map(); // email → { stand, at, answers }
  return function once(what, email, work) {
    if (db.isTransaction) return work();
    const is = stand();
    let mine = kept.get(email);
    if (mine?.stand !== is || now() - mine.at > KEEP) {
      mine = { stand: is, at: now(), answers: new Map() };
      kept.delete(email);
      kept.set(email, mine);
      if (kept.size > PEOPLE) kept.delete(kept.keys().next().value);
    }
    if (mine.answers.has(what)) return mine.answers.get(what);
    const answer = work();
    if (stand() === is) mine.answers.set(what, answer); // work that wrote something is done again, as the first time told it more
    return answer;
  };
}
