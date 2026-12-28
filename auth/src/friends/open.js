// Showing cards to friends (shows.js), put together for the server once a name leads there: FRIENDS_HOST. By the rules of the websites, so with those only.
import { makeShows } from './shows.js';
import { noteEditor, noteMaker, noteReader } from '../system/readers.js';
import { GONE } from './notes.js';
import { makeWriting } from './writing.js';

/** at: FRIENDS_HOST. site: site.js, or null without websites. host: Hetu's own name. mail(): the sender of emails, once there is one. works(email): the cards AIs are at. log: trail.js. Null when it isn't on. */
export function friendsAt(
  at,
  { site, host, prod, desk, made, looks, visitors, pieces, levels, live, log, mail, works, may },
) {
  const name = String(at || '')
    .trim()
    .toLowerCase();
  if (!name || !site) return null;
  const tell = (entry) => log.tell(entry, 'grant'),
    shows = makeShows({
      desk,
      made,
      looks,
      newNote: noteMaker(pieces),
      binNote: async (email, id) => void (await noteEditor(pieces)?.(email, id, 'bin', {})),
      levels,
      boards: site.boards,
      writing: makeWriting({
        ...{ host, boards: site.boards, visitors },
        ...{ readNote: noteReader(pieces, fetch, GONE), editNote: noteEditor(pieces) },
        ...{ fresh: live.wrote, told: live.poke, tell },
      }),
      origin: /^https?:/.test(name) && !prod ? name : `https://${name}`,
      send: async (...email) => (mail() ? mail().friend(...email) : 'Hetu can’t send email yet.'),
      works,
      may,
    });
  return { ...shows, tick: () => shows.tick((who, show, why) => tell({ do: 'show-ended', who, show, why })) };
}
