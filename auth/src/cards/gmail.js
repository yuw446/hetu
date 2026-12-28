// Gmail cards (app 'gmail'): drafts in the owner's own Gmail, one for each guest, which the owner sends from Gmail.
//
// - Hetu never sends one. Google has no permission for drafts alone: the one asked for here (gmail.compose) also allows sending, so it's
//   this file that holds it back. ask() is the only way to Gmail, and knows two requests: make a draft, and change a draft made here.
// - Only the owner's own press on the card makes drafts, of the emails as the card showed them. No chain, timer, card's code or agent can.
// - What Google gives for it (a refresh token) is sealed with the secret of the API keys (keys.js) with whose it is. It never comes out: the
//   card gets the account's address and nothing else. Connecting asks for a fresh check (check.js). Disconnecting also ends it at Google,
//   and two weeks without a draft disconnect it by themselves, since whoever broke into this server could send with it.
// - A draft that was sent or deleted in Gmail isn't made again by itself, and neither is one that Google may or may not have made.
import crypto from 'node:crypto';
import { AT_ONCE, FIELDS, FIRST, isMail, oneLine, plain, signOf } from '../../desk/cards/gmail-rules.js';
import { NO_TRAIL } from '../system/trail.js';

export const APP = 'gmail',
  BACK = '/auth/gmail/callback',
  SCOPE = 'https://www.googleapis.com/auth/gmail.compose';
const DRAFTS = 'https://gmail.googleapis.com/gmail/v1/users/me/drafts',
  REVOKE = 'https://oauth2.googleapis.com/revoke';
const STARTED = 10 * 60_000,
  GONE = 7 * 24 * 3600_000,
  IDLE = 14 * 24 * 3600_000,
  MOST = 30,
  PER_DAY = 400,
  DRAFT = /^[A-Za-z0-9_-]{1,100}$/;
const sha = (s) => crypto.createHash('sha256').update(s).digest('base64url');

/** A text in an email's head: as it is when it's plain, or else in pieces of base64 (RFC 2047), none cut inside a character. */
function headed(text) {
  if (/^[\x20-\x7e]*$/.test(text) && text.length < 70 && !text.includes('=?')) return text;
  const parts = [''];
  for (const c of text) {
    if (Buffer.byteLength(parts.at(-1) + c) > 42) parts.push('');
    parts[parts.length - 1] += c;
  }
  return parts.map((p) => `=?UTF-8?B?${Buffer.from(p).toString('base64')}?=`).join('\r\n ');
}
/** The whole email, as Gmail takes it. Gmail puts in who it's from. */
export function letter({ to, subject, text }) {
  if (!isMail(to)) throw new Error('not an address');
  const body = Buffer.from(text.replace(/\r?\n/g, '\r\n'))
    .toString('base64')
    .replace(/.{76}(?=.)/g, '$&\r\n');
  return [
    `To: ${to}`,
    `Subject: ${headed(oneLine(subject, FIELDS.subject))}`,
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset=UTF-8',
    'Content-Transfer-Encoding: base64',
    '',
    body,
  ].join('\r\n');
}

