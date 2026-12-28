// Sites a custom card may ask without an API key (the desk's Settings, Sites). A card's page reaches no address itself: it hands its request
// to the desk, and send() below sends it from here. With a key that's keys.js; this is for services that need none.
//
// - Its owner chooses how a new site is asked about (MODES). 'each', the usual: a yes is for one card, one site and the code as it is, the way it
//   is for a key, so new code asks again. 'list': a site they put on their list is open to every card they or their agents wrote. 'any': every
//   site is, unless it's blocked. Both open reading alone (GET): a card that sends, changes or deletes something needs a yes of its own, and send() goes by the request itself. An agent can write what it read into a card's code, so with the last two it could send that out by itself;
//   Settings says so, and some cards are still asked about one by one, whatever was chosen (alone in made.js): those that rows or feedback reach, code from
//   someone else or of which it isn't known who wrote it, and code of a paused AI. So is code that opened only because its agent is trusted. A copied card has no yes, and no board file carries one.
// - A site can be blocked for every custom card, with a key too (closed). With 'any' that stops nobody set on getting out, since a new name costs nothing.
// - The board a card is on has a say too (board-sites.js): what it blocks or doesn't list isn't asked, whatever was allowed here, and what's on its own list is open to the
//   cards there as with 'list'.
// - Only an owner decides, on the desk. No tool of the MCP reads or changes any of it.
// - Only sites the saved code names (hosts in made.js), public ones, over https, and never this Hetu or anything else on its server.
// - What a site answers is a stranger's text. uses.js counts every card that names a site as one that brings such text in.
import dns from 'node:dns';
import { HOST, readRequest, request } from '../people/keys.js';
import { strangerLookup } from '../cards/sends.js';
import { NO_TRAIL } from '../system/trail.js';
import { OPEN_GATE } from '../system/gate.js';
import { whyNot } from '../../desk/custom/board-sites.js';
import { makeBoardSites } from './board-sites.js';

export const MODES = ['each', 'list', 'any'];
export const LIMITS = { perMinute: 30, perDay: 500, allPerDay: 1000, sites: 200, out: 100_000 }; // for one site, and for all of a person's; out: bytes of one request, its address and headers too
const DAY = 24 * 3600_000,
  NEVER = /\.(local|localhost|internal|ts\.net|home\.arpa)$/;
const within = (host, domain) => host === domain || host.endsWith(`.${domain}`);

