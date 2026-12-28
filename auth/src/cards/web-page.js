// What a Web page card reads (a Source card whose `from` is 'web', sources.js): one public page, asked for by this server. Anyone who's signed in may
// have such cards, not only an owner, so what's asked for on their behalf is held to this:
//
// - A yes is for one card and one whole address. Only the card's own page on the desk gives it (allow): no tool of an agent's does. An address that's changed
//   needs another, on the same site too, or an agent could send words out in the address of a site that was allowed once.
// - Only https, only a name out on the internet, and never this Hetu or anything else on its server. That's looked up in the connection itself.
// - A page may lead on to another address of the same site, at most three times. Leading elsewhere ends it, and the card says where to.
// - robots.txt is asked first. A site that says no there, or whose answer can't be had, isn't read.
// - The one gate for all that cards ask (system/gate.js) is asked before each request, so a site its owner blocked isn't read, and nothing is while they've paused it.
// - Nothing is sent but the address and the name Hetu. No cookies are kept, and nothing on the page is run.
// - What comes back is a stranger's text (uses.js), and private.js keeps it from agents, as with every Source card.
import dns from 'node:dns';
import https from 'node:https';
import { Trouble } from '../repos/repo.js';
import { pageIn } from '../../desk/cards/source-rules.js';
import { OPEN_GATE } from '../system/gate.js';
import { NO_TRAIL } from '../system/trail.js';
import { pageText } from './page-text.js';
import { strangerLookup } from './sends.js';

const MINUTE = 60_000,
  HOUR = 60 * MINUTE,
  DAY = 24 * HOUR,
  HOPS = 3;
/** pages: with a yes, for one person. perDay: looks of one person. allPerDay: of everyone. perSite: at one site in an hour, by everyone. again: between two looks at one page by hand. bytes, ms: for one page. sites, rules: how many sites' robots.txt are remembered, and how long the rules of one may be for that. */
export const LIMITS = {
  ...{ pages: 10, perDay: 200, allPerDay: 2000, perSite: 60, again: 30_000 },
  ...{ sites: 100, rules: 20 * 1024 },
  ...{ bytes: 2 * 1024 * 1024, robots: 256 * 1024, ms: 15_000 },
};
const OFF = 'Reading web pages is turned off for all of this Hetu.';
const within = (host, domain) => host === domain || host.endsWith(`.${domain}`);
const bare = (host) => host.replace(/^www\./, '');
/** The part of a name that somebody owns, about: one site can have as many names under it as it likes. */
const owned = (host) => {
  const p = host.split('.');
  return p.slice(p.length > 2 && p.at(-2).length <= 3 ? -3 : -2).join('.');
};

