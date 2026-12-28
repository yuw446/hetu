// Email from Hetu, sent through SMTP2GO: invites, notices from Fran, and telling Fran about automatic cut-offs.
// Off without SMTP2GO_API_KEY; then an invitation works as before and nobody is emailed. people/README.md, "Email".
//
// Every email is a row here before it's sent, and is sent at most once: the row says "sending" before the call goes out,
// and a row still saying so after a restart is given up, not sent again. Just before sending, Hetu looks again at whether
// the person still has the app, isn't cut off, and hasn't asked for no more email.
import { makeFriendMail } from './friend-mail.js';
import { makeLetterMail } from './letter-mail.js';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { EMAIL } from './sharing.js';

const URL_SEND = 'https://api.smtp2go.com/v3/email/send';
const FROM = 'Hetu <hetu@home.test>',
  REPLY_TO = 'hello@home.test';
const MINUTE = 60_000,
  DAY = 24 * 60 * MINUTE;
const WAIT = 2 * MINUTE; // how long an invite from the site waits, in case of a mistake
const PER_DAY = 50,
  PER_MONTH = 500,
  INVITES_PER_DAY = 40; // for all of Hetu, alerts aside
const ALERTS_PER_DAY = 20,
  TESTS_PER_DAY = 5;
const AGAIN = 7 * DAY; // one invite per person and app in this time
const STALE = 3 * DAY; // queued this long, it's too late to be of use
const KEEP = 30 * DAY; // how long a row holds its address and text
const PREVIEW = 10 * MINUTE;
const TRIES = 5;
const MAX_SUBJECT = 120,
  MAX_TEXT = 4000;

/** One plain address: no line breaks, no second address, nothing a mail header would read as more. */
export const oneAddress = (s) =>
  typeof s === 'string' && s.length <= 254 && /^[\x21-\x7e]+$/.test(s) && !/[()[\]\\:]/.test(s) && EMAIL.test(s);

/** The secret behind opt-outs and previews, used for nothing else. Made on first start. */
export function mailSecret(dataDir) {
  const file = path.join(dataDir, 'mail-secret');
  if (!fs.existsSync(file)) fs.writeFileSync(file, crypto.randomBytes(32).toString('hex'), { mode: 0o600, flag: 'wx' });
  const secret = fs.readFileSync(file, 'utf8').trim();
  if (secret.length !== 64) throw new Error(`${file} should be 64 characters`);
  return secret;
}

/** What email needs from the settings, or null when it's off. Anything wrong with them turns only email off, never sign-in. */
export function mailFrom(cfg, base, owned, dataDir) {
  const key = String(cfg.SMTP2GO_API_KEY || '').trim();
  if (!key) return null;
  try {
    if (!/^[\x21-\x7e]{16,200}$/.test(key)) throw new Error('SMTP2GO_API_KEY doesn’t look like a key');
    if ((cfg.NODE_ENV === 'production' && !base.startsWith('https://')) || !owned)
      throw new Error('it needs BASE_URL (https) and OWNER_EMAILS');
    return { key, secret: mailSecret(dataDir) };
  } catch (e) {
    console.error('Email is off:', String(e.message || e));
    return null;
  }
}

// The connection was never made, so nothing can have been sent.
const NEVER_LEFT = new Set([
  'ECONNREFUSED',
  'ENOTFOUND',
  'EAI_AGAIN',
  'ENETUNREACH',
  'EHOSTUNREACH',
  'UND_ERR_CONNECT_TIMEOUT',
]);

