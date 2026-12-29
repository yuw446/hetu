// How many pages may watch what's shown to friends (shows.js) at once: of one person, of all who came by the key, of one show and of all of them.
const STREAMS = { person: 2, key: 8, show: 10, all: 20 }; // key: by the key together, so that friends who are named find room

/** shows: email → what they show. left(show, who): one of their pages closed. talks(show, guest): what's said about their requests, for a page that just came. */
export function makeWatching({ shows, left, talks = () => [] }) {
  /** Why this page can't be kept up to date just now, or ''. */
  function canWatch({ s, guest }) {
    const all = [...shows.values()].reduce((n, x) => n + x.streams.count(), 0);
    if (s.streams.count((g) => g === guest || (g.who === guest.who && !g.owner)) >= STREAMS.person)
      return 'It’s open in two places already. Close one of them.';
    const full = guest.key && s.streams.count((g) => g.key) >= STREAMS.key;
    if (full || s.streams.count() >= STREAMS.show || all >= STREAMS.all)
      return 'Too many people are watching just now.';
    return '';
  }
  function watch({ s, guest }, res) {
    const told = () => s.streams.send({ watching: s.streams.count((g) => !g.owner) });
    s.streams.add(res, guest, () => (told(), left(shows.get(s.email) || s, guest.who)));
    told();
    const said = talks(s, guest);
    if (said.length) s.streams.tell((g) => g === guest, { talks: said });
  }
  return { canWatch, watch };
}
