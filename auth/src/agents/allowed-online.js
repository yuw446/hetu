// What cards may ask on the internet, for the list of all that's allowed (allowed.js, which says what a kind is): sites of custom cards, and API call cards.
import { DOES } from '../../desk/cards/api-rules.js';

export const ONLINE = {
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