/** A site as typed or pasted, as its host alone, or ''. */
export function siteIn(typed) {
  const text = String(typed ?? '').trim();
  let u = null;
  try {
    u = new URL(/^https?:\/\//i.test(text) ? text : `https://${text}`);
  } catch {}
  const host = u && !u.port && !u.username && !/[\s\\]/.test(text) ? u.hostname.toLowerCase().replace(/\.$/, '') : '';
  return HOST.test(host) && !NEVER.test(host) ? host : '';
}

/** Where this Hetu itself is, which no card may ask or send to. */
export const oursOf = (cfg, base) => ({
  home: base.startsWith('https://') ? new URL(base).hostname : '',
  site: String(cfg.COOKIE_DOMAIN || '')
    .replace(/^\./, '')
    .toLowerCase(),
});

/** art(email, card): what the saved code of a card is, { given, held, hosts } (made.js), and stampOf(email, card) its stamp; null when it's on no board. home: this Hetu's
 *  host, site: the domain its apps are on. may(email): whether they're an owner. alone(email): the cards that always ask for themselves. since(email, card): when an agent that had read from a connected app last changed what reaches a card (app-after.js): a yes from before doesn't count. way: what holds for all that goes out (system/gate.js). desk: their boards, each of which has a say too (board-sites.js), or null. out, lookup: how requests go out and names are looked up; tests give their own. */
export function makeSites({
  db,
  art,
  stampOf,
  home = '',
  site = '',
  may = () => true,
  alone = () => new Set(),
  since = () => 0,
  way = OPEN_GATE,
  desk = null,
  trail = NO_TRAIL,
  out = request,
  lookup = dns.lookup,
  now = Date.now,
  limits = {},
}) {
  const L = { ...LIMITS, ...limits };
  db.exec(`CREATE TABLE IF NOT EXISTS desk_sites_cards (email TEXT NOT NULL, card TEXT NOT NULL, host TEXT NOT NULL, stamp TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (email, card, host));
    -- kind: 'open' (the list for all cards) or 'blocked'
    CREATE TABLE IF NOT EXISTS desk_sites (email TEXT NOT NULL, kind TEXT NOT NULL, host TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (email, kind, host));
    CREATE TABLE IF NOT EXISTS desk_sites_mode (email TEXT PRIMARY KEY, mode TEXT NOT NULL);
    -- When a card last asked a site. The trail has every request, but no page reads that.
    CREATE TABLE IF NOT EXISTS desk_sites_use (email TEXT NOT NULL, host TEXT NOT NULL, card TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (email, host, card));`);
  const q = {
    cards: db.prepare('SELECT card, host, stamp, at FROM desk_sites_cards WHERE email = ? ORDER BY host, at'),
    card: db.prepare('SELECT stamp, at FROM desk_sites_cards WHERE email = ? AND card = ? AND host = ?'),
    allow: db.prepare('INSERT OR REPLACE INTO desk_sites_cards (email, card, host, stamp, at) VALUES (?, ?, ?, ?, ?)'),
    refuse: db.prepare('DELETE FROM desk_sites_cards WHERE email = ? AND card = ? AND host = ?'),
    asked: db.prepare('INSERT OR REPLACE INTO desk_sites_use (email, host, card, at) VALUES (?, ?, ?, ?)'),
    use: db.prepare('SELECT host, card, at FROM desk_sites_use WHERE email = ? ORDER BY at DESC'),
    trim: db.prepare('DELETE FROM desk_sites_use WHERE email = ? AND at < ?'),
    mode: db.prepare('SELECT mode FROM desk_sites_mode WHERE email = ?'),
    setMode: db.prepare('INSERT OR REPLACE INTO desk_sites_mode (email, mode) VALUES (?, ?)'),
    sites: db.prepare('SELECT host FROM desk_sites WHERE email = ? AND kind = ? ORDER BY host'),
    put: db.prepare('INSERT OR IGNORE INTO desk_sites (email, kind, host, at) VALUES (?, ?, ?, ?)'),
    drop: db.prepare('DELETE FROM desk_sites WHERE email = ? AND kind = ? AND host = ?'),
    forget: ['desk_sites_cards', 'desk_sites', 'desk_sites_mode', 'desk_sites_use'].map((t) =>
      db.prepare(`DELETE FROM ${t} WHERE email = ?`),
    ),
  };
  const who = (email) => String(email).toLowerCase(),
    sitesOf = (e, kind) => q.sites.all(e, kind).map((r) => r.host);
  const modeOf = (e) => {
    const m = q.mode.get(e)?.mode;
    return MODES.includes(m) ? m : 'each';
  };
  const isOurs = (host) => (!!home && host === home) || (!!site && within(host, site));

  /** Whether a site is blocked for this person's custom cards, with a key too. A name blocks those under it as well. */
  const closed = (email, host) => sitesOf(who(email), 'blocked').some((x) => within(host, x));
  const boards = desk
    ? makeBoardSites({ db, siteIn, boards: desk.look, all: desk.all, ours: isOurs, closed, now })
    : null;
  /** Whether a yes counts for the card as it is now: its code is the same, and nothing new reaches it from an agent that read a connected app. */
  const holds = (e, card, yes) => !!yes && yes.stamp === stampOf(e, card) && yes.at > since(e, card);
  /** Why a card can't ask a site now, or ''. method: of the request; all but GET can change something there. lean: it runs code that opened because its agent is trusted (trust.js), so nobody has pressed anything for it: the desk says so, and
   *  whatever isn't a plain no counts as yes. */
  function refusal(email, card, host, lean, method) {
    const e = who(email),
      a = art(e, card);
    if (!may(e)) return 'Custom cards are for whoever this Hetu belongs to.';
    if (!a || a.held || !a.hosts.includes(host)) return 'This card can’t ask that site.';
    if (isOurs(host)) return 'A card can’t ask Hetu itself, or anything else on its server.';
    if (closed(e, host)) return `${host} is blocked in Settings, under Sites.`;
    const stands = boards?.stands(e, host, card) ?? '',
      shut = whyNot(stands, host);
    if (shut) return shut;
    const yes = q.card.get(e, card, host),
      late = since(e, card); // something new reaches it, from an agent that read a connected app
    if (holds(e, card, yes)) return '';
    const alike = !(late || a.given || lean !== false || alone(e).has(card)),
      mode = alike ? modeOf(e) : 'each';
    if (!(alike && stands === 'open') && mode !== 'any' && !(mode === 'list' && sitesOf(e, 'open').includes(host)))
      return `This card hasn’t been allowed to ask ${host}.`;
    return method === 'GET' ? '' : `This card hasn’t been allowed to change things at ${host}.`;
  }

  /** What Settings and the cards show: how new sites are asked about, the yeses that hold for a card's code as it is now, the cards that always ask for themselves, the list for all cards, the sites blocked, and who asked what last. */
  function state(email) {
    const e = who(email);
    return {
      mode: modeOf(e),
      alone: [...alone(e)],
      open: sitesOf(e, 'open'),
      blocked: sitesOf(e, 'blocked'),
      used: q.use.all(e).map((r) => ({ ...r })),
      cards: q.cards
        .all(e)
        .filter((r) => holds(e, r.card, r))
        .map((r) => ({ card: r.card, host: r.host, stamp: r.stamp, at: r.at })),
    };
  }
  /** Let one card ask one site, for the code its owner saw. */
  function allow(email, card, host, stamp) {
    const e = who(email),
      a = art(e, card);
    if (!may(e) || !a || a.held || !a.hosts.includes(host) || isOurs(host) || closed(e, host))
      return { status: 403, error: 'This card can’t ask that site.' };
    const shut = whyNot(boards?.stands(e, host, card), host);
    if (shut) return { status: 403, error: shut };
    if (typeof stamp !== 'string' || stamp !== stampOf(e, card))
      return { status: 409, error: 'This card’s code has changed. Look at it again first.' };
    q.allow.run(e, card, host, stamp, now());
    return { status: 200 };
  }
  const refuse = (email, card, host) => {
    q.refuse.run(who(email), card, host);
    return { status: 200 };
  };
  /** A yes ends when its card leaves the boards, and doesn't come back with it. cards(): the ids on this person's boards. */
  function swept(email, cards) {
    boards?.swept(email);
    const e = who(email),
      rows = q.cards.all(e);
    if (!rows.length) return;
    const on = cards();
    for (const r of rows) if (!on.has(r.card)) q.refuse.run(e, r.card, r.host);
  }
  /** Every yes of these cards ends. */
  const refuseAll = (email, cards) => {
    for (const r of q.cards.all(who(email))) if (cards.includes(r.card)) q.refuse.run(who(email), r.card, r.host);
  };
  function setMode(email, mode) {
    if (!MODES.includes(mode)) return { status: 400, error: 'Choose one of the three.' };
    q.setMode.run(who(email), mode);
    return { status: 200 };
  }
  /** Put a site, as typed, on the list for all cards (kind 'open') or among those blocked. */
  function add(email, typed, kind) {
    const e = who(email),
      host = siteIn(typed),
      have = sitesOf(e, kind);
    if (!host) return { status: 400, error: 'A site looks like api.example.com.' };
    if (kind === 'open' && isOurs(host))
      return { status: 400, error: 'That’s Hetu’s own server. Cards never reach it.' };
    if (kind === 'open' && closed(e, host)) return { status: 400, error: `${host} is blocked. Unblock it first.` };
    if (!have.includes(host) && have.length >= L.sites) return { status: 400, error: `${L.sites} sites is the most.` };
    q.put.run(e, kind, host, now());
    return { status: 200, host };
  }
  const remove = (email, kind, host) =>
    q.drop.run(who(email), kind, host).changes
      ? { status: 200 }
      : { status: 404, error: 'That site is already off the list.' };
  const forget = (email) => {
    for (const f of q.forget) f.run(who(email));
  };

  const sent = new Map(); // "email" and "email host" → when
  function overLimit(e, host) {
    const at = now(),
      times = (k) => {
        const t = (sent.get(k) || []).filter((x) => x > at - DAY);
        sent.set(k, t);
        return t;
      },
      one = times(`${e} ${host}`),
      all = times(e);
    if (one.filter((t) => t > at - 60_000).length >= L.perMinute)
      return `That’s ${L.perMinute} requests to ${host} in a minute. Wait a moment.`;
    if (one.length >= L.perDay)
      return `That’s ${L.perDay} requests to ${host} in 24 hours, the most Hetu will send to one site.`;
    if (all.length >= L.allPerDay)
      return `That’s ${L.allPerDay} requests in 24 hours, the most Hetu will send to sites without a key.`;
    one.push(at);
    all.push(at);
    return '';
  }

  /** Send a card's request: { card, stamp, lean, host, method, path, headers, body }. Answers { status, reply: { status, type, body, base64? } }. */
  async function send(email, body) {
    const b = body && typeof body === 'object' ? body : {},
      e = who(email),
      card = String(b.card),
      host = String(b.host),
      stamp = stampOf(e, card);
    if (!stamp || b.stamp !== stamp) return { status: 403, error: 'This card’s code has changed. Reload the card.' };
    const method = String(b.method || 'GET').toUpperCase(), // as readRequest reads it
      no = refusal(e, card, host, b.lean, method);
    if (no) return { status: 403, error: no };
    const r = readRequest(b, host, ['x-api-key', 'api-key', 'x-goog-api-key']);
    if (r.error) return r;
    if (Buffer.byteLength(r.path + JSON.stringify(r.headers) + (r.data || '')) > L.out)
      return { status: 413, error: `A card can send a site at most ${L.out / 1000} KB at a time.` };
    const shut = way.no(e, host, card);
    if (shut) return { status: 403, error: shut };
    const over = overLimit(e, host);
    if (over) return { status: 429, error: over };
    const began = now(),
      entry = trail.act({
        do: 'site',
        phase: 'begin',
        who: e,
        card,
        site: host,
        method: r.method,
        version: stamp.slice(0, 16),
      });
    const ended = (how, status) => {
      q.trim.run(e, now() - 90 * DAY);
      q.asked.run(e, host, card, now());
      trail.tell({ id: entry, do: 'site', phase: 'end', ended: how, ...(status ? { status } : {}), ms: now() - began });
    };
    let a;
    try {
      a = await out(
        { host, method: r.method, path: r.path, headers: r.headers, body: r.data },
        { lookup: strangerLookup(home, lookup) },
      );
    } catch (err) {
      ended('unreachable');
      console.error('site request:', host, err.code || err.name);
      return {
        status: 502,
        error: /not a public address/.test(err.message)
          ? `${host} leads to Hetu’s own server or into a private network, so nothing was sent.`
          : /too long/.test(err.message)
            ? `${host} answered with more than 5 MB.`
            : ['TimeoutError', 'AbortError'].includes(err.name)
              ? `${host} didn’t answer in time.`
              : `${host} can’t be reached just now.`,
      };
    }
    ended(a.status < 400 ? 'done' : 'failed', a.status);
    if (stampOf(e, card) !== stamp || refusal(e, card, host, b.lean, method))
      return { status: 403, error: 'That was taken back while it was asking.' };
    const text = /^text\/|json|xml|javascript|urlencoded/i.test(a.type) || !a.type;
    return {
      status: 200,
      reply: {
        status: a.status,
        type: a.type,
        body: a.body.toString(text ? 'utf8' : 'base64'),
        ...(text ? {} : { base64: true }),
      },
    };
  }
  return { boards, state, allow, swept, refuse, refuseAll, setMode, add, remove, refusal, closed, send, forget };
}
