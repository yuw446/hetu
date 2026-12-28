// What the owner's page says while a board is shown to friends (shows.js): that it's the one they follow, and what changed on it.
import { cardNews, eventsOf, takeIn } from './filter.js';
import { placeOn } from './hands.js';

const bad = (status, error) => ({ status, error });

/** shows: email → what they show. state, check, isHere: of shows.js. */
export function makeSaying({ desk, writing, hands, shows, state, check, isHere, now }) {
  const low = (x) =>
    String(x ?? '')
      .trim()
      .toLowerCase();
  const byReal = (s) => (id) => s.cards.find((c) => c.real === id);
  /** This page is the one that's followed from now on. */
  function lead(email, page) {
    const s = shows.get(low(email));
    if (!s) return bad(404, 'Nothing is shown now.');
    s.lead = String(page).slice(0, 40);
    s.said = now();
    s.streams.send({ here: true });
    return { status: 200, now: state(email) };
  }
  /** What that page says changed: { page, version, cards: { id: news }, events, seen, hand, holds }. version: of the board there, since values that came by a cord Hetu doesn't know yet
   *  mustn't pass. */
  function say(email, m) {
    const s = shows.get(low(email));
    if (!s) return bad(404, 'Nothing is shown now.');
    if (!m || m.page !== s.lead) return bad(409, 'Another page is shown now.');
    const back = !isHere(s);
    s.said = now();
    if (desk.locks.list(s.email).join() !== s.marked) check(s); // a mark isn't a save, and counts at once
    const find = byReal(s),
      out = back ? { here: true } : {};
    const known = desk.stamps(s.email).find((b) => b.id === s.board)?.version === m.version;
    if (known) {
      const open = (id) => {
          const c = find(id);
          return c && !c.held ? c : null;
        },
        cards = {};
      for (const [id, x] of Object.entries(m.cards && typeof m.cards === 'object' ? m.cards : {}).slice(0, 60)) {
        const c = open(id),
          got = c && cardNews(c, x),
          news = got && c.fed ? writing.within(s.email, got) : got;
        if (news && takeIn(s.state, c.id, news)) cards[c.id] = news;
      }
      if (Object.keys(cards).length) out.cards = cards;
      const events = eventsOf(m.events, open);
      if (events.length) out.events = events;
    }
    if (Array.isArray(m.seen)) {
      const seen = m.seen.slice(0, 60).flatMap((id) => find(String(id))?.id ?? []);
      if (seen.join() !== s.seen.join()) out.seen = s.seen = seen;
    }
    if ('hand' in m) out.hand = s.hand = m.hand ? placeOn(find(String(m.hand.card)), m.hand) : null;
    if (Object.keys(out).length) s.streams.send(out);
    hands.heard(s, m);
    return { status: 200, watching: s.streams.count((g) => !g.owner), ...(known ? {} : { missed: true }) };
  }

  return { lead, say };
}