/** One GET, without going where it leads. Answers { status, type, to, body }. */
export function ask(url, { bytes, signal, lookup, more = {} }) {
  const u = new URL(url);
  return new Promise((resolve, reject) => {
    const req = https.request(
      {
        host: u.hostname,
        port: 443,
        path: u.pathname + u.search,
        headers: {
          'user-agent': 'Hetu',
          accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,text/*;q=0.8,application/json;q=0.7',
          'accept-encoding': 'identity',
        },
        agent: false,
        lookup,
        signal,
        ...more,
      },
      (res) => {
        const chunks = [];
        let size = 0;
        const done = () =>
          resolve({
            status: res.statusCode,
            type: String(res.headers['content-type'] || ''),
            packed: !/^(identity)?$/i.test(res.headers['content-encoding'] || ''),
            to: String(res.headers.location || ''),
            body: Buffer.concat(chunks),
          });
        if (res.statusCode !== 200) {
          done();
          res.destroy();
          return;
        }
        res.on('data', (c) => {
          size += c.length;
          if (size > bytes) res.destroy(new Error('too long'));
          else chunks.push(c);
        });
        res.on('end', done);
        res.on('error', reject);
      },
    );
    req.on('error', reject);
    req.end();
  });
}

/** Whether a rule of robots.txt fits a path: * is anything, and $ at its end is the end. By hand, since the rule is a stranger's and a pattern made of it could take for ever. */
function fits(rule, path) {
  const whole = rule.endsWith('$'),
    parts = (whole ? rule.slice(0, -1) : rule).split('*');
  if (!path.startsWith(parts[0])) return false;
  let at = parts[0].length;
  for (const [i, part] of parts.slice(1).entries()) {
    if (whole && i === parts.length - 2) return path.length - part.length >= at && path.endsWith(part);
    const k = path.indexOf(part, at);
    if (k < 0) return false;
    at = k + part.length;
  }
  return !whole || at === path.length;
}
/** The rules in a robots.txt that are for Hetu by name, or else for everyone: [{ yes, rule }]. */
export function robotsRules(text) {
  const groups = [];
  let open = null;
  for (const raw of String(text)
    .split(/\r\n?|\n/)
    .slice(0, 5000)) {
    const line = raw.replace(/#.*/, ''),
      cut = line.indexOf(':');
    if (cut < 0) continue;
    const key = line.slice(0, cut).trim().toLowerCase(),
      value = line.slice(cut + 1).trim();
    if (key === 'user-agent') {
      if (!open || open.rules.length) groups.push((open = { names: [], rules: [] }));
      open.names.push(value.toLowerCase());
    } else if (open && ['allow', 'disallow'].includes(key)) open.rules.push({ yes: key === 'allow', rule: value });
  }
  const named = groups.filter((g) => g.names.includes('hetu'));
  return (named.length ? named : groups.filter((g) => g.names.includes('*')))
    .flatMap((g) => g.rules)
    .filter((r) => r.rule && r.rule.length <= 1000);
}
/** What those say of a path. The longest rule that fits counts, and a yes wins from a no as long. */
export function robotsAllow(rules, path) {
  let best = { yes: true, long: -1 };
  for (const { yes, rule } of rules)
    if ((rule.length > best.long || (rule.length === best.long && yes)) && fits(rule, path))
      best = { yes, long: rule.length };
  return best.yes;
}

/** The words of an answer, by the letters the site or the page says it's in. */
function lettersOf({ type, body }) {
  const said =
    /charset\s*=\s*["']?([\w-]{1,40})/i.exec(type)?.[1] ||
    /<meta[^>]{0,200}charset\s*=\s*["']?([\w-]{1,40})/i.exec(body.subarray(0, 2048).toString('latin1'))?.[1] ||
    'utf-8';
  try {
    return new TextDecoder(said).decode(body);
  } catch {
    return new TextDecoder().decode(body);
  }
}
/** A line as it counts when two readings are compared: "3 minutes ago" is no news each time. */
const steady = (l) =>
  l.replace(/\b\d+\s*(?:s|m|h|d|secs?|seconds?|mins?|minutes?|hours?|hrs?|days?)\s+ago\b/gi, 'ago').toLowerCase();
/** A stranger's line, as Markdown leaves it. */
const quoted = (l) => l.slice(0, 300).replace(/[\\`*_[\]<>|~#]/g, '\\$&');

/** What came and what went between two readings, a line each. */
export function newsOf(was, now) {
  const had = new Set(was.lines.map(steady)),
    has = new Set(now.lines.map(steady));
  return [
    ...now.lines.filter((l) => !had.has(steady(l)) && had.add(steady(l))).map((l) => `New: ${quoted(l)}`),
    ...was.lines.filter((l) => !has.has(steady(l)) && has.add(steady(l))).map((l) => `Gone: ${quoted(l)}`),
  ];
}

/** cardAt(email, card): the card as it's saved, or null. together(email): every profile of theirs, whose looks count as one person's. home: this Hetu's host, site: the domain its apps are on. way: the gate. */
export function webPages({
  db,
  cardAt,
  together = (email) => [email],
  home = '',
  site = '',
  trail = NO_TRAIL,
  way = OPEN_GATE,
  lookup = dns.lookup,
  get = ask,
  limits = {},
  now = Date.now,
}) {
  const L = { ...LIMITS, ...limits };
  db.exec(
    `CREATE TABLE IF NOT EXISTS desk_web_pages (email TEXT NOT NULL, card TEXT NOT NULL, url TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (email, card));
    CREATE TABLE IF NOT EXISTS desk_web_off (one INTEGER PRIMARY KEY CHECK (one = 1), at INTEGER NOT NULL)`,
  );
  const q = {
    off: db.prepare('SELECT 1 FROM desk_web_off'),
    setOff: db.prepare('INSERT OR IGNORE INTO desk_web_off (one, at) VALUES (1, ?)'),
    setOn: db.prepare('DELETE FROM desk_web_off'),
    get: db.prepare('SELECT url, at FROM desk_web_pages WHERE email = ? AND card = ?'),
    all: db.prepare('SELECT card, url, at FROM desk_web_pages WHERE email = ?'),
    put: db.prepare('INSERT OR REPLACE INTO desk_web_pages (email, card, url, at) VALUES (?, ?, ?, ?)'),
    drop: db.prepare('DELETE FROM desk_web_pages WHERE email = ? AND card = ?'),
  };
  const who = (email) => String(email).toLowerCase(),
    isOurs = (host) => (!!home && host === home) || (!!site && within(host, site));
  const allowed = (email, pane) => !!pane.url && q.get.get(who(email), pane.id)?.url === pane.url;

  const isOff = () => !!q.off.get();
  /** An owner's switch, for everyone at once. What's being read just now is let go. */
  function setAll(email, on) {
    const note = { do: 'web-all', by: 'person', who: who(email), on };
    if (on) {
      trail.act(note, 'grant');
      q.setOn.run();
    } else {
      q.setOff.run(now());
      for (const stop of reading) stop.abort();
      trail.tell(note, 'grant');
    }
    return { status: 200 };
  }
  const reading = new Set(); // what can stop each look that's under way

  /** The yes of whoever has the card, to the address that they saw on it. */
  function allow(email, card, url) {
    const e = who(email),
      p = cardAt(e, card),
      no = (status, error) => ({ status, error });
    if (p?.app !== 'source' || p.from !== 'web') return no(404, 'That card isn’t on your boards.');
    if (!url || p.url !== url) return no(409, 'The address on this card has changed. Look at it again first.');
    if (isOurs(new URL(url).hostname)) return no(400, 'That’s Hetu’s own server. A card never reads from it.');
    const others = together(e).flatMap((x) =>
      q.all.all(who(x)).filter((r) => !(r.card === card && who(x) === e) && cardAt(who(x), r.card)),
    );
    if (others.length >= L.pages)
      return no(409, `${L.pages} pages is the most to follow. Close a Web page card you don’t need first.`);
    try {
      trail.act({ do: 'web-allow', by: 'person', who: e, card, site: new URL(url).hostname }, 'grant');
    } catch (err) {
      if (err.unwritten) return no(503, err.message);
      throw err;
    }
    q.put.run(e, card, url, now());
    return { status: 200 };
  }

  /** The yeses that count now: [{ card, url, at }]. One to another address than the card has now isn't one. */
  const yeses = (email) => q.all.all(who(email)).filter((r) => cardAt(who(email), r.card)?.url === r.url);
  /** Take a yes back. What's being read just then still comes in, and nothing after it. */
  function takeBack(email, card) {
    const e = who(email);
    if (q.get.get(e, card)) trail.tell({ do: 'web-off', by: 'person', who: e, card }, 'grant');
    q.drop.run(e, card);
    return { status: 200 };
  }

  // ---------- how often ----------
  const looks = new Map(); // a person, a site, or everyone → when
  const latest = new Map(); // person and address → when it was read last
  const lately = (k, span) => {
    const t = (looks.get(k) || []).filter((x) => x > now() - span);
    if (t.length) looks.set(k, t);
    else looks.delete(k);
    return t;
  };
  function counted(e, url) {
    const me = `who ${together(e)[0]}`,
      host = owned(new URL(url).hostname),
      at = `site ${host}`,
      key = `${me} ${url}`;
    if (looks.size > 2000) for (const k of [...looks.keys()]) lately(k, k.startsWith('site ') ? HOUR : DAY);
    for (const [k, t] of latest) if (t <= now() - L.again) latest.delete(k);
    if (latest.has(key)) throw new Trouble('That page was read a moment ago. Wait half a minute.');
    if (lately(me, DAY).length >= L.perDay)
      throw new Trouble(`That’s ${L.perDay} looks in 24 hours, the most for one person.`);
    if (lately('all', DAY).length >= L.allPerDay) throw new Trouble('Hetu has read as many pages as it may today.');
    if (lately(at, HOUR).length >= L.perSite) throw new Trouble(`Hetu has asked ${host} often enough this hour.`);
    for (const k of [me, 'all', at]) looks.set(k, [...(looks.get(k) || []), now()]);
    latest.set(key, now());
  }

  // ---------- reading ----------
  const known = new Map(); // host → { at, rules } of its robots.txt
  const to = strangerLookup(home, lookup);
  /** Get an address, going where it leads as long as that's the same site. ok(url): asked before each. Answers { url, got }. */
  async function follow(e, card, start, bytes, signal, ok = async () => {}) {
    let url = start;
    for (let hop = 0; ; hop++) {
      if (isOurs(new URL(url).hostname)) throw new Trouble('That’s Hetu’s own server. A card never reads from it.');
      await ok(url);
      if (isOff()) throw new Trouble(OFF);
      const shut = way.no(e, new URL(url).hostname, card);
      if (shut) throw new Trouble(shut);
      const got = await get(url, { bytes, signal, lookup: to });
      if (isOff()) throw new Trouble(OFF);
      if (![301, 302, 303, 307, 308].includes(got.status)) return { url, got };
      let next = '';
      try {
        next = pageIn(new URL(got.to, url).href);
      } catch {}
      const host = (u) => new URL(u).hostname;
      if (!next) throw new Trouble(`${host(url)} leads on to an address that Hetu can’t read.`);
      if (bare(host(next)) !== bare(host(url)))
        throw new Trouble(`This page leads on to ${host(next)}. To read it there, use that address.`);
      if (hop >= HOPS) throw new Trouble(`${host(url)} keeps leading on to another address.`);
      url = next;
    }
  }
  async function mayRead(e, card, url, signal) {
    const u = new URL(url);
    let r = known.get(u.hostname);
    if (!r || r.at <= now() - DAY) {
      const { got } = await follow(e, card, `https://${u.hostname}/robots.txt`, L.robots, signal);
      if (got.status >= 500 || got.status === 429)
        throw new Trouble(`${u.hostname} can’t say just now whether it may be read (${got.status}).`);
      // Each rule is a copy: a piece of a text keeps all of it in memory.
      const rules = robotsRules(got.status === 200 && !got.packed ? got.body.toString('utf8') : '').map(
        ({ yes, rule }) => ({ yes, rule: Buffer.from(rule).toString() }),
      );
      r = { at: now(), rules };
      known.delete(u.hostname);
      if (known.size >= L.sites) known.delete(known.keys().next().value);
      if (rules.reduce((n, x) => n + x.rule.length + 40, 0) <= L.rules) known.set(u.hostname, r);
    }
    if (!robotsAllow(r.rules, u.pathname + u.search))
      throw new Trouble(
        `${u.hostname} asks programs not to read this page (robots.txt), so checking again won’t help.`,
      );
  }
  async function fetched(e, card, url) {
    const stop = new AbortController(),
      signal = AbortSignal.any([stop.signal, AbortSignal.timeout(L.ms)]),
      host = new URL(url).hostname;
    reading.add(stop);
    try {
      const { got } = await follow(e, card, url, L.bytes, signal, (at) => mayRead(e, card, at, signal));
      if ([401, 403].includes(got.status))
        throw new Trouble(`${host} doesn’t let Hetu read this page (${got.status}), so checking again won’t help.`);
      if ([404, 410].includes(got.status)) throw new Trouble(`There’s no page at this address (${got.status}).`);
      if (got.status !== 200) throw new Trouble(`${host} didn’t give the page (${got.status}).`);
      const is = got.packed ? null : pageText(lettersOf(got), got.type);
      if (!is) throw new Trouble('This isn’t a page of text that Hetu can read.');
      if (!is.lines.length)
        throw new Trouble('There’s no text on this page. It may be put there by scripts, which Hetu doesn’t run.');
      return is;
    } catch (err) {
      if (err instanceof Trouble) throw err;
      if (stop.signal.aborted) throw new Trouble(OFF);
      throw new Trouble(
        /not a public address|own address unknown/.test(err.message)
          ? `${host} isn’t a public site, so nothing was asked.`
          : /too long/.test(err.message)
            ? 'This page is over 2 MB, too long to read.'
            : ['TimeoutError', 'AbortError'].includes(err.name)
              ? `${host} didn’t answer in time.`
              : `${host} can’t be reached just now.`,
      );
    } finally {
      reading.delete(stop);
    }
  }
  /** Read an address, once: counted and in the log. */
  async function looked(e, card, url) {
    if (isOff()) throw new Trouble(OFF);
    counted(e, url);
    const began = now();
    let id;
    try {
      id = trail.act({ do: 'web', phase: 'begin', who: e, card, site: new URL(url).hostname });
    } catch (err) {
      throw err.unwritten ? new Trouble(err.message) : err;
    }
    let ended = 'failed';
    try {
      const is = await fetched(e, card, url);
      ended = 'done';
      return is;
    } finally {
      trail.tell({ id, do: 'web', phase: 'end', ended, ms: now() - began });
    }
  }
  return {
    gap: 30 * MINUTE,
    lane: (email) => together(email)[0],
    async read({ email, pane }) {
      const e = who(email);
      if (!pane.url) throw new Trouble('Type the address of a page first.');
      if (!allowed(e, pane)) throw new Trouble('Press Allow on this card first.');
      return { source: 'web', url: pane.url, ...(await looked(e, pane.id, pane.url)) };
    },
    news: newsOf,
    same: (was, is) => !newsOf(was, is).length,
    about: (email, pane) => {
      const is = allowed(email, pane);
      return { allowed: is, ...(is ? { allowedAt: q.get.get(who(email), pane.id).at } : {}) };
    },
    allow,
    yeses,
    takeBack,
    isOff,
    setAll,
    isOurs,
    /** Read a page that a search found (web-search.js), which has a yes of its own. */
    open: (email, card, url) => looked(who(email), card, url),
    tidy(email, on) {
      for (const r of q.all.all(who(email))) if (!on.has(r.card)) q.drop.run(who(email), r.card);
    },
  };
}
