// What Hetu does by itself at set times, put together from the server's parts: the routines (routines.js) and the security check (security-check.js).
import { makeAllowed } from './allowed.js';
import { seenByOthers } from './routine-tabs.js';
import { makeRoutines } from './routines.js';
import { makeSecurityCheck } from './security-check.js';

/** Only owners have these, and only while they may sign in. */
const mayOf = (auth) => (email) => auth.maySignIn(email) && auth.isOwner(email);

/** The routines. at: the server's parts, by the names they have there. late(): the ones by which others see a board, which are there only later. */
export function routinesOf(at, late) {
  const { db, desk, made, clients, trail, live, halted, agent, auth, boardGate } = at;
  return makeRoutines({
    ...{ db, desk, made, clients, trail, told: live.poke, halted: halted.at, forgets: agent.forgets },
    ...{ mayOn: boardGate.users.ofChats, seenBy: (email) => seenByOthers(late(), email), may: mayOf(auth) },
  });
}

/** The server's parts with the list of what's allowed, and with what runs by itself as `standing`: the routines, and the check, which reads all of them. */
export function withChecks(all, { db, halted }) {
  const hetu = { ...all, allowed: makeAllowed(all) };
  if (!all.routines) return hetu;
  const safety = makeSecurityCheck(hetu, {
    ...{ db, halted, trail: all.trail, told: all.live.poke },
    may: mayOf(all.auth),
  });
  all.undoing?.onWent(safety.wentIn);
  return { ...hetu, standing: { routines: all.routines, safety } };
}
