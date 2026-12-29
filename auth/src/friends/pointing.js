// What a friend who's watching can send to whoever shows them cards: a question to come and look at one of those cards (boards/looks.js), and a request for one
// (visitor-wishes.js). Both are a card they already see, and a few words of their own. They name nothing the friend isn't shown, and all the friend hears back is
// whether the other went there, accepted the request or said that it's done.
const bad = (status, error) => ({ status, error });

/** latest(s): what's shown now, since an Update makes it anew. looks: from makeLooks, wishes: from makeVisitorWishes, or null when there's no such way. */
export function makePointing({ looks = null, wishes = null, latest = (s) => s }) {
  /** The card a friend means, by the id their page has for it: { at }, or { no }. me: { s, guest }, whose cookie it was. */
  function meant({ s, guest }, card) {
    if (guest.owner) return { no: bad(403, 'This is your own preview. Your friends can do this.') };
    // Somebody let in by the key alone has no address, so the limits for each friend wouldn't hold them, and the owner couldn't see who it is.
    if (guest.key) return { no: bad(403, 'With this link you can only watch.') };
    const c = s.cards.find((x) => x.id === card);
    return c
      ? { at: { show: s.id, who: guest.who, board: s.board, card: c.real } }
      : { no: bad(404, 'That card isn’t shown any more.') };
  }
  /** b: { card, why } */
  function point(me, { card, why }) {
    if (!looks) return bad(404, 'You can’t do that here.');
    const { at, no } = meant(me, card);
    if (no) return no;
    return looks.fromFriend(me.s.email, at, why, (state) =>
      me.s.streams.tell((g) => !g.owner && g.who === at.who, { asked: state }),
    );
  }
  /** Whether friends may leave requests on what's shown. */
  const mayWish = (s) => !!wishes && s.what.wishes === true && !s.what.together;
  /** Which of the two this friend's page has. */
  const given = ({ s, guest }) => ({ points: !!looks && !guest.key, wishes: mayWish(s) && !guest.key });
  /** What's said about this friend's requests, with the cards by the ids their page has. */
  const named = (s, talks) =>
    talks.flatMap((x) => {
      const c = latest(s).cards.find((c) => c.real === x.card);
      return c ? [{ ...x, card: c.id }] : [];
    });
  const talks = (s, guest) =>
    wishes && !guest.owner && !guest.key ? named(s, wishes.talksOf(s.email, s.id, guest.who)) : [];
  /** b: { card, words }, or { request, words }: an answer to a comment on one of theirs. */
  function wish(me, { card, words, request }) {
    if (request !== undefined) {
      if (!wishes || me.guest.owner || me.guest.key) return bad(403, 'You can’t answer here.');
      return wishes.reply(me.s.email, { show: me.s.id, who: me.guest.who }, request, words);
    }
    if (!mayWish(me.s)) return bad(404, 'You can’t leave requests here now.');
    const { at, no } = meant(me, card);
    if (no) return no;
    return wishes.leave(me.s.email, at, words, (who, state, said) =>
      me.s.streams.tell(
        (g) => !g.owner && !g.key && g.who === who,
        said ? { talks: named(me.s, said) } : { wished: state },
      ),
    );
  }
  /** What's shown is over, or one friend isn't named any more. */
  function gone(s, who = null) {
    looks?.friendGone(s.id, who);
    wishes?.gone(s.id, who, s.email);
  }
  /** Its owner lets friends leave requests no longer. */
  function less(s) {
    s.what.wishes = false;
    s.streams.send({ wishes: false });
  }
  return { less, point, wish, talks, given, gone };
}
