// Showing cards to friends (shows.js), put together for the server once a name leads there: FRIENDS_HOST. By the rules of the websites, so with those only.
import { makeLastTime } from './last-time.js';
import { makeShows } from './shows.js';
import { fileReader, noteEditor, noteMaker, noteReader } from '../system/readers.js';
import { GONE, makeWords } from './notes.js';
import { makeResults } from './results.js';
import { makeWriting } from './writing.js';
import { makeStays } from './stays.js';

/** at: FRIENDS_HOST. site: site.js, or null without websites. host: Hetu's own name. mail(): the sender of emails, once there is one. works(email): the cards AIs are at. ai, shots, calls: () => what holds the last answers, clips and API answers (results.js). dir: a folder for the files friends look at. log: trail.js. Null when it isn't on. */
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
    ai,
    shots,
    calls,
    dir,
    shown,
  },
) {
  const name = String(at || '')
    .trim()
    .toLowerCase();
  if (!name || !site) return null;
  const readNote = noteReader(pieces, fetch, GONE),
    results = makeResults({
      ...{ dir, ai, shots, calls, readNote, readFile: fileReader(pieces) },
      within: makeWords({ host, boards: site.boards, readNote }).within,
    });
  const tell = (entry) => log.tell(entry, 'grant'),
    last = makeLastTime({ db, desk }),
    send = async (...email) => (mail() ? mail().friend(...email) : 'Hetu can’t send email yet.'),
    /** stays: for a board that stays shared, else it's the show there is one of. */
    engine = (stays = null) =>
      makeShows({
        ...{
          desk,
          made,
          looks,
          wishes,
          levels,
          last,
          send,
          works,
          may,
          stays,
          results,
          shown: stays ? undefined : shown,
        },
        newNote: noteMaker(pieces),
        binNote: async (email, id) => void (await noteEditor(pieces)?.(email, id, 'bin', {})),
        boards: site.boards,
        writing: makeWriting({
          ...{ host, boards: site.boards, visitors, waits: !!stays },
          ...{ readNote, editNote: noteEditor(pieces) },
          ...{ fresh: live.wrote, told: live.poke, tell },
        }),
        origin: /^https?:/.test(name) && !prod ? name : `https://${name}`,
      }),
    shows = makeStays({
      ...{ db, desk, engine, live: engine(), sharing, visitors, levels, may, home, tell, told: live.poke, shown },
      mail: send,
    });
  /** Whoever is cut off is out of all that's shown to them, and what they called their own boards goes. */
  const forget = (who) => (shows.forget(who), last.forget(who));
  const tick = () => {
    last.tick();
    void results.sweep(shows.files());
    return shows.tick((who, show, why) => tell({ do: 'show-ended', who, show, why }));
  };
  return { ...shows, forget, tick };
}
