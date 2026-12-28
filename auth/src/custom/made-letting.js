// Letting someone else's card run, once its code has been looked at, and taking that back.
import { Trouble } from './bring.js';

export function makeLetting({ q, db, now, bad, who, get, room, bring, fetches, cardsWith }) {
  /** They have seen where a card's code comes from, and lets it run. stamp: the code they were shown, and all that may run. What it
   *  loads from the web is fetched only now. */
  async function letRun(email, id, stamp) {
    const taken = q.yes.get(who(email), id)?.backs || 0; // a yes that was still fetching when it was taken back doesn't count
    const asked = () => {
      const a = get(email, id);
      return !a
        ? bad('This artifact was deleted.', 404)
        : a.stamp !== stamp || (a.backs || 0) !== taken
          ? bad('Its code has changed since. Look at it again.', 409)
          : { status: 200, a };
    };
    const first = asked();
    if (!first.a) return first;
    try {
      if (fetches(email)) await bring.prepare(first.a.code);
      else if (!bring.ready(first.a.code))
        return bad(
          'This card loads something from the web that isn’t on this Hetu yet, and only its owner’s cards can get it.',
          403,
        );
    } catch (err) {
      if (err instanceof Trouble) return bad(err.message);
      throw err;
    }
    const { a, ...r } = asked();
    if (a) {
      q.letGo.run(who(email), id, a.code, JSON.stringify(a.hosts));
      q.said.run(who(email), id, now());
    }
    return r;
  }
  /** They take back what they let run. Someone else's code is held again, in every version and every artifact that has it with the same hosts. Theirs and their agents'
   *  isn't: there it ends the yeses their browsers keep. Answers { cards }, the cards it was for, whose yeses for sites and keys end with it (server.js). */
  function takeBack(email, id, stamp) {
    const e = who(email),
      a = get(e, id);
    if (!a) return bad('This artifact was deleted.', 404);
    if (a.stamp !== stamp) return bad('Its code has changed since. Look at it again.', 409);
    const hosts = JSON.stringify(a.hosts),
      ids = a.given ? q.givenCode.all(e, a.code, hosts).map((r) => r.id) : [a.id];
    db.exec('BEGIN');
    try {
      for (const x of ids) {
        if (a.given) q.holdAll.run(e, x, a.code, hosts);
        q.takeBack.run(e, x);
        room.endMade(e, x);
      }
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
    return { status: 200, cards: cardsWith(e, ids) };
  }
  return { letRun, takeBack };
}
