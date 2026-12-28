// How the desk's server ends for an update: cards and Claude Code already at work get a minute to finish, so that nothing paid for is thrown away and done again.
// Nothing new begins meanwhile. What waits is kept in the database, and goes on with the new server. One that takes longer is cut off, as before.
import { update } from './halt.js';

const AGENT = 'agent'; // whose a message is while Claude Code is on it (agent.js)

/** What system/stopping.js takes. ai, wishes: as in server.js. */
export const goodEnd = ({ ai, wishes, most = 60_000 }) => ({
  most,
  ending() {
    update.coming = true;
  },
  busy: () =>
    !!ai?.atWork() ||
    !!wishes?.people().some((email) => wishes.onCards(email).some((w) => w.state === 'taken' && w.conn === AGENT)),
});