/** Hand one email to SMTP2GO: { state: 'sent' | 'again' | 'refused' | 'unsure', why }. why never holds the key or their whole answer. */
export async function sendWith(key, { to, subject, text, stop }, fetchImpl = fetch) {
  let r;
  try {
    r = await fetchImpl(URL_SEND, {
      method: 'POST',
      redirect: 'error',
      signal: AbortSignal.timeout(20_000),
      headers: { 'content-type': 'application/json', accept: 'application/json', 'x-smtp2go-api-key': key },
      body: JSON.stringify({
        sender: FROM,
        to: [to],
        subject,
        text_body: text,
        custom_headers: [
          { header: 'Reply-To', value: REPLY_TO },
          ...(stop
            ? [
                { header: 'List-Unsubscribe', value: `<${stop}>` },
                { header: 'List-Unsubscribe-Post', value: 'List-Unsubscribe=One-Click' },
              ]
            : []),
        ],
      }),
    });
  } catch (e) {
    const code = String(e?.cause?.code || '');
    return NEVER_LEFT.has(code)
      ? { state: 'again', why: `SMTP2GO can’t be reached (${code})` }
      : { state: 'unsure', why: 'SMTP2GO didn’t answer' };
  }
  const data = (await r.json().catch(() => null))?.data;
  const code = /^[\w.-]{1,80}$/.test(String(data?.error_code || '')) ? `, ${data.error_code}` : '';
  if (r.status === 429) return { state: 'again', why: 'SMTP2GO asked to slow down' };
  if (r.status >= 400 && r.status < 500) return { state: 'refused', why: `SMTP2GO refused it (${r.status}${code})` };
  if (r.ok && data?.succeeded === 1) return { state: 'sent', why: '' };
  if (r.ok && data?.succeeded === 0 && data.failed >= 1)
    return { state: 'refused', why: 'SMTP2GO refused the address' };
  return { state: 'unsure', why: `SMTP2GO’s answer wasn’t clear (${r.status})` };
}

/**
 * key: SMTP2GO's. secret: mailSecret's. base: Hetu's own address. owner: Fran's.
 * apps(): [{ name, label, url, listed: [email] }]. has(email, app): whether they may use it now. blocked(email).
 * people(): live invitations, as sharing.tree() gives them.
 */
