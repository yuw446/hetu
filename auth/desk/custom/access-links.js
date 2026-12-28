// What Hetu's own cards ask on the internet, for Access (access.js): the address on a Web page card, the words of a Web search card, an AI that picks its own words,
// and the request of an API call card. In the shape that made-access.js gives of a custom card, so both are shown, allowed and taken back in the same way.
// Nothing is kept here but "not now", until the page is loaded again: each question and each yes is read from what the server last said of the card (src/agents/ai-state.js),
// and a yes is the same request as the card's own Allow, to exactly what stood here.
import { api } from '../shared/api.js';
import { DOES } from '../cards/api-rules.js';
import { siteOf } from '../cards/source-rules.js';
import { hostOf, SEARCH_HOST } from './access-board.js';

const BRAVE = 'Brave, a search company,';

/** Ask the server for one thing. '' or what went wrong. */
async function tell(path, method, body) {
  try {
    const r = await api(`/desk/api/${path}`, {
      method,
      ...(body ? { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) } : {}),
    });
    return r.ok ? '' : (await r.json().catch(() => ({}))).error || 'That didn’t work. Try again.';
  } catch {
    return 'You seem to be offline.';
  }
}

/** panes(): the cards of the board that's open. state(id): what the server last said of one, or undefined. fresh(): ask it again. show(id): bring a card into view. changed(): what waits is another. rules: what the board says about sites (access-board.js). */
export function makeLinks({ panes, state, fresh, show, changed, rules = null }) {
  const off = new Map(); // card → the question they said "not now" to
  const done = (go) => async () => {
    const no = await go();
    await fresh();
    return no;
  };
  /** The question a card asks now, or null: { ask: what it's bound to, ...what access.js wants }. */
  function question(p, c) {
    if (p.app === 'api') {
      const a = c.asking?.[0];
      return (
        a && {
          ask: `${a.chain} ${a.n}`,
          host: a.to,
          link: a.to,
          net: hostOf(a.to),
          icon: 'globe',
          says: `${DOES[a.does]?.changes ? 'To change something there' : 'To ask it something'}. The whole request is on the card, and so are its answers.`,
          acts: [{ label: 'Show the card', go: async () => (show(p.id), ''), leaves: true }],
        }
      );
    }
    if (p.app !== 'source' || c.allowed !== false) return null;
    const put = (at, body) => done(() => tell(`ai/cards/${p.id}/${at}`, 'PUT', body));
    if (p.from === 'web' && p.url)
      return {
        ask: p.url,
        host: siteOf(p.url),
        link: p.url,
        net: hostOf(p.url),
        icon: 'globe',
        says: `To read ${p.url} and no other address.`,
        acts: [{ label: 'Allow', yes: true, go: put('page', { url: p.url }) }],
      };
    if (p.from === 'search' && p.words)
      return {
        ask: p.words,
        host: 'Web search',
        net: SEARCH_HOST,
        link: `“${p.words}”`,
        icon: 'search',
        says: `To search the web for “${p.words}”. ${BRAVE} gets these words and no others.`,
        acts: [{ label: 'Allow', yes: true, go: put('search', { words: p.words }) }],
      };
    return null;
  }
  /** The yes a card has, or null. */
  function given(p, c) {
    const back = (path) => done(() => tell(path, 'DELETE'));
    if (p.app === 'source' && c.allowed && p.from === 'web')
      return {
        id: 'page',
        icon: 'globe',
        name: `Reads ${siteOf(p.url)}`,
        site: p.url,
        net: hostOf(p.url),
        at: c.allowedAt,
        says: `Only ${p.url}. Another address asks again.`,
        back: back(`ai/cards/${p.id}/page`),
      };
    if (p.app === 'source' && c.allowed && p.from === 'search')
      return {
        id: 'search',
        icon: 'search',
        name: 'Searches the web',
        site: `“${p.words}”`,
        net: SEARCH_HOST,
        at: c.allowedAt,
        says: `${BRAVE} gets the words “${p.words}”. Other words ask again.`,
        back: back(`ai/cards/${p.id}/search`),
      };
    if (p.app === 'ai' && c.search?.on)
      return {
        id: 'search',
        icon: 'search',
        name: 'Its AI searches the web',
        site: 'Any words its AI picks',
        net: SEARCH_HOST,
        says: `${BRAVE} gets them. Another prompt asks again.`,
        back: back(`ai/cards/${p.id}/search`),
      };
    if (p.app === 'api' && c.api?.yes)
      return {
        id: 'api',
        icon: 'globe',
        name: `${DOES[p.does]?.changes ? 'Changes things at' : 'Asks'} ${c.api.host}`,
        site: c.api.host,
        net: hostOf(c.api.host),
        says: 'By itself, just as you saw it. Another address, key or cord asks again.',
        back: back(`sites/calls/${p.id}`),
      };
    return null;
  }
  /** What there is to say of a card, or null when it asks nothing here. */
  function accessOf(id) {
    const p = panes().find((x) => x.id === id),
      c = p && state(id);
    if (!c) return null;
    const q = question(p, c),
      yes = given(p, c);
    if (!q && !yes) return null;
    const stops = q ? rules?.stops(id, q.net) || '' : ''; // no yes helps there, so it isn't asked for
    return {
      whose: {},
      next: [],
      allowed: yes ? [{ out: true, ...yes }] : [],
      needs: q
        ? [{ ...q, stamp: q.ask, key: '', why: null, fed: [], counts: !stops, refused: off.get(id) === q.ask }]
        : [],
    };
  }
  const waits = () => panes().filter((p) => accessOf(p.id)?.needs.some((x) => x.counts && !x.refused));
  let was = '';
  return {
    rules,
    accessOf,
    count: () => waits().length,
    /** "Not now". Answers whether the card was one of these. */
    notNow(id) {
      const q = accessOf(id)?.needs[0];
      if (q) off.set(id, q.ask);
      if (q) changed();
      return !!q;
    },
    /** The server said how the cards stand: whether anything here is another than before. */
    look() {
      if (panes().some((p) => p.app === 'source' || p.app === 'api')) rules?.need().then(() => rules.on() && again());
      again();
    },
  };
  function again() {
    const now = JSON.stringify(panes().map((p) => accessOf(p.id)));
    if (now !== was) changed();
    was = now;
  }
}
