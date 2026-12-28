// Send webhook cards on the desk (app 'send'): where each one sends to, and the sending itself. The card is a step in a chain
// (ai.js), so it also works with no page open.
//
// - An address is a secret, since whoever has it can use it. It goes in and never comes out: only its host and, when it's long,
//   its last four characters do. It's kept here by the card's id and not in the board, so it isn't in cords, versions, board files, the
//   library, the graph, a copy on a computer or anything the MCP can reach. It's sealed with the secret of the API keys (keys.js).
// - Nothing goes to an address before its owner has said yes on the card, to the words as they are. From then on it sends by itself, for
//   as long as nothing changes that the yes covers: the address, the form, the cards and cords whose words can reach the card, their
//   prompts, their code and the notes among them (wiring). Who made a change isn't always known, so any change asks again. One on a board
//   ends the yes for good, so that an older version put back doesn't bring it along.
// - Where a stranger's words can reach the card, or others that change without anything on the board changing (rows, news from the apps,
//   a card that agents may use), there's no such yes: each text is asked about by itself (eachTime).
// - Only to public addresses, over https, and never to this Hetu or anything else on its server: that would let a card call what
//   only listens here, or set off its own chain for ever. Looked up in the connection itself (strangerLookup).
// - What the other side answers isn't read, only its status number: nothing a stranger writes comes in this way.
// - The words go out as one text, so an AI that writes them can't set anything else at the other side. Laying out the JSON is a choice.
import crypto from 'node:crypto';
import dns from 'node:dns';
import https from 'node:https';
import os from 'node:os';
import { HOST, publicLookup } from '../people/keys.js';
import { makeLeads } from './leads.js';
import { NO_TRAIL } from '../system/trail.js';
import { OPEN_GATE } from '../system/gate.js';

const DAY = 24 * 3600_000,
  MAX_ADDRESS = 2000,
  MAX_MS = 20_000;
export const LIMITS = { perMinute: 10, perDay: 500, bytes: 20_000 }; // for one card, for all of a person's, and in one text
export const FORMS = ['text', 'json', 'plain'];
const plainName = (host) => host.toLowerCase().replace(/\.$/, '');
const within = (host, domain) => host === domain || host.endsWith(`.${domain}`);

