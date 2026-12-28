// API call cards on the desk (app 'api'): a request to a service on the internet, which its owner lays out on the card without code. The card is a step in a chain (ai.js),
// so it also works with no page open. What it asks, and how what comes in is put into it, is in desk/cards/api-rules.js.
//
// - Nothing goes out before its owner has said yes on the card, to the request as it stands: method, address, what it sends, headers, the key, and all that leads to it (leads.js).
//   Any change asks again, whoever made it. The yes is kept here and not on the board, so no copy, version, board file or library brings one along.
// - Reading can carry words out as well, in a placeholder. So where words that change unseen reach one, each request is asked about by itself (eachTime), with what fills it. One
//   exception, for reading alone: a stranger's words into a placeholder that takes only a number or one of a list, when nothing of the owner's leads there.
// - Sending, changing and deleting: such a yes ends after 30 days, three failures in a row end it too, and deleting is asked about every time. None is ever repeated by Hetu.
// - A key goes in here, on the server, into a header, and only to the host it was saved for (people/key-lent.js).
// - What comes back is a stranger's text and may be the owner's own data as well: uses.js treats it as the first, and private.js keeps it from agents as the second.
// - What holds for every card that goes out is in system/gate.js, and that an address is public is checked in the connection (strangerLookup).
import dns from 'node:dns';
import { NO_TRAIL } from '../system/trail.js';
import { OPEN_GATE } from '../system/gate.js';
import { request } from '../people/keys.js';
import { strangerLookup } from './sends.js';
import { makeLeads } from './leads.js';
import { BLANK_PORT } from '../../desk/agents/blanks.js';
import { MAX_TEXT } from '../../desk/cords/patch.js';
import {
  LIMITS as MOST,
  askedKey,
  changes,
  partAt,
  readAnswer,
  readAt,
  requestOf,
} from '../../desk/cards/api-rules.js';

const DAY = 24 * 3600_000,
  MB = 1024 * 1024;
export const LIMITS = { perMinute: 10, allPerDay: 1000, bytes: MB, ms: 20_000, days: 30, fails: 3 }; // for one card, for all of a person's, of an answer, and for a yes that lets it change things
/** The cards that hold none of the owner's words, so that a stranger's text through them is only a stranger's. */
const BARE = new Set(['button', 'timer', 'slider', 'range', 'wave', 'mouse', 'midi', 'made']);

/** Why an answer isn't one, in words for the card, or ''. */
function refusal(host, r) {
  const { status } = r;
  if (status >= 200 && status < 300) return '';
  if (status >= 300 && status < 400) {
    let to = '';
    try {
      to = new URL(r.to, `https://${host}`).host;
    } catch {}
    return `${host} sent it on${to ? ` to ${to === host ? 'another address there' : to}` : ''} (${status}), and Hetu doesn’t follow. Use the address it leads to.`;
  }
  if (status === 401 || status === 403)
    return `${host} didn’t allow it (${status}). It may want a key, or another one.`;
  if (status === 404 || status === 410) return `${host} has nothing at that address (${status}).`;
  if (status === 429) return `${host} is asked too often just now (429). Ask less often.`;
  return status >= 500
    ? `${host} has trouble of its own (${status}). Try again later.`
    : `${host} didn’t take it (${status}). Check what the card asks.`;
}

