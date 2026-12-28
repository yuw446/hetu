// What cards may ask on the internet, for the list of all that's allowed (allowed.js, which says what a kind is): sites of custom cards, those a board opens to its own, API call cards, Web page cards and searching.
import { plain } from './live.js';
import { DOES } from '../../desk/cards/api-rules.js';

export const ONLINE = {
  'board-sites': {
    rows: ({ sites, desk, auth }, e) =>
      (sites?.boards && auth.isOwner(e) ? sites.boards.opened(e) : []).map(({ board, host, at }) => ({
        id: `${board} ${host}`,
        is: at,
        at,
        what: `Custom cards on the board “${plain(desk.look(e).find((b) => b.id === board)?.name, 60).replace(/["“”„‟«»]/g, ' ')}” read from ${host}`,
        says: 'What such a card asks for can carry what it holds. Its shield has the rest, in Access, under Sites.',
      })),
    end({ sites }, e, r) {
      const [board, host] = r.id.split(' ');
      return sites.boards.remove(e, board, 'open', host);
    },
    log(r) {
      const [board, site] = r.id.split(' ');
      return { do: 'board-site-open-off', board, site };
    },
  },
  site: {
    rows: ({ sites, auth }, e) =>
      (sites && auth.isOwner(e) ? sites.state(e).cards : []).map((c) => ({
        id: `${c.card} ${c.host}`,
        is: [c.stamp, c.at],
        card: c.card,
        at: c.at,
        what: `Asks ${c.host}`,
        says: 'What’s plugged into it can be sent there.',
      })),
    end({ sites }, e, r) {
      const [card, host] = r.id.split(' ');
      return sites.refuse(e, card, host);
    },
    log(r) {
      const [card, site] = r.id.split(' ');
      return { do: 'site-off', site, card };
    },
  },
  api: {
    rows: ({ calls, auth }, e) =>
      (calls && auth.isOwner(e) ? calls.yeses(e) : []).map((c) => ({
        id: c.card,
        is: [c.stamp, c.at],
        card: c.card,
        at: c.at,
        ...(c.until ? { until: c.until } : {}),
        what: `${DOES[c.does]?.changes ? 'Changes things at' : 'Asks'} ${c.host}`,
        says: `By itself, just as you saw it.${c.keyed ? ' With your key for it.' : ''} Another address, key or cord asks you again.`,
      })),
    end: ({ calls }, e, r) => calls.takeBack(e, r.id),
  },
  web: {
    rows: ({ webbed }, e) =>
      (webbed?.pages.yeses(e) ?? []).map((r) => ({
        id: r.card,
        is: [r.url, r.at],
        card: r.card,
        at: r.at,
        what: `Reads a page at ${new URL(r.url).hostname}`,
        says: 'Only the address on the card. Another one asks you again.',
      })),
    end: ({ webbed }, e, r) => webbed.pages.takeBack(e, r.id),
  },
  search: {
    rows: ({ webbed }, e) =>
      (webbed?.searches.yeses(e) ?? []).map((r) => ({
        id: r.card,
        is: [r.words, r.at],
        card: r.card,
        at: r.at,
        what: r.words ? 'Searches the web for the words on it' : 'Its AI searches the web',
        says: r.words
          ? 'Brave, a search company, gets those words. Others ask you again.'
          : 'Brave, a search company, gets the words its AI picks. Another prompt asks you again.',
      })),
    end: ({ webbed }, e, r) => webbed.searches.takeBack(e, r.id),
  },
  sites: {
    rows({ sites, auth }, e) {
      if (!sites || !auth.isOwner(e)) return [];
      const { mode, open } = sites.state(e);
      return mode === 'any'
        ? [
            {
              id: 'any',
              is: mode,
              what: 'Your cards read from any site',
              says: 'Taken back, each new site asks you first.',
            },
          ]
        : mode === 'list'
          ? open.map((host) => ({ id: host, is: mode, what: `All your cards read from ${host}` }))
          : [];
    },
    end: ({ sites }, e, r) => (r.id === 'any' ? sites.setMode(e, 'each') : sites.remove(e, 'open', r.id)),
    log: (r) => (r.id === 'any' ? { do: 'site-mode', mode: 'each' } : { do: 'site-open-off', site: r.id }),
  },
};
