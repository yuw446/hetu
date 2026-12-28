// The browsers on an owner's own computers, put together: what opens one there (client-browser.js), what a card does with it (browsers.js), and
// travel mode, by which one opens without a yes at the computer (../system/travel.js).
import { makeTravel } from '../system/travel.js';
import { makeBrowsers } from './browsers.js';
import { clientBrowser } from './client-browser.js';

/** What makeBrowsers gives, and `travel`: travel mode, or null. auth.check: passkeys (../people/check.js). Without them there's no travel mode, and every opening waits for a yes at the computer. */
export function makeOwnBrowsers({ db, clients, auth, live, desk, trail, by }) {
  const travel = auth.check
      ? makeTravel({ db, clients, keysOf: auth.check.forTravel, trail, changed: live.poke })
      : null,
    provider = clientBrowser({ clients, travel, trail, by });
  const own = makeBrowsers({ provider, trail, onTaken: (email) => desk.mark(email) });
  return {
    ...own,
    travel,
    /** Stop everything (../agents/halt.js): travel mode ends, and so do the pages, also when one of the two fails. */
    allOver(email) {
      try {
        travel?.allOver(email);
      } finally {
        own.allOver(email);
      }
    },
  };
}
