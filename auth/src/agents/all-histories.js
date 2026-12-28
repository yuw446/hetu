// Older content for agents, put together for the server: when a card opened again (../boards/opened-again.js), who may read it (histories.js) and what is given (save-reads.js).
import { makeOpenedAgain } from '../boards/opened-again.js';
import { makeHistories } from './histories.js';
import { makeSaveReads } from './save-reads.js';
import { closedTo } from './xray.js';

/** asker: as in server.js, with kind: asks.kind. shown(email): the boards that friends may see, in a show or shared until that's ended. agents: as in histories.js. outside, secret: as in save-reads.js. */
export function makeAllHistories({ asker, kind, desk, made, shown = () => [], agents, outside, secret }) {
  const { db, there, told, trail, now = Date.now } = asker,
    closed = (e) => closedTo(desk, made, e),
    opened = makeOpenedAgain({
      ...{ db, desk, now },
      shut(e) {
        // Each of these goes over every board, and in a trial (boards/ears.js) nothing of that is kept. So they're asked once here, and not for each card.
        const no = closed(e).now,
          on = new Set(shown(e)),
          theirs = made.strangers(e),
          locked = new Map();
        const off = (b) => {
          if (!locked.has(b.id)) locked.set(b.id, on.has(b.id) || desk.isLocked(e, b.id));
          return locked.get(b.id);
        };
        return (p, b) => off(b) || no(p) || theirs.card(p, b);
      },
    }),
    histories = makeHistories({ db, desk, made, kind, opened, closed, shown, agents, there, told, trail, now }),
    { read, tool } = makeSaveReads({ db, histories, outside, secret, trail, now });
  return {
    ...histories,
    read,
    tool,
    opened,
    /** Once all the parts are there that say whether a card is closed. */
    begin() {
      desk.onClosing(opened.note);
      opened.begin();
    },
  };
}
