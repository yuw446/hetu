// Showing cards to friends (shows.js), put together for the server once a name leads there: FRIENDS_HOST. By the rules of the websites, so with those only.
import { makeShows } from './shows.js';
import { noteEditor, noteMaker, noteReader } from '../system/readers.js';
import { GONE } from './notes.js';
import { makeWriting } from './writing.js';
import { makeStays } from './stays.js';

/** at: FRIENDS_HOST. site: site.js, or null without websites. host: Hetu's own name. mail(): the sender of emails, once there is one. works(email): the cards AIs are at. log: trail.js. Null when it isn't on. */
export function friendsAt(
  at,
  {
    db,
    site,
    host,
    home,
    prod,
    desk,
    made,
    looks,
    wishes,
    visitors,
    pieces,
    levels,
    sharing,
    live,
    log,
    mail,
    works,
    may,
    shown,
  },
) {
  const name = String(at || '')
    .trim()
    .toLowerCase();
  if (!name || !site) return null;
  const tell = (entry) => log.tell(entry, 'grant'),
    send = async (...email) => (mail() ? mail().friend(...email) : 'Hetu can’t send email yet.'),
    /** stays: for a board that stays shared, else it's the show there is one of. */
    engine = (stays = null) =>
      makeShows({
        ...{ desk, made, looks, wishes, levels, send, works, may, stays, shown: stays ? undefined : shown },
        newNote: noteMaker(pieces),
        binNote: async (email, id) => void (await noteEditor(pieces)?.(email, id, 'bin', {})),
        boards: site.boards,
        writing: makeWriting({
          ...{ host, boards: site.boards, visitors, waits: !!stays },
          ...{ readNote: noteReader(pieces, fetch, GONE), editNote: noteEditor(pieces) },
          ...{ fresh: live.wrote, told: live.poke, tell },
        }),
        origin: /^https?:/.test(name) && !prod ? name : `https://${name}`,
      }),
    shows = makeStays({
      ...{ db, desk, engine, live: engine(), sharing, visitors, levels, may, home, tell, told: live.poke, shown },
      mail: send,
    });
  return { ...shows, tick: () => shows.tick((who, show, why) => tell({ do: 'show-ended', who, show, why })) };
}
