// What the owner's window for a website's story asks for (desk/settings/site-story.js): the pages that were online, one of them, going back to it, deleting it.
// site-story.js keeps them, and site.js puts one online.
import { unread } from '../boards/unread.js';
import { boundTo } from './site-alias.js';
import { nameWrong } from './site-name.js';
import { GONE } from './site-story.js';

/** desk, made, q, second, sha, who, may, sites, host: site.js's own. noRoom(name): why no website more can go online, or null. publish(name, also, row, back): put it online. */
export function makeEarlier({ desk, made, q, story, second, sha, who, may, sites, host, noRoom, publish }) {
  const NOT_THERE = { status: 404, error: 'That page isn’t kept any more.' };
  /** What the check at a press to go back is for: that page at that name, with the second address the website has now. */
  const backTo = (r, name) => boundTo(r.hash, second.pick(name, null), sha);
  /** The pages of a website, the newest first. card: a card it's made from, or was; else its name. */
  function told(email, { card = '', name = '' }) {
    const e = who(email),
      site = name || sites().find((s) => s.card === card)?.name || story.siteOf(e, card);
    if (site) story.begin(site);
    const pages = site ? story.list(e, site) : [],
      online = !!q.get.get(site);
    return {
      status: 200,
      host,
      name: site,
      online,
      pages: pages.map(({ hash: _, card: _c, gone: _g, ...r }, i) => ({
        ...r,
        ...(online && !i ? { now: true } : {}),
      })),
      ...(pages[0]?.gone ? { until: pages[0].gone + GONE } : {}),
    };
  }
  /** The cards of a page that a publish would refuse by now, by the names they had: { marked: [as sensitive], reached: [by private data] }. Its texts count too. */
  function closedSince(e, parts) {
    const locked = new Set(desk.locks.list(e)),
      hidden = unread(desk, e),
      private_ = new Set([...desk.privateCards(e), ...desk.rowCards(e)]),
      on = new Map();
    for (const c of parts?.cards || [])
      for (const x of [
        c,
        ...Object.values(c.texts || {})
          .flat()
          .map((t) => ({ card: t.card, name: t.from })),
      ])
        if (x.card && !on.has(x.card)) on.set(x.card, x);
    const marked = [],
      reached = [];
    for (const [card, { id, name }] of on)
      if (locked.has(card) || hidden.cards.has(card) || hidden.artifacts.has(id)) marked.push(name);
      else if (private_.has(card) || made.isClosed(e, card)) reached.push(name);
    return { marked, reached };
  }
  /** One of them: its picture or where its cards stood, what it changed, and what a press to go back to it is for. */
  function toldOne(email, name, n) {
    const e = who(email),
      r = story.one(e, name, n);
    if (!r) return NOT_THERE;
    const parts = JSON.parse(r.parts || 'null'),
      places = parts?.board
        ? parts.cards.map((c) => ({ name: c.name, at: parts.places?.[c.card] })).filter((c) => c.at)
        : [];
    return {
      status: 200,
      picture: r.picture,
      ...(places.length ? { places } : {}),
      ...story.changes(e, name, n),
      closed: closedSince(e, parts),
      hash: backTo(r, name),
    };
  }
  /** Put one of them online again, exactly as it was. hash: the one toldOne gave. */
  function goBack(email, name, n, hash) {
    const e = who(email),
      r = story.one(e, name, n),
      wrong = nameWrong(name);
    if (!may(e)) return { status: 403, error: 'Only whoever this Hetu belongs to can publish a website.' };
    if (!r) return NOT_THERE;
    if (wrong) return { status: 409, error: wrong };
    if (backTo(r, name) !== hash)
      return {
        status: 409,
        error: 'The website’s addresses changed since. Look again, then press once more.',
        changed: true,
      };
    const live = q.get.get(name);
    if (live?.page === r.page) return { status: 409, error: 'That page is online now.' };
    // It stays with the card that updates it now, whichever it was made from.
    return (
      noRoom(name) || publish(name, second.pick(name, null), { ...r, email: e, card: live?.card || r.card, hash }, n)
    );
  }
  /** Delete one of them for good. What's online stays in the story. */
  function forget(email, name, n) {
    const e = who(email);
    if (q.get.get(name) && story.list(e, name)[0]?.n === n)
      return { status: 409, error: 'That page is online now. Take the website offline first.' };
    return story.drop(e, name, n) ? told(e, { name }) : NOT_THERE;
  }
  return { list: told, one: toldOne, back: goBack, forget, tidy: story.tidy };
}
