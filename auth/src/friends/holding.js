// Who has their hands on which card while cards are shown to friends (hands.js): the owner whose keyboard or press is in it, a friend who may write in it, an AI that's changing it.
//   - Only of cards that are shown. Which control it is, and what's typed there, isn't said.
//   - A friend holds a card only because Hetu let them use it: whatever lets them says so with holds(), never their page by itself.
//   - Of an AI friends hear that there is one, and neither its name nor what it says it does. The owner's own desk draws that itself (desk/agents/working.js).
/** called(s, who, own): what a friend is called. works(email): the cards that AIs are working on now, by the owner's ids. */
export function makeHolding({ called, works = () => [] }) {
  /** [{ card, by, name }]: by 'owner', 'ai' or a friend's number. own: for the owner, who sees friends alone, on cards by their own ids. */
  function ofAll(s, own = false) {
    const out = [],
      at = (real, x) => {
        const c = s.cards.find((k) => k.real === real);
        if (c) out.push({ card: own ? c.real : c.id, ...x });
      };
    if (!own && s.holder) at(s.holder, { by: 'owner' });
    for (const [who, real] of s.holders) at(real, { by: s.folk.get(who).n, name: called(s, who, own) });
    if (!own) for (const real of new Set(works(s.email))) at(real, { by: 'ai' });
    return out;
  }
  /** Send what changed, whole: it's a few words. */
  function tell(s) {
    for (const [own, to] of [
      [false, s.streams],
      [true, s.lookers],
    ]) {
      const list = ofAll(s, own),
        key = JSON.stringify(list);
      if ((s.toldHolds[own] ?? '[]') === key) continue;
      s.toldHolds[own] = key;
      to.send({ holds: list });
    }
  }
  return {
    ofAll,
    tell,
    begin(s) {
      s.holders ||= new Map(); // who → the card, by the owner's id
      s.holder ||= '';
      s.toldHolds = {};
    },
    /** The owner's page said which card is in their hands, or none. */
    owner(s, real) {
      s.holder = typeof real === 'string' ? real.slice(0, 64) : '';
    },
    friend(s, who, real) {
      if (real) s.holders.set(who, real);
      else s.holders.delete(who);
    },
  };
}
