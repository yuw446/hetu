// What ends a show, or takes something out of it, without anyone pressing anything (shows.js): looked at every 2 seconds.
const HOUR = 60 * 60_000;
/** After this long without a word from the owner's page, what was last seen there goes too. */
export const KEPT = HOUR;

/** The end time, a sign-out, a cut-off, a mark on a card, and pages that don't read. Answers tick(ended), ended(email, id, why) being for the log.
 *  A board that stays shared ends only when its owner says so, so there it's the people who are looked at: whether each may still be in. */
export function makeEnding({ shows, stop, may, check, isHere, writing, hands, door, stays, mayOf, now }) {
  function levels(s) {
    for (const who of s.people.keys()) {
      const is = mayOf(s, who),
        text = JSON.stringify(is);
      if (s.mays.get(who) === text) continue;
      s.mays.set(who, text);
      if (!is.notes) writing.gone(s, who);
      s.streams.tell((g) => g.who === who, { may: is });
    }
  }
  return function tick(ended = () => {}) {
    for (const s of [...shows.values()]) {
      const why = stays ? '' : s.until <= now() ? 'time' : !may(s.email) || !s.still() ? 'signed-out' : '';
      if (why) {
        const x = stop(s.email, why);
        ended(s.email, x.id, why);
        continue;
      }
      if (stays) door.sweep(s);
      check(s); // rows, items and mail reach cards without a change to a board
      if (!s.cards.length && !stays) {
        const x = stop(s.email, 'no-cards');
        ended(s.email, x.id, 'no-cards');
        continue;
      }
      if (s.said && !isHere(s) && s.told !== s.said) {
        s.told = s.said;
        s.streams.send({ here: false });
      }
      if (s.said && now() - s.said > KEPT && s.state.size) {
        s.state.clear();
        s.streams.send({ again: true });
      }
      if (s.what.together) levels(s);
      writing.tick(s);
      s.streams.tick();
      hands.tick(s);
    }
  };
}