/** keys: the saved keys (people/keys.js), or null. mine(email, card): whether something of the owner's reached a card (desk.rowCards). The rest is as makeSends takes it. */
export function makeCalls({
  db,
  desk,
  keys = null,
  home = '',
  may = () => true,
  strange = () => false,
  used = () => false,
  mine = () => false,
  holds = () => false,
  way = OPEN_GATE,
  trail = NO_TRAIL,
  out = request,
  lookup = dns.lookup,
  now = Date.now,
  limits = {},
  ...more
}) {
  const L = { ...LIMITS, ...limits },
    leads = makeLeads({ desk, strange, used, ...more });
  // yes: the wiring that was said yes to, or ''. until: when it ends, 0 for never. what, in desk_api_got: the request an answer belongs to. ended: none while it's under way.
  db.exec(`CREATE TABLE IF NOT EXISTS desk_api (email TEXT NOT NULL, card TEXT NOT NULL, yes TEXT NOT NULL, until INTEGER NOT NULL, fails INTEGER NOT NULL DEFAULT 0, at INTEGER NOT NULL, PRIMARY KEY (email, card));
    CREATE TABLE IF NOT EXISTS desk_api_sent (email TEXT NOT NULL, card TEXT NOT NULL, at INTEGER NOT NULL, ended INTEGER);
    CREATE INDEX IF NOT EXISTS desk_api_sent_at ON desk_api_sent (email, at);
    CREATE TABLE IF NOT EXISTS desk_api_got (email TEXT NOT NULL, card TEXT NOT NULL, what TEXT NOT NULL, status INTEGER NOT NULL, body TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (email, card));`);
  const q = {
    get: db.prepare('SELECT * FROM desk_api WHERE email = ? AND card = ?'),
    all: db.prepare('SELECT * FROM desk_api WHERE email = ?'),
    allow: db.prepare('INSERT OR REPLACE INTO desk_api (email, card, yes, until, fails, at) VALUES (?, ?, ?, ?, 0, ?)'),
    fails: db.prepare('UPDATE desk_api SET fails = ? WHERE email = ? AND card = ?'),
    over: db.prepare('DELETE FROM desk_api WHERE email = ? AND card = ?'),
    sent: db.prepare('INSERT INTO desk_api_sent (email, card, at) VALUES (?, ?, ?)'),
    ended: db.prepare('UPDATE desk_api_sent SET ended = ? WHERE rowid = ?'),
    trim: db.prepare('DELETE FROM desk_api_sent WHERE at < ?'),
    ofCard: db.prepare('SELECT COUNT(*) AS n FROM desk_api_sent WHERE email = ? AND card = ? AND at > ?'),
    ofAll: db.prepare('SELECT COUNT(*) AS n FROM desk_api_sent WHERE email = ? AND at > ?'),
    got: db.prepare('SELECT * FROM desk_api_got WHERE email = ? AND card = ?'),
    keep: db.prepare(
      'INSERT OR REPLACE INTO desk_api_got (email, card, what, status, body, at) VALUES (?, ?, ?, ?, ?, ?)',
    ),
    gots: db.prepare('SELECT card, at FROM desk_api_got WHERE email = ?'),
    drop: db.prepare('DELETE FROM desk_api_got WHERE email = ? AND card = ?'),
    forget: ['desk_api', 'desk_api_sent', 'desk_api_got'].map((t) => db.prepare(`DELETE FROM ${t} WHERE email = ?`)),
  };
  /** Cards this server was asking for when it stopped: "email card". Those are never asked again by themselves. */
  const cut = new Set(
    db
      .prepare('SELECT email, card FROM desk_api_sent WHERE ended IS NULL')
      .all()
      .map((r) => `${r.email} ${r.card}`),
  );
  db.exec('UPDATE desk_api_sent SET ended = at WHERE ended IS NULL');
  const who = (email) => String(email).toLowerCase();
  /** An API call card of theirs as its board has it now, or null. */
  function paneOf(e, card) {
    for (const b of desk.list(e)) {
      const p = b.layout.panes.find((x) => x.id === card && x.app === 'api');
      if (p) return p;
    }
    return null;
  }
  const keyOf = (e, p) => (p?.keyed ? keys?.forHost(e, readAt(p.at).host || '') || null : null);

  // ---------- the yes ----------
  /** What a yes is to besides what's on the board: the card's own fields are there, as the first of what leads to it. */
  const own = (e, card) => {
    const p = paneOf(e, card);
    return p?.at ? ['api', keyOf(e, p)?.id || ''] : null;
  };
  /** Stands for all a yes covers, or '' without an address. Throws when a note can't be read. */
  const wiring = (email, card) => leads.wiring(who(email), card, () => own(who(email), card));
  /** Why each request has to be asked about by itself: 'delete', 'outside' (a stranger's words can reach it), 'others' (words that change unseen), or ''. */
  function eachTime(email, card) {
    const e = who(email),
      p = paneOf(e, card);
    if (!p || p.does === 'DELETE') return 'delete';
    return leads.eachInto(
      e,
      card,
      (c) => changes(p) || BLANK_PORT.test(c.in),
      // Reading, with every placeholder that a cord fills closed to words, and nothing of the owner's on the way.
      (cords, from) =>
        !changes(p) &&
        cords.every((c) => p.fills?.some((f) => f.name === p.blanks?.find((b) => b.port === c.in)?.name)) &&
        from.every((x) => BARE.has(x.app) && !mine(e, x.id)),
    );
  }
  /** Whether it may ask by itself, with things as they are (as: from wiring()). */
  function allowed(email, card, as) {
    const e = who(email),
      r = q.get.get(e, card);
    if (r && (r.yes !== as || (r.until && r.until <= now()))) q.over.run(e, card); // changed since, or too long ago
    return !!as && r?.yes === as && (!r.until || r.until > now()) && !eachTime(e, card);
  }
  /** When a yes given now would end, or 0. */
  const ends = (p) => (changes(p) ? now() + L.days * DAY : 0);
  /** Let a card ask by itself from now on. Throws when the trail can't take it down. */
  function allow(email, card, as) {
    const e = who(email),
      p = paneOf(e, card);
    trail.act(
      { do: 'api-allowed', who: e, card, site: readAt(p.at).host, method: p.does, version: as.slice(0, 16) },
      'grant',
    );
    q.allow.run(e, card, as, ends(p), now());
  }
  /** Taken back in Settings, or on the card. */
  function takeBack(email, card) {
    const e = who(email);
    if (q.over.run(e, card).changes) trail.tell({ do: 'api-off', who: e, card, why: 'person' }, 'grant');
    return { status: 200 };
  }
  // A board, or a prompt on one, changed: a yes to how it was is over, also when it's all put back later.
  desk.onChange?.((email) => {
    const e = who(email);
    for (const r of q.all.all(e)) {
      const is = own(e, r.card);
      if (!is || !r.yes.startsWith(`${leads.onBoard(e, r.card, is)}.`)) q.over.run(e, r.card);
    }
  }, 'acts');

  // ---------- asking ----------
  /** The request with what came in, or why it can't go whatever the answer to the question would be: { req, key }, or { no }. */
  function ready(email, card, values) {
    const e = who(email),
      p = paneOf(e, card);
    if (!p) return { no: 'This card isn’t on a board any more.' };
    if (!may(e)) return { no: 'API call cards are for whoever this Hetu belongs to.' };
    const req = requestOf(p, values);
    if (req.error) return { no: req.error };
    const shut = way.no(e, req.host, card);
    if (shut) return { no: shut };
    const all = [req.path, decoded(req.path), req.body || '', ...Object.values(req.headers)].join('\n');
    if (holds(e, all))
      return { no: 'One of your API keys or webhook addresses is in what it would send, so nothing was sent.' };
    const key = keyOf(e, p);
    if (p.keyed && (!key || key.no))
      return { no: key?.no || `Add a key for ${req.host} in Settings, API keys, first.` };
    return { req, key };
  }
  /** Ask the service. as: the wiring it was allowed with, now or by a yes to this very request. Answers { problem } or { problem: '', text }. */
  async function ask(email, card, values, as) {
    const e = who(email),
      p = paneOf(e, card),
      is = own(e, card);
    if (!is || !as || !as.startsWith(`${leads.onBoard(e, card, is)}.`))
      return { problem: 'Something changed just before it was sent, so it wasn’t. Try again.' };
    const { no, req, key } = ready(e, card, values);
    if (no) return { problem: no };
    q.trim.run(now() - DAY);
    const most = p.most || MOST.day;
    if (q.ofCard.get(e, card, now() - 60_000).n >= L.perMinute)
      return { problem: `Not asked: a card asks at most ${L.perMinute} times a minute.` };
    if (q.ofCard.get(e, card, now() - DAY).n >= most)
      return { problem: `Not asked: this card has had its ${most} for 24 hours. You can change that in its settings.` };
    if (q.ofAll.get(e, now() - DAY).n >= L.allPerDay)
      return { problem: `Not asked: that’s ${L.allPerDay} in 24 hours, the most Hetu will send for all your cards.` };
    let entry, lent;
    try {
      entry = trail.act({
        do: 'api',
        phase: 'begin',
        who: e,
        card,
        site: req.host,
        method: req.method,
        version: as.slice(0, 16),
      });
      lent = key ? keys.lend(e, req.host, key.id, card, req.headers) : null;
    } catch (err) {
      if (err.unwritten) return { problem: err.message };
      throw err;
    }
    const began = now(),
      tell = (ended, more) => trail.tell({ id: entry, do: 'api', phase: 'end', ended, ...more, ms: now() - began });
    if (lent?.no) {
      tell('not-sent');
      return { problem: lent.no };
    }
    const row = q.sent.run(e, card, now()).lastInsertRowid;
    let r = null,
      problem = '';
    try {
      const { host, method, path, body } = req,
        headers = {
          ...(lent?.headers || req.headers),
          ...(body === undefined ? {} : { 'content-length': String(Buffer.byteLength(body)) }),
        };
      r = await out(
        { host, method, path, headers, body, ms: L.ms, most: L.bytes },
        { lookup: strangerLookup(home, lookup) },
      );
      problem = refusal(host, r);
    } catch (err) {
      problem = broke(req, err);
      console.error('api call:', err.code || err.name);
    }
    q.ended.run(now(), row);
    lent?.over(r?.status);
    tell(r ? (problem ? 'refused' : 'done') : 'unknown', r ? { status: r.status } : {});
    counted(e, card, p, problem);
    if (problem) return { problem };
    return keep(e, card, p, r, lent);
  }
  const decoded = (path) => {
    try {
      return decodeURIComponent(path);
    } catch {
      return '';
    }
  };
  /** Words for a request that got no answer. Something that may change things might have arrived all the same. */
  function broke({ host, method }, err) {
    if (/not a public address/.test(err.message))
      return `${host} leads to Hetu’s own server or into a private network, so nothing was sent.`;
    if (/own address unknown/.test(err.message))
      return 'Hetu couldn’t check where that address leads, so nothing was sent. Try again.';
    if (['ENOTFOUND', 'EAI_AGAIN', 'ECONNREFUSED'].includes(err.code))
      return `${host} can’t be reached, so nothing was sent. Check the address.`;
    const may = method === 'GET' ? '' : ' It may have arrived all the same, so look there before you send it again.';
    return /too long/.test(err.message)
      ? `${host} answered with more than ${L.bytes / MB} MB.${may}`
      : ['TimeoutError', 'AbortError'].includes(err.name)
        ? `${host} didn’t answer in time.${may}`
        : `The connection to ${host} broke.${may}`;
  }
  /** Three failures in a row end a yes to change things. */
  function counted(e, card, p, problem) {
    const r = q.get.get(e, card);
    if (!r) return;
    const n = problem ? r.fails + 1 : 0;
    if (changes(p) && n >= L.fails) {
      q.over.run(e, card);
      trail.tell({ do: 'api-off', who: e, card, why: 'failed' }, 'grant');
    } else if (n !== r.fails) q.fails.run(n, e, card);
  }
  function keep(e, card, p, r, lent) {
    if (r.body.length && !/^text\/|json|xml|javascript/i.test(r.type) && r.type)
      return { problem: 'The answer isn’t text, and this card only reads text.' };
    const said = r.body.toString('utf8').replaceAll('\0', ''),
      body = lent ? lent.hide(said) : said;
    if (paneOf(e, card)) q.keep.run(e, card, askedKey(p), r.status, body, now());
    return { problem: '', ...handed(body, p) };
  }

  // ---------- what it gives out ----------
  const read = new Map(); // "email card" → { at, is }: an answer is asked for often, and read once
  /** What each outlet gives: { hands: { text, p1… }, missing: the names of parts that weren't there, long: whether all of it is too much for a cord }. */
  function handed(body, p, is = readAnswer(body).is) {
    const hands = { text: body.length > MAX_TEXT ? '' : body.trim() || 'Done' },
      missing = [];
    for (const x of p.picks || []) {
      const v = is === undefined ? undefined : partAt(is, x.path);
      if (v === undefined || v.length > MAX_TEXT) missing.push(x.name);
      hands[x.port] = v === undefined || v.length > MAX_TEXT ? '' : v;
    }
    return { hands, missing, long: body.length > MAX_TEXT };
  }
  /** What a card was answered last, if that's still what it asks: { hands, missing, long, status, at, size, is }, or null. */
  function last(email, p) {
    const e = who(email),
      r = q.got.get(e, p.id);
    if (!r || r.what !== askedKey(p)) return null;
    const k = `${e} ${p.id}`;
    if (read.get(k)?.at !== r.at) read.set(k, { at: r.at, is: readAnswer(r.body).is });
    const { is } = read.get(k);
    return { ...handed(r.body, p, is), status: r.status, at: r.at, size: Buffer.byteLength(r.body), is };
  }
  /** What the card on the desk shows of itself: its key by name, whether it may ask by itself and until when, and how much of the day's it has had. */
  function info(email, p) {
    const e = who(email),
      r = q.get.get(e, p.id),
      key = keyOf(e, p),
      { host = '' } = readAt(p.at),
      saved = host ? keys?.forHost(e, host) : null;
    return {
      host,
      yes: !!r && (!r.until || r.until > now()),
      until: r?.until || 0,
      key: saved ? { name: saved.name, ends: saved.ends, no: saved.no } : null,
      lacks: !!p.keyed && !key,
      today: q.ofCard.get(e, p.id, now() - DAY).n,
      paused: way.paused(e),
    };
  }
  /** The yeses that hold, for Settings: [{ card, host, does, keyed, until, at, used }]. */
  function yeses(email) {
    const e = who(email);
    return q.all.all(e).flatMap((r) => {
      const p = paneOf(e, r.card);
      if (!p || (r.until && r.until <= now())) return [];
      return [
        {
          card: r.card,
          host: readAt(p.at).host || '',
          does: p.does,
          keyed: !!p.keyed,
          until: r.until,
          at: r.at,
          stamp: r.yes,
          used: q.got.get(e, r.card)?.at || 0,
        },
      ];
    });
  }
  /** Those an agent set up that nobody has started: they'd ask at their first run. */
  const unasked = (email) =>
    desk.list(who(email)).flatMap((b) =>
      b.layout.panes
        .filter((p) => p.app === 'api' && p.wait && p.at && !q.get.get(who(email), p.id)?.yes)
        .map((p) => ({
          board: b.id,
          card: p.id,
          at: 0,
          to: readAt(p.at).host || '',
          does: p.does,
          key: !!p.keyed,
          start: true,
        })),
    );
  /** Forget the cards that are on no board. A day's grace, as for all that ai.js keeps. */
  function tidy(email, on) {
    const e = who(email);
    for (const r of [...q.all.all(e), ...q.gots.all(e)])
      if (!on.has(r.card) && r.at < now() - DAY) {
        q.over.run(e, r.card);
        q.drop.run(e, r.card);
        read.delete(`${e} ${r.card}`);
      }
  }
  /** Someone was cut off. */
  const forget = (email) => {
    for (const f of q.forget) f.run(who(email));
  };
  const people = () =>
    db
      .prepare('SELECT DISTINCT email FROM desk_api_got')
      .all()
      .map((r) => r.email);
  return {
    info,
    last,
    wiring,
    eachTime,
    allowed,
    allow,
    takeBack,
    ends,
    ready,
    ask,
    yeses,
    unasked,
    tidy,
    forget,
    people,
    cut,
  };
}
