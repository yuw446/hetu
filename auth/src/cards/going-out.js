// The cards that send something out of Hetu by themselves, set up with what both go by (leads.js): Send webhook (sends.js) and API call (api-calls.js).
import { makeCalls } from './api-calls.js';
import { makeSends } from './sends.js';

/** late(): what's made after these, { ai, packages, uses }. secret: seals the addresses of Send webhook cards. Without keys those are off, since their secret is too. */
export function goingOut({ db, desk, ours, trail, way, made, auth, keys, secret, readNote, late }) {
  const both = {
    ...{ db, desk, ...ours, trail, way },
    stampOf: made.stampOf,
    itemOn: (...a) => late().packages.itemOn(...a),
    readNote: async (email, id) => (auth.isOwner(email) ? readNote(email, id) : null),
    asks: (email) => late().ai?.asks(email) || new Map(),
    strange: (email, card) => late().uses.reached(email, card),
    used: (email, card) => late().uses.forAgents(email, card),
    may: (email) => auth.maySignIn(email) && auth.isOwner(email),
  };
  const sends = keys ? makeSends({ ...both, secret, holds: keys.inside }) : null,
    calls = makeCalls({
      ...both,
      keys,
      holds: (...a) => !!(keys?.inside(...a) || sends?.inside(...a)),
      mine: (email, card) => desk.rowCards(email).has(card),
    });
  return { sends, calls };
}
