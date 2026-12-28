// Hetu's own reading of the web, put together: Web page cards (web-page.js), and searching (web-search.js), for the server and its Source cards.
import { webPages } from './web-page.js';
import { makeSearches } from './web-search.js';
import { github, makeSources } from './sources.js';

/** ours: this Hetu's hosts, { home, site }. sites: which hosts an owner blocked (custom/sites.js). way: what holds for all that goes out (system/gate.js). tokenFor(email): the key for GitHub. get, send, now: tests give their own. Answers { pages, searches, sources }: sources.js with all it can read. */
export function makeWeb({ db, desk, auth, keys, sites, way, ours, trail, askOf, tokenFor, get, send, now }) {
  const together = auth.profiles.together,
    cardAt = (email, id) =>
      desk
        .list(email)
        .flatMap((b) => b.layout.panes)
        .find((p) => p.id === id),
    pages = webPages({ db, cardAt, together, ...ours, trail, way, get, now }),
    searches = makeSearches({
      ...{ db, desk, keys, trail, way, together, pages, askOf, send, now },
      isOwner: auth.isOwner,
      closed: sites.closed,
      ours: Object.values(ours),
    });
  const kinds = { github: github({ tokenFor }), web: pages, search: searches.source };
  return { pages, searches, sources: makeSources({ db, way, now, kinds }) };
}
