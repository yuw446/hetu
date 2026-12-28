// A friend who's watching asks whoever shows them cards to come and look at one of those cards (boards/looks.js). It's the one thing a friend can send: a card
// they already see, and a few words of their own. It names nothing they aren't shown, and all they hear back is whether the other went there.
const bad = (status, error) => ({ status, error });

/** looks: from makeLooks, or null when there's no way to ask. */
export function makePointing({ looks = null }) {
  /** me: { s, guest }, whose cookie it was. b: { card, why }, the card by the id their page has for it. */
  function point({ s, guest }, { card, why }) {
    if (!looks) return bad(404, 'You can’t do that here.');
    if (guest.owner) return bad(403, 'This is your own preview. Your friends can ask you with this.');
    if (guest.key) return bad(403, 'With this link you can only watch.'); // nobody knows who they are
    const c = s.cards.find((x) => x.id === card);
    if (!c) return bad(404, 'That card isn’t shown any more.');
    const at = { show: s.id, who: guest.who, board: s.board, card: c.real };
    return looks.fromFriend(s.email, at, why, (state) =>
      s.streams.tell((g) => !g.owner && g.who === guest.who, { asked: state }),
    );
  }
  /** What's shown is over, or one friend isn't named any more. */
  const gone = (s, who = null) => looks?.friendGone(s.id, who);
  return { point, gone };
}