/** An address as typed: { host, path }, or { error }. */
export function readAddress(typed) {
  const text = String(typed ?? '').trim();
  if (!text) return { error: 'Paste the address first.' };
  if (/^http:/i.test(text))
    return { error: 'The address has to start with https://, or your words would travel unprotected.' };
  let u = null;
  try {
    u = new URL(/^https:\/\//i.test(text) ? text : `https://${text}`);
  } catch {}
  const wrong = { error: 'The address should look like https://hooks.example.com/…' };
  if (!u || text.length > MAX_ADDRESS || /[\s\\]/.test(text)) return wrong;
  if (u.username || u.password) return { error: 'Leave out the name and password in front of the @.' };
  if (u.port) return { error: 'Hetu can’t send to an address with a port number in it.' };
  const host = plainName(u.hostname);
  return HOST.test(host) && !/\.(local|localhost|internal|ts\.net|home\.arpa)$/.test(host)
    ? { host, path: u.pathname + u.search }
    : wrong;
}

/** The words as they go out: { type, body }, or { error }. json: they are the JSON themselves. */
export function bodyOf(text, host, form = 'text') {
  if (form === 'plain') return { type: 'text/plain; charset=utf-8', body: text };
  const type = 'application/json',
    is = (...all) => all.some((d) => within(host, d));
  if (form === 'json') {
    const bare = /^```(?:json)?\s*\n([\s\S]*?)\n```$/.exec(text.trim())?.[1] ?? text;
    try {
      const v = JSON.parse(bare);
      if (v && typeof v === 'object') return { type, body: bare.trim() };
    } catch {}
    return {
      error: 'What came in isn’t JSON, so nothing was sent. Choose Text in the card’s settings, or lay it out as JSON.',
    };
  }
  // Discord has names of its own, and is told not to call anyone, whatever the text says.
  if (is('discord.com', 'discordapp.com'))
    return text.length > 2000
      ? { error: 'Discord takes at most 2,000 characters, so nothing was sent.' }
      : { type, body: JSON.stringify({ content: text, allowed_mentions: { parse: [] } }) };
  // Slack reads <…> as calls to people and channels unless these three signs are written this way.
  if (is('slack.com', 'slack-gov.com')) text = text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  return { type, body: JSON.stringify({ text }) };
}

/** Post it, without following redirects or reading the answer. Answers its status. more: other connection settings, for trying it out. */
export function post({ host, path, type, body, lookup, ms = MAX_MS }, more = {}) {
  return new Promise((resolve, reject) => {
    const req = https.request(
      {
        host,
        port: 443,
        path,
        method: 'POST',
        headers: { 'content-type': type, 'content-length': String(Buffer.byteLength(body)), 'user-agent': 'Hetu' },
        lookup,
        agent: false,
        signal: AbortSignal.timeout(ms),
        ...more,
      },
      (res) => {
        res.on('error', () => {});
        resolve(res.statusCode);
        res.destroy();
      },
    );
    req.on('error', reject);
    // An answer of 101 comes this way and not as a response. Its connection stays open, past the time limit too, so it's ended here.
    req.on('upgrade', (res, socket) => {
      resolve(res.statusCode);
      socket.destroy();
    });
    req.on('close', () => reject(Object.assign(new Error('closed without an answer'), { code: 'ECONNRESET' }))); // does nothing once there was one
    req.end(body);
  });
}

/** The addresses of this server's network cards. */
const cards = () =>
  Object.values(os.networkInterfaces())
    .flat()
    .map((x) => x.address);
/**
 * The connection's own lookup, so that the name can't lead elsewhere in between: only public addresses, and none of this server's, which
 * are those of its network cards and where its own name leads (home). A name with even one of those is refused, and so is any when that can't be found out.
 */
export const strangerLookup =
  (home, lookup = dns.lookup, mine = cards) =>
  (host, options, done) =>
    publicLookup(
      host,
      { ...options, all: true },
      (err, found) => {
        if (err) return done(err);
        const check = (own) =>
          found.some((x) => own.has(x.address))
            ? done(new Error('not a public address'))
            : options.all
              ? done(null, found)
              : done(null, found[0].address, found[0].family);
        if (!home) return check(new Set(mine()));
        lookup(home, { all: true }, (no, ours) =>
          no ? done(new Error('own address unknown')) : check(new Set([...mine(), ...ours.map((x) => x.address)])),
        );
      },
      lookup,
    );

/** Why it wasn't taken, in words for the card, or '' when it was. */
function refusal(host, status) {
  if (status >= 200 && status < 300) return '';
  if (status >= 300 && status < 400)
    return `${host} sent it on to another address, and Hetu doesn’t follow. Use the address it leads to.`;
  if ([401, 403, 404, 410].includes(status)) return `${host} didn’t take it (${status}). Check the address.`;
  if (status === 429) return `${host} is getting too much just now (429). Send less often.`;
  return status >= 500
    ? `${host} has trouble of its own (${status}). Try again later.`
    : `${host} didn’t take it (${status}). It may want the words laid out another way.`;
}

/**
 * secret: 32 bytes (keysSecret). home: this Hetu's own host name, or '' for none; site: the domain its apps are on ('home.test').
 * stampOf(email, card): the stamp of a custom card's code (made.js). readNote(email, id): a note, or null. asks(email): what each Semantic card is
 * asked, by card. strange(email, card): whether text from outside Hetu can reach it. used(email, card): whether agents may use it. holds(email, text):
 * whether one of the person's API keys is in a text. may(email): whether they may still send. way: what holds for all that goes out (system/gate.js). out, lookup: how requests go out and names are looked up; tests give their own.
 */
export function makeSends({
  db,
  desk,
  secret,
  home = '',
  site = '',
  stampOf = () => null,
  readNote = async () => null,
  asks = () => new Map(),
  strange = () => false,
  used = () => false,
  holds = () => false,
  itemOn = () => '',
  may = () => true,
  way = OPEN_GATE,
  trail = NO_TRAIL,
  out = post,
  lookup = dns.lookup,
  now = Date.now,
  limits = {},
}) {
  const L = { ...LIMITS, ...limits };
  // yes: the wiring that was said yes to, or ''. at: when the address was given. ended: when a send was over, or none while it's under way.
  db.exec(`CREATE TABLE IF NOT EXISTS desk_sends (email TEXT NOT NULL, card TEXT NOT NULL, id TEXT NOT NULL, host TEXT NOT NULL, ends TEXT NOT NULL, box BLOB NOT NULL,
    form TEXT NOT NULL DEFAULT 'text', yes TEXT NOT NULL DEFAULT '', at INTEGER NOT NULL, PRIMARY KEY (email, card));
    CREATE TABLE IF NOT EXISTS desk_sent (email TEXT NOT NULL, card TEXT NOT NULL, at INTEGER NOT NULL, ended INTEGER);
    CREATE INDEX IF NOT EXISTS desk_sent_at ON desk_sent (email, at);`);
  const q = {
    get: db.prepare('SELECT * FROM desk_sends WHERE email = ? AND card = ?'),
    all: db.prepare('SELECT * FROM desk_sends WHERE email = ?'),
    set: db.prepare(
      "INSERT OR REPLACE INTO desk_sends (email, card, id, host, ends, box, form, yes, at) VALUES (?, ?, ?, ?, ?, ?, ?, '', ?)",
    ),
    form: db.prepare("UPDATE desk_sends SET form = ?, yes = '' WHERE email = ? AND card = ?"),
    yes: db.prepare('UPDATE desk_sends SET yes = ? WHERE email = ? AND card = ?'),
    drop: db.prepare('DELETE FROM desk_sends WHERE email = ? AND card = ?'),
    dropAll: db.prepare('DELETE FROM desk_sends WHERE email = ?'),
    sent: db.prepare('INSERT INTO desk_sent (email, card, at) VALUES (?, ?, ?)'),
    ended: db.prepare('UPDATE desk_sent SET ended = ? WHERE rowid = ?'),
    trim: db.prepare('DELETE FROM desk_sent WHERE at < ?'),
    ofCard: db.prepare('SELECT COUNT(*) AS n FROM desk_sent WHERE email = ? AND card = ? AND at > ?'),
    ofAll: db.prepare('SELECT COUNT(*) AS n FROM desk_sent WHERE email = ? AND at > ?'),
  };
  /** Cards this server was sending for when it stopped: "email card". Those are never sent again by themselves. */
  const cut = new Set(
    db
      .prepare('SELECT email, card FROM desk_sent WHERE ended IS NULL')
      .all()
      .map((r) => `${r.email} ${r.card}`),
  );
  db.exec('UPDATE desk_sent SET ended = at WHERE ended IS NULL');
  const who = (email) => String(email).toLowerCase();

  // Sealed together with what it is and whose, so that neither a row moved to another card nor a saved API key opens here.
  const bound = (r) => Buffer.from(JSON.stringify(['send', r.email, r.card, r.id, r.host]));
  function seal(row, path) {
    const iv = crypto.randomBytes(12),
      c = crypto.createCipheriv('aes-256-gcm', secret, iv);
    c.setAAD(bound(row));
    const text = Buffer.concat([c.update(path, 'utf8'), c.final()]);
    return Buffer.concat([iv, c.getAuthTag(), text]);
  }
  /** The part after the host, or null when this server can't open it (after a restore, say). */
  function open(row) {
    try {
      const box = Buffer.from(row.box),
        d = crypto.createDecipheriv('aes-256-gcm', secret, box.subarray(0, 12), { authTagLength: 16 });
      d.setAAD(bound(row));
      d.setAuthTag(box.subarray(12, 28));
      return Buffer.concat([d.update(box.subarray(28)), d.final()]).toString('utf8');
    } catch {
      return null;
    }
  }
  const isOurs = (host) => (!!home && host === home) || (!!site && within(host, site));

  /** What the card shows of its address: { host, ends, form }, or null without one. */
  function info(email, card) {
    const r = q.get.get(who(email), card);
    return r ? { host: r.host, ends: r.ends, form: r.form } : null;
  }
  /** Give a card its address. The yes for the one before doesn't hold for it. */
  function set(email, card, typed) {
    const e = who(email),
      a = readAddress(typed);
    if (a.error) return { status: 400, error: a.error };
    if (isOurs(a.host))
      return {
        status: 400,
        error: 'That address is one of Hetu’s own. To start another chain here, plug this one into it.',
      };
    const row = { email: e, card, id: crypto.randomBytes(8).toString('hex'), host: a.host };
    q.set.run(
      e,
      card,
      row.id,
      a.host,
      a.path.length >= 20 ? a.path.slice(-4) : '',
      seal(row, a.path),
      info(e, card)?.form || 'text',
      now(),
    );
    return { status: 200, to: info(e, card) };
  }
  /** How the words go out: as one text (the usual), as the JSON they are, or plain. The yes was to another form, so it's over. */
  function dress(email, card, form) {
    if (!FORMS.includes(form)) return { status: 400, error: 'Choose Text, JSON or Plain text.' };
    if (!q.form.run(form, who(email), card).changes) return { status: 404, error: 'Give it an address first.' };
    return { status: 200, to: info(email, card) };
  }
  const remove = (email, card) => {
    q.drop.run(who(email), card);
    return { status: 200, to: null };
  };
  /** Someone was cut off. */
  const forget = (email) => {
    q.dropAll.run(who(email));
  };
  /** Forget the addresses of cards that are on no board any more. A day's grace, as for all that ai.js keeps. */
  function tidy(email, on) {
    for (const r of q.all.all(who(email))) if (!on.has(r.card) && r.at < now() - DAY) q.drop.run(r.email, r.card);
  }
  /** Whether a text has one of this person's addresses in it, so that it doesn't leave with a board (boardfile.js). */
  const inside = (email, text) =>
    q.all.all(who(email)).some((r) => {
      const path = open(r);
      return !!path && path.length > 8 && (text.includes(path) || text.includes(JSON.stringify(path).slice(1, -1)));
    });

  // ---------- the yes ----------
  const leads = makeLeads({ desk, stampOf, readNote, asks, strange, used, itemOn }),
    onBoard = (e, r) => leads.onBoard(e, r.card, [r.id, r.form]),
    eachTime = leads.eachTime;
  /** Stands for all a yes covers (leads.js), or '' when there's no address. Throws when a note can't be read. */
  function wiring(email, card) {
    const e = who(email);
    return leads.wiring(e, card, () => {
      const r = q.get.get(e, card);
      return r ? [r.id, r.form] : null;
    });
  }
  /** Whether it may send by itself, with things as they are (as: from wiring()). */
  function allowed(email, card, as) {
    const yes = q.get.get(who(email), card)?.yes;
    if (yes && yes !== as) q.yes.run('', who(email), card); // changed since, so it's over
    return !!as && yes === as && !eachTime(email, card);
  }
  /** Let a card send by itself from now on. Throws when the trail can't take it down. */
  function allow(email, card, as) {
    trail.act(
      { do: 'send-allowed', who: who(email), card, to: q.get.get(who(email), card).id, version: as.slice(0, 16) },
      'grant',
    );
    q.yes.run(as, who(email), card);
  }
  // A board, or a prompt on one, changed: a yes to how it was is over, also when it's all put back later.
  desk.onChange?.((email) => {
    const e = who(email);
    for (const r of q.all.all(e)) if (r.yes && !r.yes.startsWith(`${onBoard(e, r)}.`)) q.yes.run('', e, r.card);
  }, 'acts');

  // ---------- sending ----------
  /** Why a text can't go to a card's address, whatever the answer to the question would be, or ''. */
  function check(email, card, text) {
    const e = who(email),
      r = q.get.get(e, card);
    if (!r) return 'Give it an address first.';
    if (!may(e)) return 'Send webhook cards are for whoever this Hetu belongs to.';
    if (Buffer.byteLength(text) > L.bytes) return `That’s too long to send: ${L.bytes / 1000} KB at most.`;
    if (holds(e, text) || inside(e, text))
      return 'One of your API keys or webhook addresses is in the text, so nothing was sent.';
    return bodyOf(text, r.host, r.form).error || '';
  }
  /**
   * Send a text to a card's address. as: the wiring it was allowed with, now or by a yes to this very text. Answers { problem }: why it
   * wasn't taken, or ''. It's never tried twice: what broke off may have arrived.
   */
  async function send(email, card, text, as) {
    const e = who(email),
      r = q.get.get(e, card),
      path = r && open(r);
    if (!r) return { problem: 'Give it an address first.' };
    if (path === null) return { problem: 'Hetu can’t read its address any more. Paste it again.' };
    if (!as || !as.startsWith(`${onBoard(e, r)}.`))
      return { problem: 'Something changed just before it was sent, so it wasn’t. Try again.' };
    if (isOurs(r.host)) return { problem: 'That address is one of Hetu’s own, so nothing was sent.' };
    const no = check(e, card, text) || way.no(e, r.host, card);
    if (no) return { problem: no };
    q.trim.run(now() - DAY);
    if (q.ofCard.get(e, card, now() - 60_000).n >= L.perMinute)
      return { problem: `Not sent: a card sends at most ${L.perMinute} times a minute.` };
    if (q.ofAll.get(e, now() - DAY).n >= L.perDay)
      return { problem: `Not sent: that’s ${L.perDay} in 24 hours, the most Hetu will send.` };
    let entry;
    try {
      entry = trail.act({ do: 'send', phase: 'begin', who: e, card, to: r.id, size: text.length });
    } catch (err) {
      if (err.unwritten) return { problem: err.message };
      throw err;
    }
    const row = q.sent.run(e, card, now()).lastInsertRowid,
      began = now();
    const over = (ended, more) => {
      q.ended.run(now(), row);
      trail.tell({ id: entry, do: 'send', phase: 'end', to: r.id, ended, ...more, ms: now() - began });
    };
    try {
      const status = await out({
          host: r.host,
          path,
          ...bodyOf(text, r.host, r.form),
          lookup: strangerLookup(home, lookup),
        }),
        problem = refusal(r.host, status);
      over(problem ? 'refused' : 'done', { status });
      return { problem };
    } catch (err) {
      const known = /not a public address/.test(err.message)
        ? `${r.host} leads to Hetu’s own server or into a private network, so nothing was sent.`
        : /own address unknown/.test(err.message)
          ? 'Hetu couldn’t check where that address leads, so nothing was sent. Try again.'
          : ['ENOTFOUND', 'EAI_AGAIN', 'ECONNREFUSED'].includes(err.code)
            ? `${r.host} can’t be reached, so nothing was sent. Check the address.`
            : '';
      over(known ? 'not-sent' : 'unknown');
      console.error('send webhook:', err.code || err.name);
      return {
        problem:
          known ||
          (['TimeoutError', 'AbortError'].includes(err.name)
            ? `${r.host} didn’t answer in time.`
            : `The connection to ${r.host} broke.`) +
            ' It may have arrived all the same, so look there before you send it again.',
      };
    }
  }

  /** Everyone with an address kept here. */
  const people = () =>
    db
      .prepare('SELECT DISTINCT email FROM desk_sends')
      .all()
      .map((r) => r.email);
  return { people, info, set, dress, remove, forget, tidy, inside, wiring, eachTime, allowed, allow, check, send, cut };
}
