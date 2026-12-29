// What the weekly security check looks at (security-check.js), each part by itself, so that one that can't be read says so and the others go on.
//
// - A finding: { key: what it's about, is: what "Leave as is" holds for, rank: the lower the more serious, icon, name, says, lines?, to: what Open opens, end?: the
//   yes in the list of what's allowed (allowed.js) that a tick ends }. Names are other people's and programs' words: they're shown as text and nothing else.
// - What can be ticked is only what that list can take back. A passkey, a key, a computer, a webhook address or a website opens its own page.
// - It only reads. Nothing here asks an AI, a computer or a site.
import crypto from 'node:crypto';
import { risksOfPane } from '../../desk/agents/risks.js';
import { running } from '../../desk/agents/board-ai.js';
import { readAt } from '../../desk/cards/api-rules.js';
import { flowsOf } from '../cards/private.js';
import { searchesItself } from '../cards/web-search.js';
import { signsOf, speaksToAi } from './check-code.js';
import { plain } from './live.js';

const DAY = 86_400_000;
export const QUIET = { computer: 30, key: 90, passkey: 180, app: 30, old: 30 }; // days
/** The cards whose words or pictures are the owner's own. */
const PRIVATE = new Set(
  'note notes records gmail feedback inventory item items entry tasks thoughts thought apppage file camera screen mic browser'.split(
    ' ',
  ),
);
/** Yeses that hold for everything of their kind, so they're worth a look however new they are. */
const WIDE = new Set(['yolo', 'sites', 'app-skip', 'gate-auto', 'board-auto', 'new-versions', 'judge', 'travel']),
  OLD = new Set(['files', 'history', 'api', 'board-people', 'board-users']);
const SAYS = {
  ai: 'Its code has words that speak to an AI',
  hidden: 'Its code has characters that don’t show, so it can read differently than it runs',
  unpacks: 'It unpacks text nobody can read, and runs it',
  mangled: 'It was scrambled, so nobody can read what it does',
  way: 'It tries a way out that cards don’t have',
  runs: 'It runs text as code',
};
const RANK = { ai: 1, hidden: 2, unpacks: 3, mangled: 4, way: 4, runs: 8 };
const sha = (x) => crypto.createHash('sha256').update(JSON.stringify(x)).digest('hex').slice(0, 24);
const breath = () => new Promise((r) => setImmediate(r));
const named = (v, or) => plain(plain(v, 60), 60) || or;
const listed = (all) =>
  all.length < 3 ? all.join(' and ') : `${all.slice(0, 2).join(', ')} and ${all.length - 2} more`;

/** What reaches a card from its owner's own things, by cords, tools, stacks and chains on any of these boards: privateInto(boards)(card) → the cards. */
export function privateInto(boards) {
  const at = new Map(boards.flatMap((b) => b.layout.panes.map((p) => [p.id, p]))),
    into = Map.groupBy(flowsOf(boards), ([, to]) => to);
  return (card) => {
    const seen = new Set([card]);
    for (const id of seen) for (const [from] of into.get(id) || []) seen.add(from);
    seen.delete(card);
    return [...seen].map((id) => at.get(id)).filter((p) => p && PRIVATE.has(p.app));
  };
}
/** All of a person's boards, closed ones too: [{ b, shut }]. */
const boardsOf = (desk, e) => [
  ...desk.look(e).map((b) => ({ b, shut: false })),
  ...(desk.away?.all(e) || []).map((b) => ({ b, shut: true })),
];
const CALLED = { send: 'A Send webhook card', api: 'An API call card', ai: 'A Semantic card' };
const namesOf = (panes) => listed([...new Set(panes.map((p) => named(p.name || p.title, 'a card')))]);