export function makeMail({
  db,
  key,
  secret,
  base,
  owner,
  apps,
  has,
  blocked,
  people,
  now = Date.now,
  fetchImpl = fetch,
}) {
  db.exec(`CREATE TABLE IF NOT EXISTS mail (
      id INTEGER PRIMARY KEY, code TEXT NOT NULL UNIQUE, kind TEXT NOT NULL, app TEXT NOT NULL DEFAULT '', email TEXT NOT NULL, who TEXT NOT NULL,
      by_email TEXT NOT NULL DEFAULT '', state TEXT NOT NULL, subject TEXT NOT NULL DEFAULT '', body TEXT NOT NULL DEFAULT '', notice TEXT,
      at INTEGER NOT NULL, due INTEGER NOT NULL, sent_at INTEGER, tries INTEGER NOT NULL DEFAULT 0, refused INTEGER NOT NULL DEFAULT 0, why TEXT NOT NULL DEFAULT '');
    CREATE UNIQUE INDEX IF NOT EXISTS mail_notice ON mail(notice, who) WHERE notice IS NOT NULL;
    CREATE INDEX IF NOT EXISTS mail_state ON mail(state, due);
    CREATE INDEX IF NOT EXISTS mail_sent ON mail(sent_at);
    CREATE TABLE IF NOT EXISTS mail_stopped (who TEXT PRIMARY KEY, at INTEGER NOT NULL);`);
  const q = {
    add: db.prepare(
      'INSERT INTO mail (code, kind, app, email, who, by_email, state, subject, body, notice, at, due) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    ),
    get: db.prepare('SELECT * FROM mail WHERE id = ?'),
    byCode: db.prepare('SELECT who FROM mail WHERE code = ?'),
    next: db.prepare(
      "SELECT * FROM mail WHERE state = 'queued' AND due <= ? ORDER BY kind = 'alert' DESC, due, id LIMIT 100",
    ),
    claim: db.prepare(
      "UPDATE mail SET state = 'sending', sent_at = ?, tries = tries + 1, why = '' WHERE id = ? AND state = 'queued'",
    ),
    done: db.prepare('UPDATE mail SET state = ?, refused = ?, why = ? WHERE id = ?'),
    later: db.prepare("UPDATE mail SET state = 'queued', due = ?, sent_at = NULL, why = ? WHERE id = ?"),
    release: db.prepare("UPDATE mail SET state = 'queued', due = ? WHERE id = ? AND state = 'held'"),
    cancel: db.prepare("UPDATE mail SET state = 'cancelled', why = ? WHERE id = ? AND state IN ('held', 'queued')"),
    cancelAll: db.prepare(
      "UPDATE mail SET state = 'cancelled', why = 'cut off' WHERE state IN ('held', 'queued') AND kind <> 'alert' AND (email = ? OR by_email = ?)",
    ),
    cancelApp: db.prepare(
      "UPDATE mail SET state = 'cancelled', why = 'cut off' WHERE state IN ('held', 'queued') AND kind <> 'alert' AND app = ? AND (email = ? OR by_email = ?)",
    ),
    stuck: db.prepare(
      "UPDATE mail SET state = 'failed', why = 'Hetu stopped while sending it, so it may have arrived' WHERE state = 'sending'",
    ),
    stale: db.prepare("UPDATE mail SET state = 'cancelled', why = 'waited too long' WHERE state = 'queued' AND at < ?"),
    // Counted while the address is kept: 7 days is well inside it.
    recent: db.prepare(
      "SELECT 1 FROM mail WHERE kind = 'invite' AND app = ? AND who = ? AND at > ? AND state <> 'cancelled' AND refused = 0 LIMIT 1",
    ),
    sent: db.prepare("SELECT COUNT(*) AS n FROM mail WHERE sent_at > ? AND kind NOT IN ('alert', 'friend')"),
    sentKind: db.prepare('SELECT COUNT(*) AS n FROM mail WHERE sent_at > ? AND kind = ?'),
    queued: db.prepare("SELECT COUNT(*) AS n FROM mail WHERE state = 'queued' AND kind <> 'alert'"),
    madeKind: db.prepare('SELECT COUNT(*) AS n FROM mail WHERE at > ? AND kind = ?'),
    usedNotice: db.prepare('SELECT 1 FROM mail WHERE notice = ? LIMIT 1'),
    forget: db.prepare(
      "UPDATE mail SET email = '', by_email = '', subject = '', body = '', state = CASE WHEN state IN ('held', 'queued') THEN 'cancelled' ELSE state END WHERE at < ? AND email <> ''",
    ),
    waiting: db.prepare(
      "SELECT * FROM mail WHERE kind = 'invite' AND state IN ('held', 'queued') ORDER BY at DESC LIMIT 50",
    ),
    latest: db.prepare(
      "SELECT * FROM mail WHERE email <> '' AND NOT (kind = 'invite' AND state IN ('held', 'queued')) ORDER BY id DESC LIMIT 15",
    ),
    stop: db.prepare('INSERT OR IGNORE INTO mail_stopped (who, at) VALUES (?, ?)'),
    start: db.prepare('DELETE FROM mail_stopped WHERE who = ?'),
    stopped: db.prepare('SELECT 1 FROM mail_stopped WHERE who = ?'),
  };
  q.stuck.run();

  const lower = (s) =>
    String(s || '')
      .trim()
      .toLowerCase();
  const mac = (what) => crypto.createHmac('sha256', secret).update(what).digest('base64url');
  const whoOf = (email) => mac(`who:${lower(email)}`); // stands for an address without holding it
  const stopped = (who) => !!q.stopped.get(who);
  const stopUrl = (code) => `${base}/mail/stop/${code}`;
  const appOf = (name) => apps().find((a) => a.name === name) || null;
  const put = (
    kind,
    { app = '', email, by = '', state = 'queued', subject = '', body = '', notice = null, wait = 0 },
  ) =>
    q.add.run(
      crypto.randomBytes(18).toString('base64url'),
      kind,
      app,
      email,
      whoOf(email),
      by,
      state,
      subject,
      body,
      notice,
      now(),
      now() + wait,
    );

  // ---------- the words ----------
  const foot = (stop) => `\n\n--\nTo get no more emails from Hetu: ${stop}\n`;
  function wordsOf(row) {
    const stop = stopUrl(row.code);
    if (row.kind === 'alert' || row.kind === 'letter') return { subject: row.subject, text: row.body };
    if (row.kind === 'notice') return { subject: row.subject, text: row.body + foot(stop), stop };
    if (row.kind === 'test')
      return {
        subject: 'A test from Hetu',
        text: `Hello,\n\nThis is the test you asked for, so email from Hetu works.${foot(stop)}`,
        stop,
      };
    const app = appOf(row.app);
    if (!app) return null;
    return {
      stop,
      subject: `You’re invited to ${app.label} on home.test`,
      text: `Hello,

${row.by_email} has invited you to ${app.label}, one of Fran’s apps.

To open it, go to ${app.url} and sign in with the Google account for this address, ${row.email}.

If you didn’t expect this, you can leave it. Nothing happens unless you sign in.${foot(stop)}`,
    };
  }

  // ---------- sending ----------
  const roomFor = (kind) =>
    q.sent.get(now() - DAY).n < PER_DAY &&
    q.sent.get(now() - 30 * DAY).n < PER_MONTH &&
    (kind !== 'invite' || q.sentKind.get(now() - DAY, 'invite').n < INVITES_PER_DAY);
  /** Why this one mustn't go any more, or ''. */
  function notNow(row) {
    if (!oneAddress(row.email)) return 'not one plain address';
    if (['alert', 'test', 'letter'].includes(row.kind)) return row.email === owner ? '' : 'only for Fran';
    if (blocked(row.email)) return 'cut off';
    if (!has(row.email, row.app)) return 'no longer has the app';
    if (stopped(row.who)) return 'asked for no more email';
    return '';
  }
  let busy = null;
  /** Send what's due, one at a time. */
  function tick() {
    return (busy ||= send().finally(() => {
      busy = null;
    }));
  }
  async function send() {
    q.forget.run(now() - KEEP);
    q.stale.run(now() - STALE);
    for (const { id, kind } of q.next.all(now())) {
      if (kind !== 'alert' && !roomFor(kind)) continue; // it waits for tomorrow
      const row = q.get.get(id); // as it is now: a cut-off may have come while the last one went out
      if (row.state !== 'queued') continue;
      const words = wordsOf(row),
        no = notNow(row) || (words ? '' : 'the app is gone');
      if (no) {
        q.cancel.run(no, id);
        continue;
      }
      if (!q.claim.run(now(), id).changes) continue;
      const out = await sendWith(key, { to: row.email, ...words }, fetchImpl);
      if (out.state === 'again' && row.tries + 1 < TRIES) {
        q.later.run(now() + 5 * MINUTE * 2 ** row.tries, out.why, id);
        break;
      }
      if (out.state === 'sent') q.done.run('sent', 0, '', id);
      else {
        q.done.run('failed', out.state === 'unsure' ? 0 : 1, out.why, id);
        console.error(`email ${id} (${kind}) wasn’t sent: ${out.why}`);
      }
    }
  }

  // ---------- invites ----------
  /** After an invitation. Returns what to tell the inviter. ('held' is from when an agent's invitation went through and only its email waited: some may be left.) */
  function invite({ by, app, email }) {
    const who = lower(email);
    if (!oneAddress(who) || stopped(whoOf(who)) || q.recent.get(app, whoOf(who), now() - AGAIN))
      return 'Hetu won’t email them this time, so let them know yourself.';
    put('invite', { app, email: who, by, state: 'queued', wait: WAIT });
    return 'Hetu emails them in 2 minutes.';
  }
  /** Fran's Send or Don't send on an invite that waits. */
  function settle(id, send) {
    const row = q.get.get(Number(id) || 0);
    if (!row || row.kind !== 'invite' || !['held', 'queued'].includes(row.state))
      return { status: 404, message: 'That email isn’t waiting any more.' };
    if (!send) {
      q.cancel.run('not sent, as Fran chose', row.id);
      return { status: 200, message: `${row.email} won’t get an email. They can still sign in.` };
    }
    q.release.run(now(), row.id);
    return { status: 200, message: `The email to ${row.email} is on its way.` };
  }
  /** Someone was cut off: nothing more goes out to them or because of them. apps: null for all, or the ones they lost. */
  function cancelFor(email, lost = null) {
    if (!lost) q.cancelAll.run(email, email);
    else for (const a of lost) q.cancelApp.run(a, email, email);
  }

  // ---------- telling Fran ----------
  function alert({ email, app, reason, people: lost = [], kind, used, all, page }) {
    if (!owner) return;
    // It's said once, until there's room again (performance.js).
    if (kind === 'disk')
      return void put('alert', {
        email: owner,
        subject: 'Hetu: the server’s disk is nearly full',
        body: `The server’s disk is ${Math.round((100 * used) / all)}% full: ${Math.round(used / 1e9)} of ${Math.round(all / 1e9)} GB. When it’s full, nothing on the server can be saved.\n\nWhat takes room in Hetu is in Settings on the desk, under Performance: ${base}\n`,
      });
    // Always sent, however many warnings there were: each of these took a check.
    if (kind === 'app-added')
      return void put('alert', {
        email: owner,
        subject: 'Hetu: an app can open your desk',
        body: `On ${email}, ${reason}. It can see and change your boards for 30 days at most.\n\nIf that wasn’t you, remove it in Settings on the desk, under Computers, or sign out everywhere: ${base}/account\n`,
      });
    if (/^passkey-/.test(kind))
      return void put('alert', {
        email: owner,
        subject: `Hetu: ${kind === 'passkey-cleared' ? 'your passkeys were removed' : `a passkey was ${kind.slice(8)}`}`,
        body: `On ${email}, ${reason}. Passkeys show Hetu that it’s you before a risky step.\n\nIf that wasn’t you, sign out everywhere at ${base}/account, and look at Passkeys in Settings on the desk.\n`,
      });
    const n = q.madeKind.get(now() - DAY, 'alert').n;
    if (n > ALERTS_PER_DAY) return;
    if (n === ALERTS_PER_DAY)
      return void put('alert', {
        email: owner,
        subject: 'Hetu: more warnings were left out',
        body: `There were more than ${ALERTS_PER_DAY} warnings in a day, so Hetu stops emailing them until tomorrow. All of them are under Recent: ${base}/account\n`,
      });
    if (kind === 'code-waits' || kind === 'code-used')
      return void put('alert', {
        email: owner,
        subject: kind === 'code-waits' ? 'Hetu: someone waits for your yes' : 'Hetu: someone used your invite code',
        body: `${email} ${kind === 'code-waits' ? 'came with your invite code and waits for you to let them in' : 'used your invite code and is in'}. If you don’t know them, ${kind === 'code-waits' ? 'say no' : 'cut them off'} there: ${page}\n`,
      });
    const from = app ? ` from ${appOf(app)?.label || app}` : '';
    put('alert', {
      email: owner,
      subject: kind === 'auto-cutoff' ? 'Hetu cut someone off' : 'Hetu: something to look at on your account',
      body:
        kind === 'auto-cutoff'
          ? `Hetu cut off ${email}${from} by itself: ${reason}.\n\n${lost.length === 1 ? '1 person' : `${lost.length} people`} lost access. To see who, or to let someone back in: ${base}/account\n`
          : `Hetu noticed this on ${email}${app ? ` (${appOf(app)?.label || app})` : ''}: ${reason}.\n\nIf that wasn’t you, sign out everywhere at ${base}/account\n`,
    });
  }
  function test() {
    if (q.madeKind.get(now() - DAY, 'test').n >= TESTS_PER_DAY)
      return { status: 429, message: `That’s ${TESTS_PER_DAY} tests today, the most a day.` };
    put('test', { email: owner, by: owner });
    return { status: 200, message: `A test is on its way to ${owner}. What came of it shows on your account page.` };
  }

  // ---------- notices ----------
  /** Who a notice to an app reaches: everyone invited to it or listed for it, but Fran, the cut off and those who asked for no email. */
  function reach(name) {
    const app = appOf(name);
    if (!app) return [];
    const all = new Set(
      [
        ...people()
          .filter((m) => m.app === name)
          .map((m) => m.email),
        ...app.listed,
      ].map(lower),
    );
    return [...all]
      .filter((e) => e !== owner && oneAddress(e) && !blocked(e) && has(e, name) && !stopped(whoOf(e)))
      .sort();
  }
  const noticeKey = (t, n, to) => `${t}.${mac(`notice:${t}:${JSON.stringify([n.app, n.subject, n.text, to])}`)}`;
  const clean = (f) => ({
    app: lower(f.app),
    subject: String(f.subject || '').trim(),
    text: String(f.text || '')
      .replace(/\r\n?/g, '\n')
      .trim(),
  });
  /** Check a notice, and give what Fran sees before sending: { status, message } or { status: 200, notice, to, text, ok }. */
  function preview(f) {
    const n = clean(f),
      to = reach(n.app);
    const no = (message) => ({ status: 400, message, notice: n });
    if (!appOf(n.app)) return no('Choose an app.');
    if (!n.subject || !n.text) return no('A notice needs a subject and a text.');
    if (/[\x00-\x1f\x7f\u2028\u2029]/.test(n.subject) || n.subject.length > MAX_SUBJECT)
      return no(`The subject is one line of up to ${MAX_SUBJECT} characters.`);
    if (n.text.length > MAX_TEXT) return no(`The text can be up to ${MAX_TEXT} characters.`);
    if (!to.length) return no('Nobody would get it.');
    const room =
      Math.min(PER_DAY - q.sent.get(now() - DAY).n, PER_MONTH - q.sent.get(now() - 30 * DAY).n) - q.queued.get().n; // what waits goes first
    if (to.length > room)
      return no(`That’s ${to.length} people, and Hetu can send ${Math.max(0, room)} more emails now.`);
    return {
      status: 200,
      notice: n,
      to,
      text: n.text + foot(`${base}/mail/stop/… (each person’s own link)`),
      ok: noticeKey(now(), n, to),
    };
  }
  /** Send exactly what was previewed, once. */
  function notify(f) {
    const p = preview(f),
      [t] = String(f.ok || '').split('.');
    const good = (k) => {
      const a = Buffer.from(k),
        b = Buffer.from(String(f.ok));
      return a.length === b.length && crypto.timingSafeEqual(a, b);
    };
    // First, since sending uses up the day's room and would change the answer.
    if (f.ok && q.usedNotice.get(String(f.ok))) return { status: 409, message: 'That notice has already been sent.' };
    if (p.status !== 200) return p;
    if (!(Number(t) > now() - PREVIEW) || !good(noticeKey(t, p.notice, p.to)))
      return {
        ...p,
        status: 409,
        message: 'The text or the people changed, or it’s been a while. Look at it again before sending.',
      };
    db.exec('BEGIN');
    try {
      for (const email of p.to)
        put('notice', {
          app: p.notice.app,
          email,
          by: owner,
          subject: p.notice.subject,
          body: p.notice.text,
          notice: String(f.ok),
        });
      db.exec('COMMIT');
    } catch (e) {
      db.exec('ROLLBACK');
      throw e;
    }
    return {
      status: 200,
      sent: true,
      message: `On its way to ${p.to.length === 1 ? '1 person' : `${p.to.length} people`}.`,
    };
  }

  // ---------- asking for no more ----------
  /** The person behind a link in an email: whether they've stopped email. null for a link that isn't ours. */
  const person = (code) => {
    const row = q.byCode.get(String(code));
    return row ? { stopped: stopped(row.who) } : null;
  };
  /** Stop email for them, or start it again. Saying it twice changes nothing. */
  function choose(code, again) {
    const row = q.byCode.get(String(code));
    if (!row) return null;
    if (again) q.start.run(row.who);
    else q.stop.run(row.who, now());
    return { stopped: !again };
  }

  return {
    tick,
    invite,
    settle,
    cancelFor,
    alert,
    friend: makeFriendMail({
      ...{ q, now, put, stopUrl, foot },
      may: (to) => oneAddress(to) && !stopped(whoOf(to)),
      hand: (email) => sendWith(key, email, fetchImpl),
    }),
    ...makeLetterMail({ owner, base, put }),
    test,
    preview,
    notify,
    person,
    choose,
    waiting: () => q.waiting.all(),
    latest: () => q.latest.all(),
    apps: () =>
      apps()
        .filter((a) => reach(a.name).length)
        .map((a) => ({ name: a.name, label: a.label, people: reach(a.name).length })),
  };
}
