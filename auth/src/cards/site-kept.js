// What Hetu keeps of the cards a website was made of (site.js, desk_site.parts). None of it is on the page.
import { readBack } from './site-changes.js';

/** A card as it's kept: without the code of those that give it texts, which only names what's in them when it's looked at. */
export const kept = (c) => ({
  ...c,
  texts: Object.fromEntries(
    Object.entries(c.texts).map(([k, list]) => [
      k,
      list.map(({ card, from, label, text }) => ({ card, from, label, text })),
    ]),
  ),
});

/** q: site.js's queries. sites(): the list of websites. */
export function makeKept({ q, may, who, together, sites }) {
  return {
    /** The cards of a page that's there, or null when they can't be told. */
    wasOf: (r, name) =>
      r.parts
        ? JSON.parse(r.parts)
        : readBack(r.page, JSON.parse(r.codes), name === 'neotype' ? 'Neotype Lab' : r.title, together),
    /** For what an AI is told (agents/websites.js): somebody's websites. */
    sitesOf: (email) => (may(who(email)) ? sites().filter((s) => q.page.get(s.name).email === who(email)) : []),
    /** What one was made of. Null for a page from before Hetu kept its cards by their ids. */
    keptOf: (name) => JSON.parse(q.get.get(name)?.parts || 'null'),
  };
}
