// Where a friend's caret is in a note they may write in (writing.js), while cards are shown: a line and a place in it, for the owner's pages alone.
//   - Other friends don't hear of it. Neither does an AI, and it's in no log.
//   - One a friend, the last one. It goes when they leave the note, when their page closes, or after 30 seconds without a word from it.
//   - Only its place is said: words come with the note itself, once they're saved.
export const STAYS = 30_000;
const OFTEN = 10, // places one friend may send in a second
  MOST = 100_000;
const whole = (n) => (Number.isInteger(n) && n >= 0 ? Math.min(n, MOST) : null);

/** called(s, who): what the owner reads as a friend's name. numberOf(s, who): the number that gives their colour. */
export function makeCarets({ called, numberOf, now = Date.now }) {
  const ofAll = (s) =>
    [...(s.carets || [])]
      .filter(([, x]) => s.cards.some((c) => c.real === x.card && c.may))
      .map(([who, x]) => ({ card: x.card, by: numberOf(s, who), name: called(s, who), at: x.at }));
  function tell(s) {
    const list = ofAll(s),
      key = JSON.stringify(list);
    if ((s.toldCarets ?? '[]') === key) return;
    s.toldCarets = key;
    s.lookers.send({ carets: list });
  }
  function gone(s, who) {
    if (s.carets?.delete(who)) tell(s);
  }
  return {
    ofAll,
    tell,
    gone,
    begin(s) {
      s.carets ||= new Map(); // who → { card, at: [line, column], until, room, filled }
    },
    /** A friend's page says where it is, in a card they may write in: [line, column], or nothing once it's nowhere. real: the owner's id for the card. False when that's too often. */
    at(s, who, real, at) {
      const t = now(),
        had = s.carets.get(who),
        room = Math.min(OFTEN, (had?.room ?? OFTEN) + ((t - (had?.filled ?? t)) / 1000) * OFTEN),
        [line, column] = Array.isArray(at) ? at.map(whole) : [];
      if (line === undefined || line === null || column === undefined || column === null) {
        if (had?.card === real) gone(s, who); // or they went on to another
        return true;
      }
      if (room < 1) return false;
      s.carets.set(who, { card: real, at: [line, column], until: t + STAYS, room: room - 1, filled: t });
      tell(s);
      return true;
    },
    tick(s) {
      for (const [who, x] of s.carets) if (x.until <= now()) s.carets.delete(who);
      tell(s);
    },
  };
}
