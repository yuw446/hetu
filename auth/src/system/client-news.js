// Which kinds of news each computer shows, as it said last, and sending one on to those that do (client/CONTRACT.md, "News"). What is told, and when, is in
// ../agents/pings.js.

const KINDS = ['yes', 'done', 'answer'];

/** mine(email): the rows of the person's computers that may be used. connected(id): whether that one is there. tell(id, what): send it something.
 *  whose(id): the email of a computer that may be used, or nothing. */
export function makeClientNews({ mine, connected, tell, whose }) {
  const shows = new Map(); // computer → kinds
  const showing = (email, kind) => mine(email).filter((r) => connected(r.id) && shows.get(r.id)?.includes(kind));
  return {
    /** A computer said what it offers, and in it the kinds it shows. */
    heard: (id, kinds) =>
      shows.set(
        id,
        KINDS.filter((kind) => Array.isArray(kinds) && kinds.includes(kind)),
      ),
    gone: (id) => shows.delete(id),
    // What clients.js passes on.
    out: {
      wants: (email, kind) => showing(email, kind).length > 0,
      /** News for the person's own computers that are there and show this kind. It says something is up, and nothing more. */
      news: (email, kind, what) => showing(email, kind).filter((r) => tell(r.id, what)).length > 0,
      /** Whose computers show it now. */
      wanting: (kind) => {
        const ids = [...shows].filter(([id, kinds]) => kinds.includes(kind) && connected(id)).map(([id]) => id);
        return [...new Set(ids.map(whose).filter(Boolean))];
      },
    },
  };
}