/** taken(email): the versions that went in without a press since the last check. files: the web libraries that were here at the last one, { was(url), keep(url, sha) }. */
export const makeRules = (hetu, { taken = () => [], files = null } = {}) => ({
  /** The code of every card on a board, closed boards too: the owner alone reads this. */
  async code(e, { now }) {
    const { desk, made, sites, keys, site, components } = hetu,
      out = [],
      on = new Map(); // artifact → where it is
    const boards = boardsOf(desk, e),
      into = privateInto(boards.map((x) => x.b));
    for (const { b, shut } of boards)
      for (const p of b.layout.panes) if (p.made) on.set(p.made, [...(on.get(p.made) || []), { p, shut }]);
    const may = new Map(); // card → the hosts it was allowed
    for (const c of [...(sites?.state(e).cards || []), ...(keys?.yeses(e) || [])])
      may.set(c.card, new Set([...(may.get(c.card) || []), c.host]));
    const draws = new Set((components?.list(e) || []).map((d) => d.made)),
      online = new Set((site ? site.names().sites : []).map((s) => s.card)),
      mine = taken(e),
      by = (conn) => named(hetu.live?.state(e).connections.find((c) => conn && c.conn === conn)?.name, 'an AI');
    let read = 0,
      parts = 0;
    for (const [id, places] of on) {
      await breath();
      const a = made.get(e, id);
      if (!a) continue;
      read++;
      const at = places.find((x) => !x.shut) || places[0],
        name = named(at.p.name || a.name, 'A card'),
        { signs, cut } = signsOf(a.code),
        kinds = signs.map((s) => s.kind).sort((x, y) => RANK[x] - RANK[y]);
      if (cut) parts++;
      const sends = places.flatMap(({ p }) => {
        const hosts = [...(may.get(p.id) || [])],
          from = hosts.length ? into(p.id) : [];
        return from.length ? [{ hosts, from }] : [];
      });
      const mineToo = mine.filter((v) => v.made === id && a.version >= v.version).at(-1),
        says = [];
      let rank = kinds.length ? RANK[kinds[0]] : 9;
      if (sends.length) {
        const from = namesOf(sends.flatMap((s) => s.from)),
          to = [...new Set(sends.flatMap((s) => s.hosts))];
        says.push(`What’s in ${from} reaches it, and it may ask ${listed(to)}`);
        rank = kinds.length || a.given ? 0 : 5;
      }
      says.push(...kinds.map((k) => SAYS[k]));
      if (mineToo) {
        says.push(`Version ${mineToo.version} by ${by(mineToo.conn)} went in without your press`);
        rank = Math.min(rank, 6);
      }
      if (a.given && !a.held) {
        says.push(a.linked ? 'It came from a link' : 'It came from someone else');
        rank = Math.min(rank, 7);
      }
      if (!says.length) continue;
      if (draws.has(id)) says.push('It draws for your other cards');
      if (places.some((x) => online.has(x.p.id))) says.push('It’s on a website');
      out.push({
        key: ['code', id],
        is: [a.stamp, sends.map((s) => [s.hosts.sort(), s.from.map((p) => p.id).sort()]), mineToo?.version || 0],
        rank,
        icon: 'code',
        name,
        says,
        ...(at.shut ? { shut: true } : { to: { card: at.p.id } }),
        ...(signs.length
          ? {
              lines: signs
                .sort((x, y) => RANK[x.kind] - RANK[y.kind])
                .flatMap((s) => s.lines)
                .slice(0, 3),
            }
          : {}),
      });
    }
    return { found: out, read: { cards: read, ...(parts ? { parts } : {}) }, now };
  },
  /** Hetu's own cards that lead out, with something of the owner's reaching them. Whether one does lead out is said by what already decides it: the webhook's address (sends.js), the
   *  list of risks for an API call card, and web-search.js for an AI that may search, which never may with a private card plugged in; a model that searches by itself is out of its sight. */
  async out(e) {
    const { desk, sends, webbed } = hetu,
      boards = boardsOf(desk, e),
      into = privateInto(boards.map((x) => x.b)),
      search = webbed?.searches.look(e),
      found = [];
    const ways = {
      send(p) {
        const to = sends?.info(e, p.id);
        return to ? `it sends to ${named(to.host, 'an address')}` : '';
      },
      api(p, b) {
        const { host } = readAt(p.at);
        return host && risksOfPane([b], b, p, {}).some((r) => r.kind === 'sends')
          ? `it can send that to ${named(host, 'an address')}`
          : '';
      },
      ai(p) {
        if (searchesItself(p)) return 'its AI searches the web by itself, where Hetu can’t see the words';
        const s = search?.(p.id);
        return s?.on && !s.why ? 'it may search the web' : '';
      },
    };
    for (const { b: saved, shut } of boards) {
      await breath();
      const b = running(saved);
      for (const p of b.layout.panes) {
        const from = Object.hasOwn(ways, p.app) ? into(p.id) : [],
          how = from.length ? ways[p.app](p, b) : '';
        if (how)
          found.push({
            key: ['out', p.id],
            is: [how, from.map((x) => x.id).sort()],
            rank: 5,
            icon: 'send',
            name: named(p.name || p.title, CALLED[p.app]),
            says: [`What’s in ${namesOf(from)} reaches it, and ${how}`],
            ...(shut ? { shut: true } : { to: { card: p.id } }),
          });
      }
    }
    return { found };
  },
  /** The web libraries that cards load, kept here since they were first asked for. */
  async files() {
    const out = [];
    for (const url of files?.urls() || []) {
      await breath();
      const is = files.sha(url),
        was = files.was(url);
      if (!was) files.keep(url, is);
      else if (was !== is)
        out.push({
          key: ['file', url],
          is,
          rank: 1,
          icon: 'code',
          name: named(url.replace(/^https?:\/\//, ''), 'A library'),
          says: ['This library, kept in Hetu for your cards, isn’t the same as at an earlier check'],
        });
    }
    return { found: out };
  },
  /** Yeses that hold for a lot, or have for long. Each can be ticked, and ends as in the list of what's allowed. */
  async allowed(e, { now }) {
    const { rows, lost } = await hetu.allowed.list(e);
    const found = rows
      .filter(
        (r) =>
          !r.over &&
          ((WIDE.has(r.kind) && (r.kind !== 'sites' || r.id === 'any')) ||
            (OLD.has(r.kind) && r.at && r.at < now - QUIET.old * DAY)),
      )
      .map((r) => ({
        key: ['allowed', r.kind, r.id],
        is: r.stamp,
        rank: WIDE.has(r.kind) ? 1 : 2,
        icon: 'lock',
        name: r.ai?.name ? `${r.what} (${named(r.ai.name, 'an AI')})` : r.what,
        says: [r.says].filter(Boolean),
        ...(r.at ? { since: r.at } : {}),
        end: { kind: r.kind, id: r.id, stamp: r.stamp },
      }));
    return { found, partly: lost.length > 0 };
  },
  async apps(e, { now }) {
    if (!hetu.apps) return { found: [] };
    const s = await hetu.apps.state(e);
    if (s.error) throw new Error('apps');
    const found = [];
    for (const a of s.apps) {
      const name = named(a.name, 'An app'),
        to = { app: a.id },
        used = a.used || a.at,
        odd = a.tools.filter((t) => speaksToAi(`${t.name} ${JSON.stringify([t.about, t.says])}`)),
        changed = a.tools.filter((t) => t.state === 'changed');
      const says = [
        ...(odd.length
          ? [`What it says of ${listed(odd.map((t) => `“${named(t.name, 'a tool')}”`))} speaks to an AI`]
          : []),
        ...(changed.length
          ? [`It changed ${listed(changed.map((t) => `“${named(t.name, 'a tool')}”`))}, so that’s off until you look`]
          : []),
      ];
      if (says.length)
        found.push({
          key: ['app', a.id],
          is: sha([odd, changed]),
          rank: odd.length ? 1 : 3,
          icon: 'link',
          name,
          says,
          to,
        });
      else if (used < now - QUIET.app * DAY)
        found.push({
          key: ['app-idle', a.id],
          is: a.used || a.at,
          rank: 11,
          icon: 'link',
          name,
          says: [a.used ? 'Connected, and no AI used it since' : 'Connected, and never used since'],
          since: used,
          to,
        });
    }
    return { found, read: { apps: s.apps.length } };
  },
  async computers(e, { now }) {
    const { clients } = hetu;
    if (!clients) return { found: [] };
    const found = clients
      .computers(e)
      .filter((c) => !c.on && (c.seenAt || c.addedAt) < now - QUIET.computer * DAY)
      .map((c) => ({
        key: ['computer', c.id],
        is: c.seenAt || c.addedAt,
        rank: 10,
        icon: 'laptop',
        name: named(c.name, 'A computer'),
        says: ['Still paired, and not seen since'],
        since: c.seenAt || c.addedAt,
        to: { settings: 'Computers' },
      }));
    const tools = clients.tools?.(e) || [];
    for (const [computer, all] of Map.groupBy(tools, (t) => t.computer)) {
      const odd = all.filter((t) => speaksToAi(`${t.name} ${t.about || ''} ${JSON.stringify(t.inputs || '')}`)),
        free = all.filter((t) => t.asks === false);
      if (odd.length || free.length)
        found.push({
          key: ['programs', computer],
          is: sha([odd, free.map((t) => t.tool).sort()]),
          rank: odd.length ? 1 : 6,
          icon: 'terminal',
          name: `Programs on ${named(computer, 'a computer')}`,
          says: [
            ...(odd.length
              ? [`What ${listed(odd.map((t) => `“${named(t.name, 'a tool')}”`))} says of itself speaks to an AI`]
              : []),
            ...(free.length
              ? [
                  `${listed(free.map((t) => `“${named(t.name, 'a tool')}”`))} ${free.length === 1 ? 'runs' : 'run'} without asking there`,
                ]
              : []),
          ],
          to: { settings: 'Computers' },
        });
    }
    return { found };
  },
  async keys(e, { now }) {
    const { keys } = hetu;
    if (!keys) return { found: [] };
    return {
      found: keys.list(e, 0).flatMap((k) => {
        const used = k.usedAt || k.addedAt,
          no = k.refusedAt && k.refusedAt >= (k.usedAt || 0);
        return no || used < now - QUIET.key * DAY
          ? [
              {
                key: ['key', k.id],
                is: no ? ['no', k.refusedAt] : used,
                rank: no ? 7 : 10,
                icon: 'key',
                name: `${named(k.name, 'An API')} key`,
                says: [no ? 'Its service turned it down' : k.usedAt ? 'Not used since' : 'Never used since'],
                ...{ since: no ? k.refusedAt : used, to: { settings: 'API keys' } },
              },
            ]
          : [];
      }),
    };
  },
  async passkeys(e, { now }) {
    const all = hetu.auth.check?.list(e) || [];
    if (all.length < 2) return { found: [] };
    return {
      found: all
        .filter((k) => (k.usedAt || k.at) < now - QUIET.passkey * DAY)
        .map((k) => ({
          key: ['passkey', k.id],
          is: k.usedAt || k.at,
          rank: 10,
          icon: 'finger',
          name: `Passkey “${named(k.name, 'no name')}”`,
          says: ['Not used since'],
          since: k.usedAt || k.at,
          to: { settings: 'Passkeys' },
        })),
    };
  },
});
/** What a part is called when it couldn't be read. */
export const PARTS = {
  code: 'cards’ code',
  out: 'cards that send things out',
  files: 'the libraries cards load',
  allowed: 'what’s allowed',
  apps: 'connected apps',
  computers: 'computers',
  keys: 'API keys',
  passkeys: 'passkeys',
};
