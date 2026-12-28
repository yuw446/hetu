// A preview of a website (site.js) before it goes online: the very page the press would publish, for its owner only.
//   - It's kept in memory, for half an hour. It's never in the database, and so in no backup.
//   - In the window for websites it runs in a sealed frame at Hetu's own address, for whoever made it and is signed in (routes/pages.js).
//   - In a tab or on a phone it's at preview.<host>/<key>, through nginx (deploy/nginx-sites.conf), where the sign-in never comes along: its key lets one in.
//     So that key is another one, made only when its owner asks for the link, and no log has it.
//   - At each opening it's made sure again that its cards may be on a website still, and that its owner may publish.
import crypto from 'node:crypto';
import { No } from '../site/text.js';

export const PREVIEWS = '/desk/site/preview/',
  PREVIEW_KEY = /^[a-z0-9]{32}$/,
  LASTS = 30 * 60_000,
  MOST = 4, // pages at a time
  ROOM = 16 << 20; // and characters in all of them. One page has at most 6 MB (site.js)
const LETTERS = 'abcdefghijklmnopqrstuvwxyz0123456789';
const newKey = () => Array.from({ length: 32 }, () => LETTERS[crypto.randomInt(LETTERS.length)]).join('');

/** Names that no website can have, since previews are there. */
export const forPreviews = (name) => /^preview(-|$)/.test(name);

/** The headers of a website, for an answer no browser and no search engine keeps. */
export const noStore = (sent) => ({ ...sent, 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' });
/** The same for the frame in the window: just as sealed, but Hetu's desk may show it. */
export const inWindow = (sent) => ({
  ...noStore(sent),
  'Content-Security-Policy': sent['Content-Security-Policy']
    .replace(/^sandbox [^;]*;/, 'sandbox allow-scripts;') // it opens nothing
    .replace("frame-ancestors 'none'", "frame-ancestors 'self'"),
});

/** What of the board is in a page: its cards, whose saves went along, and the cards that gave it texts, its label and links too. chain: what's gathered. */
const madeOf = ({ chain }) =>
  new Set(
    chain.flatMap((c) => [
      `card ${c.card}`,
      ...(c.saved === null || c.saved === undefined ? [] : [`saved ${c.card}`]),
      ...Object.values(c.whose || c.texts)
        .flat()
        .map((x) => `text ${x.card}`),
    ]),
  );

/** may(email): whether they may publish. gather(email, what, name): what goes out (site.js), or No with why it can't. open: nginx passes previews on, so there's an address for a tab or a phone. */
export function makePreviews({ host = '', may, gather, now = Date.now, open = false }) {
  const kept = new Map(); // key of the window: { email, name, what, page, of, until, link }, the oldest first
  const old = () => {
    for (const [key, p] of kept) if (p.until <= now()) kept.delete(key);
  };
  const held = () => [...kept.values()].reduce((n, p) => n + p.page.length, 0);
  /** Whether all that's in it could go online now: a card that may not any more, or was unplugged, is just left out of what's gathered, so it's looked for by
   *  name. What the cards show may have changed since: the preview is of the moment it was made. */
  const still = async ({ email, what, name, of }) => {
    try {
      if (!may(email)) return false;
      const now = madeOf(await gather(email, what, name));
      return [...of].every((x) => now.has(x));
    } catch (x) {
      if (x instanceof No) return false;
      throw x;
    }
  };
  const good = async (key, p) => {
    if (!p || p.until <= now()) return null;
    if (await still(p)) return p;
    kept.delete(key);
    return null;
  };
  return {
    /** Forget the preview of a website that was taken offline. */
    drop(name) {
      for (const [key, p] of kept) if (p.name === name) kept.delete(key);
    },
    /** on: where it's shown, 'window' or 'card'. Each has its own, so that a page in a Website card doesn't end a link made in the window. */
    keep(email, name, what, gathered, on = 'window') {
      const { page } = gathered;
      old();
      for (const [key, p] of kept) if (p.email === email && p.name === name && p.on === on) kept.delete(key);
      while (kept.size && (kept.size >= MOST || held() + page.length > ROOM)) kept.delete(kept.keys().next().value);
      const key = newKey();
      kept.set(key, { email, name, on, what, page, of: madeOf(gathered), until: now() + LASTS, link: '' });
      return { frame: `${PREVIEWS}${key}`, key, links: open };
    },
    /** The address for a tab or a phone, made when it's asked for, or null. */
    async link(email, key) {
      const p = await good(key, open && PREVIEW_KEY.test(key) ? kept.get(key) : null);
      if (p?.email !== email) return null;
      p.link ||= newKey();
      return { link: `https://preview.${host}/${p.link}`, until: p.until };
    },
    /** The page for the frame in the window, for the one who made it, or null. */
    async mine(email, key) {
      const p = await good(key, PREVIEW_KEY.test(key) ? kept.get(key) : null);
      return p?.email === email ? p.page : null;
    },
    /** The page at its own address, or null. */
    async at(link) {
      if (!open || !PREVIEW_KEY.test(link)) return null;
      const [key, p] = [...kept].find(([, x]) => x.link === link) || [];
      return (await good(key, p))?.page ?? null;
    },
  };
}