/** google: { clientId, secret, authUrl, tokenUrl }, a client made for this alone, so that signing in to Hetu never depends on it. secret: 32 bytes (keysSecret). may(email): whether this person may have it. */
export function makeGmail({
  db,
  desk,
  google,
  secret,
  base,
  may = () => true,
  trail = NO_TRAIL,
  fetchImpl = fetch,
  now = Date.now,
}) {
  db.exec(`CREATE TABLE IF NOT EXISTS desk_gmail (email TEXT PRIMARY KEY, id TEXT NOT NULL, account TEXT NOT NULL, box BLOB NOT NULL, at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS desk_gmail_cards (email TEXT NOT NULL, card TEXT NOT NULL, doc TEXT NOT NULL, gone INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (email, card));
    CREATE TABLE IF NOT EXISTS desk_gmail_drafts (email TEXT NOT NULL, card TEXT NOT NULL, key TEXT NOT NULL, account TEXT NOT NULL, draft TEXT NOT NULL, sign TEXT NOT NULL, state TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (email, card, key));`);
  const q = {
    link: db.prepare('SELECT * FROM desk_gmail WHERE email = ?'),
    join: db.prepare('INSERT OR REPLACE INTO desk_gmail (email, id, account, box, at) VALUES (?, ?, ?, ?, ?)'),
    part: db.prepare('DELETE FROM desk_gmail WHERE email = ? AND id = ?'),
    used: db.prepare('UPDATE desk_gmail SET at = ? WHERE email = ? AND id = ?'),
    idle: db.prepare('SELECT email FROM desk_gmail WHERE at < ?'),
    card: db.prepare('SELECT * FROM desk_gmail_cards WHERE email = ? AND card = ?'),
    cards: db.prepare('SELECT * FROM desk_gmail_cards WHERE email = ?'),
    keep: db.prepare(
      'INSERT INTO desk_gmail_cards (email, card, doc) VALUES (?, ?, ?) ON CONFLICT DO UPDATE SET doc = excluded.doc',
    ),
    gone: db.prepare('UPDATE desk_gmail_cards SET gone = ? WHERE email = ? AND card = ?'),
    people: db.prepare('SELECT DISTINCT email FROM desk_gmail_cards'),
    drop: db.prepare('DELETE FROM desk_gmail_cards WHERE email = ? AND card = ?'),
    dropDrafts: db.prepare('DELETE FROM desk_gmail_drafts WHERE email = ? AND card = ?'),
    draft: db.prepare('SELECT * FROM desk_gmail_drafts WHERE email = ? AND card = ? AND key = ?'),
    drafts: db.prepare('SELECT * FROM desk_gmail_drafts WHERE email = ? AND card = ?'),
    note: db.prepare(
      'INSERT OR REPLACE INTO desk_gmail_drafts (email, card, key, account, draft, sign, state, at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
    ),
    none: db.prepare('DELETE FROM desk_gmail_drafts WHERE email = ? AND card = ? AND key = ?'),
    today: db.prepare('SELECT COUNT(*) AS n FROM desk_gmail_drafts WHERE email = ? AND at > ?'),
  };
  const who = (email) => String(email).toLowerCase(),
    no = (status, error) => ({ status, error }),
    ready = () => !!google.clientId && !!google.secret;
  const started = new Map(),
    passes = new Map(),
    busy = new Set(); // sign-ins under way by their state, short-lived access by person, and who is making drafts

  const bound = (e, id, account) => Buffer.from(JSON.stringify(['gmail', e, id, account]));
  function seal(e, id, account, token) {
    const iv = crypto.randomBytes(12),
      c = crypto.createCipheriv('aes-256-gcm', secret, iv);
    c.setAAD(bound(e, id, account));
    const text = Buffer.concat([c.update(token, 'utf8'), c.final()]);
    return Buffer.concat([iv, c.getAuthTag(), text]);
  }
  function open(r) {
    try {
      const b = Buffer.from(r.box),
        d = crypto.createDecipheriv('aes-256-gcm', secret, b.subarray(0, 12), { authTagLength: 16 });
      d.setAAD(bound(r.email, r.id, r.account));
      d.setAuthTag(b.subarray(12, 28));
      return Buffer.concat([d.update(b.subarray(28)), d.final()]).toString('utf8');
    } catch {
      return null;
    }
  }
  const post = (url, fields) =>
    fetchImpl(url, {
      method: 'POST',
      redirect: 'error',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams(fields),
      signal: AbortSignal.timeout(15_000),
    });
  const said = async (r) => {
    try {
      return await r.json();
    } catch {
      return {};
    }
  };

  /** Google's page where they allow it. session: what tells this browser's sign-in from others, so that nobody else can finish it. */
  function begin(email, session, at = now()) {
    if (!may(email)) return no(403, 'Gmail cards are for whoever this Hetu belongs to.');
    if (!ready()) return no(409, 'Gmail isn’t set up on this Hetu yet.');
    for (const [k, s] of started) if (s.until < at) started.delete(k);
    if (started.size >= 50) started.delete(started.keys().next().value);
    const state = crypto.randomBytes(24).toString('base64url'),
      proof = crypto.randomBytes(32).toString('base64url'),
      u = new URL(google.authUrl);
    started.set(state, { e: who(email), session: sha(String(session)), proof, until: at + STARTED });
    u.search = new URLSearchParams({
      client_id: google.clientId,
      redirect_uri: base + BACK,
      response_type: 'code',
      scope: `openid email ${SCOPE}`,
      state,
      access_type: 'offline',
      prompt: 'consent',
      login_hint: who(email),
      code_challenge: sha(proof),
      code_challenge_method: 'S256',
    }).toString();
    return { status: 200, go: u.toString() };
  }
  /** Whether this browser has a sign-in under way with this state, so that a made-up link back is never written down as one. */
  const began = (email, session, params) => {
    const s = started.get(params.get('state') || '');
    return !!s && s.e === who(email) && s.session === sha(String(session));
  };
  /** Back from Google. Answers '' when Gmail is connected, or what went wrong. */
  async function finish(email, session, params) {
    const s = started.get(params.get('state') || '');
    started.delete(params.get('state') || '');
    if (!s || !email || s.until < now() || s.e !== who(email) || s.session !== sha(String(session)))
      return 'That took too long, or was started somewhere else. Start again from the card.';
    if (params.get('error') || !params.get('code')) return 'Gmail wasn’t connected, since it was cancelled at Google.';
    if (!may(s.e)) return 'Gmail cards are for whoever this Hetu belongs to.';
    const r = await post(google.tokenUrl, {
        code: params.get('code'),
        client_id: google.clientId,
        client_secret: google.secret,
        redirect_uri: base + BACK,
        grant_type: 'authorization_code',
        code_verifier: s.proof,
      }).catch(() => null),
      t = r ? await said(r) : {};
    if (!r?.ok || !t.access_token) return 'Google didn’t confirm it. Start again from the card.';
    if (
      !String(t.scope || '')
        .split(' ')
        .includes(SCOPE)
    )
      return 'Google’s page has a box for drafts, and it wasn’t ticked. Start again, and tick it.';
    if (!t.refresh_token) return 'Google gave access for an hour only. Start again from the card.';
    let claims = {};
    try {
      claims = JSON.parse(Buffer.from(String(t.id_token).split('.')[1], 'base64url').toString());
    } catch {}
    const account = String(claims.email || '').toLowerCase();
    if (claims.aud !== google.clientId || claims.email_verified !== true || !isMail(account))
      return 'Google didn’t say which account it is. Start again from the card.';
    const id = crypto.randomBytes(8).toString('hex');
    q.join.run(s.e, id, account, seal(s.e, id, account, t.refresh_token), now());
    passes.set(s.e, { id, token: t.access_token, until: now() + (Number(t.expires_in) || 3600) * 1000 - 60_000 });
    return '';
  }
  /** Forget it here, and then at Google. at: whether Google took it back too. */
  async function disconnect(email) {
    const e = who(email),
      r = q.link.get(e),
      token = r && open(r);
    passes.delete(e);
    if (!r) return { status: 200, ended: true };
    q.part.run(e, r.id);
    const back = token ? await post(REVOKE, { token }).catch(() => null) : null;
    return { status: 200, ended: !!back?.ok };
  }
  const forget = (email) => {
    disconnect(email).catch(() => {});
  }; // someone was cut off

  class Trouble extends Error {}
  async function pass(e, r) {
    const p = passes.get(e);
    if (p?.id === r.id && p.until > now()) return p.token;
    const token = open(r);
    if (!token) throw new Trouble('Hetu can’t open what it kept for Gmail. Disconnect it, then connect again.');
    const a = await post(google.tokenUrl, {
        refresh_token: token,
        client_id: google.clientId,
        client_secret: google.secret,
        grant_type: 'refresh_token',
      }).catch(() => null),
      t = a ? await said(a) : {};
    if (t.error === 'invalid_grant') {
      q.part.run(e, r.id);
      passes.delete(e);
      throw new Trouble('Google ended the connection. Connect Gmail again.');
    }
    if (!a?.ok || !t.access_token) throw new Trouble('Google can’t be reached just now. Try again in a moment.');
    if (q.link.get(e)?.id !== r.id) throw new Trouble('Gmail was disconnected.');
    passes.set(e, { id: r.id, token: t.access_token, until: now() + (Number(t.expires_in) || 3600) * 1000 - 60_000 });
    return t.access_token;
  }
  /** The only two requests that ever go to Gmail: a new draft, or other words in a draft with this id. */
  function ask(token, mail, draft = '') {
    if (draft && !DRAFT.test(draft)) throw new Error('not a draft');
    return fetchImpl(draft ? `${DRAFTS}/${draft}` : DRAFTS, {
      method: draft ? 'PUT' : 'POST',
      redirect: 'error',
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      signal: AbortSignal.timeout(20_000),
      body: JSON.stringify({ message: { raw: Buffer.from(letter(mail)).toString('base64url') } }),
    });
  }

  const cleaned = (o, was = FIRST) =>
    Object.fromEntries(
      Object.entries(FIELDS).map(([k, most]) => [k, typeof o?.[k] === 'string' ? plain(o[k], most) : was[k]]),
    );
  /** The Gmail cards on this person's saved boards. A card that went is noted at once, and a week later what it held is gone for good, also when an old board is put back. */
  function sweep(e) {
    const on = new Set(desk.look(e).flatMap((b) => b.layout.panes.filter((p) => p.app === APP).map((p) => p.id))),
      kept = new Set(desk.away.cards(e));
    for (const r of q.cards.all(e)) {
      if (kept.has(r.card)) {
        if (r.gone) q.gone.run(0, e, r.card);
        continue;
      } // on a closed board, which keeps it
      if (r.gone && r.gone < now() - GONE) {
        q.dropDrafts.run(e, r.card);
        q.drop.run(e, r.card);
      } else if (on.has(r.card)) {
        if (r.gone) q.gone.run(0, e, r.card);
      } else if (!r.gone) q.gone.run(now(), e, r.card);
    }
    return on;
  }
  const here = (e, card) => sweep(e).has(card);
  desk.onChange((email) => sweep(who(email)), 'acts');
  /** For everyone, once a day (server.js). desk_gmail's at is when it was connected or last used. */
  const tidy = () => {
    for (const { email } of q.people.all()) sweep(email);
    for (const { email } of q.idle.all(now() - IDLE))
      if (!busy.has(email))
        trail
          .around({ do: 'gmail-disconnected', who: email, why: 'unused' }, () => disconnect(email), {
            safer: true,
            kind: 'grant',
          })
          .catch((x) => console.error('gmail', String(x.message || x)));
  };
  tidy();
  const MISSING = 'That card isn’t on a saved board.';
  function state(email, card) {
    const e = who(email);
    if (!here(e, card)) return no(404, MISSING);
    const r = q.card.get(e, card),
      link = q.link.get(e);
    return {
      status: 200,
      ready: ready(),
      account: link?.account || '',
      doc: r ? cleaned(JSON.parse(r.doc)) : { ...FIRST },
      drafts: Object.fromEntries(
        q.drafts
          .all(e, card)
          .filter((d) => d.account === link?.account)
          .map((d) => [d.key, { state: d.state, sign: d.sign, at: d.at }]),
      ),
    };
  }
  function save(email, card, doc) {
    const e = who(email);
    if (!here(e, card)) return no(404, MISSING);
    const r = q.card.get(e, card);
    if (!r && q.cards.all(e).length >= MOST) return no(409, `There’s room for ${MOST} Gmail cards. Delete one first.`);
    q.keep.run(e, card, JSON.stringify(cleaned(doc, r ? cleaned(JSON.parse(r.doc)) : FIRST)));
    return { status: 200 };
  }
  /** Make these drafts, or change the ones made before: [{ key, to, subject, text, again }], exactly as the card showed them. again: another one for a guest whose draft was sent or deleted. */
  async function make(email, card, mails, account) {
    const e = who(email),
      link = q.link.get(e);
    if (!here(e, card)) return no(404, MISSING);
    if (!may(e)) return no(403, 'Gmail cards are for whoever this Hetu belongs to.');
    if (!link) return no(409, 'Connect Gmail first.');
    if (link.account !== account)
      return no(409, 'Another Gmail account is connected now. Look again, then press once more.');
    if (
      !Array.isArray(mails) ||
      !mails.length ||
      mails.length > AT_ONCE ||
      new Set(mails.map((m) => m?.key)).size < mails.length
    )
      return no(400, 'Those emails can’t be read.');
    const all = mails.map((m) => ({
      key: m?.key,
      to: m?.to,
      subject: oneLine(m?.subject, FIELDS.subject),
      text: plain(m?.text, FIELDS.words + 500),
      again: m?.again === true,
    }));
    if (all.some((m) => typeof m.key !== 'string' || !m.key || m.key.length > 100 || !isMail(m.to) || !m.text.trim()))
      return no(400, 'Those emails can’t be read.');
    if (busy.has(e)) return no(409, 'Drafts are being made already.');
    if (q.today.get(e, now() - 24 * 3600_000).n + all.length > PER_DAY)
      return no(429, `${PER_DAY} drafts a day is the most.`);
    if (!q.card.get(e, card)) {
      const kept = save(e, card, {});
      if (kept.status !== 200) return kept;
    }
    const id = trail.act({ do: 'drafts-made', who: e, card, drafts: all.length, phase: 'begin' }); // written down first, or not done
    busy.add(e);
    let error = '',
      made = 0,
      changed = 0,
      ended = 'failed';
    try {
      for (const m of all) {
        const old = q.draft.get(e, card, m.key),
          was = old?.account === account && !m.again ? old : null,
          sign = signOf(m);
        if (was && (was.state !== 'made' || was.sign === sign)) continue;
        const token = await pass(e, link),
          note = (state, draft) => q.note.run(e, card, m.key, account, draft, sign, state, now());
        if (q.link.get(e)?.id !== link.id) throw new Trouble('Gmail was disconnected.');
        if (!was) note('unsure', ''); // until Google answers, so that a restart in between can't make it twice
        let r;
        try {
          r = await ask(token, m, was?.draft);
        } catch {
          throw new Trouble(
            was
              ? 'Gmail can’t be reached just now. Try again in a moment.'
              : 'Gmail didn’t answer, so one draft may or may not be there. Look in Gmail.',
          );
        }
        const back = await said(r);
        if (r.ok && (was || DRAFT.test(back.id || ''))) {
          note('made', was?.draft || back.id);
          q.used.run(now(), e, link.id);
          if (was) changed++;
          else made++;
          continue;
        }
        if (was && r.status === 404) {
          q.note.run(e, card, m.key, account, was.draft, was.sign, 'gone', was.at);
          continue;
        }
        if (!was && !r.ok && r.status < 500) {
          if (old) q.note.run(e, card, m.key, old.account, old.draft, old.sign, old.state, old.at);
          else q.none.run(e, card, m.key);
        }
        if (r.status === 401) passes.delete(e);
        const off =
          JSON.stringify(back).includes('SERVICE_DISABLED') || JSON.stringify(back).includes('accessNotConfigured');
        throw new Trouble(
          off
            ? 'The Gmail API isn’t switched on in the Google project made for this.'
            : r.status === 429 || r.status === 403
              ? 'Gmail turned it down for now. Try again in a while.'
              : r.status === 400
                ? `Gmail didn’t take the email to ${m.to}.`
                : 'Gmail had a problem. Try again in a moment.',
        );
      }
      ended = 'done';
    } catch (x) {
      if (!(x instanceof Trouble)) throw x;
      error = x.message;
    } finally {
      busy.delete(e);
      if (id) trail.tell({ id, do: 'drafts-made', phase: 'end', ended, drafts: made, changed });
    }
    return { ...state(e, card), made, changed, ...(error ? { trouble: error } : {}) };
  }
  return { begin, began, finish, disconnect, forget, state, save, make, ready, tidy };
}
