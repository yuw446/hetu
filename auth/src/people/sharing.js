// Sharing an app by invitation, as a tree, and cutting off a branch of it.
//
// Fran (OWNER_EMAILS) is the root. For an app whose APP_<NAME>_SHARE is on, they can invite people by their Google
// address; with "tree" sharing, someone they let invite can invite others in turn, down to APP_<NAME>_SHARE_DEPTH
// levels. Every invitation records who invited whom. Cutting someone off ends their access and that of everyone they
// brought in, in that app (or every app), with their sessions and Claude connections. It happens when Fran (or the
// inviter above them) presses Cut off, or by itself when something looks wrong:
//   - invites in a burst: more than INVITE_BURST from one person in 10 minutes
//   - sign-ins from many places: new sessions for one person from more than NEW_PLACES_PER_HOUR addresses in an hour
//   - a reused refresh token: one replaced more than a minute ago, which means a copy of it is in someone else's hands
// Fran themselves is never cut off by these: they are told, and the connection involved is dropped.
// Hetu is never shareable: it acts as Fran in Invento and the garden.

import { EMAIL } from './email-shape.js';
import { makeVouches } from './vouches.js';

export { EMAIL };

const BURST_WINDOW = 10 * 60 * 1000;
const PLACES_WINDOW = 60 * 60 * 1000;
const DAY = 24 * 60 * 60 * 1000;

export function makeSharing({ db, policy, now = Date.now, alert = () => {} }) {
  const owners = policy.owners;
  const isOwner = (email) => owners.has(String(email).toLowerCase());
  const limits = policy.limits;
  const vouches = makeVouches({ db, isOwner, now });

  db.exec(`CREATE TABLE IF NOT EXISTS members (
      id INTEGER PRIMARY KEY, email TEXT NOT NULL, app TEXT NOT NULL, invited_by TEXT NOT NULL, depth INTEGER NOT NULL,
      can_invite INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL, revoked_at INTEGER, revoked_reason TEXT);
    CREATE UNIQUE INDEX IF NOT EXISTS members_live ON members(email, app) WHERE revoked_at IS NULL;
    CREATE INDEX IF NOT EXISTS members_inviter ON members(invited_by, app);
    CREATE TABLE IF NOT EXISTS events (id INTEGER PRIMARY KEY, at INTEGER NOT NULL, kind TEXT NOT NULL, email TEXT, app TEXT, detail TEXT);
    CREATE TABLE IF NOT EXISTS blocked (email TEXT PRIMARY KEY, at INTEGER NOT NULL, reason TEXT);
    CREATE TABLE IF NOT EXISTS session_log (email TEXT NOT NULL, ip TEXT NOT NULL, at INTEGER NOT NULL);
    CREATE INDEX IF NOT EXISTS session_log_email ON session_log(email, at);`);
  const q = {
    live: db.prepare('SELECT * FROM members WHERE email = ? AND app = ? AND revoked_at IS NULL'),
    liveAny: db.prepare('SELECT 1 FROM members WHERE email = ? AND revoked_at IS NULL LIMIT 1'),
    add: db.prepare(
      'INSERT INTO members (email, app, invited_by, depth, can_invite, created_at) VALUES (?, ?, ?, ?, ?, ?)',
    ),
    children: db.prepare('SELECT * FROM members WHERE invited_by = ? AND app = ? AND revoked_at IS NULL'),
    revoke: db.prepare('UPDATE members SET revoked_at = ?, revoked_reason = ? WHERE id = ?'),
    invitedSince: db.prepare('SELECT COUNT(*) AS n FROM members WHERE invited_by = ? AND created_at > ?'),
    appsOf: db.prepare('SELECT DISTINCT app FROM members WHERE email = ? AND revoked_at IS NULL'),
    all: db.prepare('SELECT * FROM members WHERE revoked_at IS NULL ORDER BY app, depth, created_at'),
    event: db.prepare('INSERT INTO events (at, kind, email, app, detail) VALUES (?, ?, ?, ?, ?)'),
    recent: db.prepare('SELECT * FROM events ORDER BY at DESC, id DESC LIMIT ?'),
    logSession: db.prepare('INSERT INTO session_log (email, ip, at) VALUES (?, ?, ?)'),
    places: db.prepare('SELECT COUNT(DISTINCT ip) AS n FROM session_log WHERE email = ? AND at > ?'),
    cleanLog: db.prepare('DELETE FROM session_log WHERE at < ?'),
    block: db.prepare('INSERT OR REPLACE INTO blocked (email, at, reason) VALUES (?, ?, ?)'),
    isBlocked: db.prepare('SELECT 1 FROM blocked WHERE email = ?'),
    unblock: db.prepare('DELETE FROM blocked WHERE email = ?'),
    blockedAll: db.prepare('SELECT * FROM blocked ORDER BY at DESC'),
  };

  const shareOf = (app) => (app && app.name !== 'hetu' ? app.share : 'off');
  const log = (kind, email, app, detail) => q.event.run(now(), kind, email || null, app || null, detail || null);

  /** Whether email is a live member of app by invitation (sharing on). */
  const member = (email, app) => {
    if (shareOf(app) === 'off') return null;
    return q.live.get(String(email).toLowerCase(), app.name) || null;
  };
  /** Whether email holds any live invitation (so may sign in even when SIGNIN_EMAILS doesn't list them). */
  const invitedAnywhere = (email) => !!q.liveAny.get(String(email).toLowerCase());

  /** Can inviter invite into app, and at what depth would the new person sit? */
  function inviteRight(inviter, app, hasConfigAccess) {
    const share = shareOf(app);
    if (share === 'off') return { ok: false, why: `${app.name} isn’t shared by invitation` };
    if (isOwner(inviter))
      return hasConfigAccess ? { ok: true, depth: 1 } : { ok: false, why: `you aren’t listed for ${app.name}` };
    if (share !== 'tree') return { ok: false, why: `only Fran invites people to ${app.name}` };
    const m = member(inviter, app);
    if (!m || !m.can_invite) return { ok: false, why: `you can’t invite people to ${app.name}` };
    if (m.depth >= app.shareDepth)
      return {
        ok: false,
        why: `invitations to ${app.name} go only ${app.shareDepth} level${app.shareDepth === 1 ? '' : 's'} deep`,
      };
    return { ok: true, depth: m.depth + 1 };
  }

  /** Whether inviter could invite email into app now: { ok, who, depth } or { ok: false, why }. */
  function couldInvite(inviter, app, email, hasConfigAccess) {
    const who = String(email || '')
      .trim()
      .toLowerCase();
    if (!EMAIL.test(who)) return { ok: false, why: 'That doesn’t look like an email address' };
    const right = inviteRight(inviter, app, hasConfigAccess);
    if (!right.ok) return right;
    if (who === inviter) return { ok: false, why: 'You already have access' };
    if (q.live.get(who, app.name)) return { ok: false, why: `${who} already has access to ${app.name}` };
    if (!isOwner(inviter) && q.invitedSince.get(inviter, now() - DAY).n >= limits.invitesPerDay)
      return { ok: false, why: `You’ve sent ${limits.invitesPerDay} invitations today, the most a day` };
    return { ok: true, who, depth: right.depth };
  }
  /** Invite email into app. Returns { ok, why?, cutOff? }. */
  function invite(inviter, app, email, canInvite, hasConfigAccess) {
    const right = couldInvite(inviter, app, email, hasConfigAccess),
      { who } = right;
    if (!right.ok) return right;
    q.add.run(
      who,
      app.name,
      inviter,
      right.depth,
      canInvite && app.share === 'tree' && right.depth < app.shareDepth ? 1 : 0,
      now(),
    );
    log('invite', who, app.name, `by ${inviter}${canInvite ? ', may invite' : ''}`);
    if (!isOwner(inviter) && q.invitedSince.get(inviter, now() - BURST_WINDOW).n > limits.inviteBurst) {
      return {
        ok: true,
        cutOff: cutOff(inviter, app.name, `more than ${limits.inviteBurst} invitations in 10 minutes`, 'automatic'),
      };
    }
    return { ok: true };
  }

  /** Let email in for the owner by a code (codes.js): to Hetu itself, kept under the name own, and to these apps. They may invite nobody. */
  function admit(by, email, own, names) {
    for (const name of [own, ...names]) {
      if (q.live.get(email, name)) continue;
      q.add.run(email, name, by, 1, 0, now());
      log('invite', email, name, `by ${by}`);
    }
  }

  /**
   * Bring an app's existing people over as invitations (Invento's hosts and friends, Dec 21). hosts are invited by
   * Fran and may invite others; each of people is invited by its invited_by, who must be Fran, a host or someone
   * imported before them. Nobody is cut off or emailed. Returns what was added and what was skipped, with why.
   */
  function importMembers(app, { hosts = [], people = [] } = {}) {
    const owner = [...owners][0];
    const added = [],
      skipped = [];
    if (shareOf(app) === 'off')
      return { added, skipped: [{ email: '*', why: `${app.name} isn’t shared by invitation` }] };
    const add = (email, inviter, mayInvite) => {
      const who = String(email || '')
        .trim()
        .toLowerCase();
      const by = String(inviter || '')
        .trim()
        .toLowerCase();
      if (!EMAIL.test(who)) return (skipped.push({ email: who, why: 'not an email address' }), true);
      if (isOwner(who) || q.live.get(who, app.name))
        return (skipped.push({ email: who, why: 'already has access' }), true);
      let depth;
      if (isOwner(by)) depth = 1;
      else {
        const m = q.live.get(by, app.name);
        if (!m) return false;
        depth = m.depth + 1;
      }
      if (depth > app.shareDepth)
        return (skipped.push({ email: who, why: `would sit ${depth} levels deep, past ${app.shareDepth}` }), true);
      q.add.run(who, app.name, by, depth, mayInvite && app.share === 'tree' && depth < app.shareDepth ? 1 : 0, now());
      added.push({ email: who, invited_by: by, depth });
      return true;
    };
    for (const h of hosts) add(h, owner, true);
    let left = people.slice();
    for (let pass = 0; left.length && pass < 10; pass++)
      left = left.filter((p) => !add(p.email, p.invited_by || owner, !!p.may_invite));
    for (const p of left)
      skipped.push({
        email: String(p.email).toLowerCase(),
        why: `invited by ${p.invited_by}, who isn’t in ${app.name}`,
      });
    if (added.length)
      log('import', null, app.name, `${added.length} brought over: ${added.map((a) => a.email).join(', ')}`);
    return { added, skipped };
  }

  /** Everyone under (and including) email in app, as member rows. */
  function branch(email, appName) {
    const start = q.live.get(email, appName);
    const out = start ? [start] : [];
    const queue = [email];
    const seen = new Set([email]);
    while (queue.length) {
      for (const c of q.children.all(queue.shift(), appName))
        if (!seen.has(c.email)) {
          seen.add(c.email);
          out.push(c);
          queue.push(c.email);
        }
    }
    return out;
  }

  /**
   * Cut off email and everyone they brought in, in one app (appName) or all of them (null), and block email from signing in. Fran can't be cut off:
   * for them only the event is logged and the caller drops the connection involved. Returns the emails cut off, with
   * the apps each lost, so the caller can end their sessions and Claude connections.
   */
  function cutOff(email, appName, reason, by, { block = true } = {}) {
    const who = String(email).toLowerCase();
    if (isOwner(who)) {
      log('alert', who, appName, reason);
      alert({ kind: 'alert', email: who, app: appName, reason, people: [] });
      return [];
    }
    const apps = appName ? [appName] : q.appsOf.all(who).map((r) => r.app);
    const lost = new Map([[who, new Set(apps)]]);
    // The person themselves is blocked from signing in until Fran lets them back; the people they brought in only
    // lose what they were invited to, since they may have done nothing wrong.
    if (block) {
      q.block.run(who, now(), `${reason} (${by})`);
      vouches.forget(who);
    }
    for (const a of apps)
      for (const m of branch(who, a)) {
        q.revoke.run(now(), `${reason} (${by})`, m.id);
        if (!lost.has(m.email)) lost.set(m.email, new Set());
        lost.get(m.email).add(a);
      }
    const people = [...lost].map(([e, s]) => ({ email: e, apps: [...s] }));
    log(
      by === 'automatic' ? 'auto-cutoff' : 'cutoff',
      who,
      appName,
      `${reason}; ${people.length} cut off: ${people.map((p) => p.email).join(', ')}`,
    );
    if (by === 'automatic') alert({ kind: 'auto-cutoff', email: who, app: appName, reason, people });
    return people;
  }

  /** May actor cut off email in app? Fran may cut off anyone; others only people below them. */
  function mayCutOff(actor, email, appName) {
    if (isOwner(actor)) return !isOwner(email);
    const mine = branch(actor, appName);
    return mine.some((m) => m.email === email && m.email !== actor);
  }

  /** A new session from ip: logged, and cut off if one person signs in from too many places in an hour. */
  function sessionStarted(email, ip) {
    q.cleanLog.run(now() - DAY);
    q.logSession.run(email, String(ip || '?'), now());
    const n = q.places.get(email, now() - PLACES_WINDOW).n;
    if (n > limits.newPlacesPerHour)
      return cutOff(email, null, `signed in from ${n} places within an hour`, 'automatic');
    return [];
  }

  /** Whom an owner let in themselves, by an invitation or by name in SIGNIN_EMAILS: { address: since when }. Not whom those invited, and nobody who's cut off. */
  function letIn() {
    const out = new Map(policy.signin instanceof Set ? [...policy.signin].map((e) => [e, 0]) : []);
    for (const m of q.all.all())
      if (isOwner(m.invited_by)) out.set(m.email, Math.min(m.created_at, out.get(m.email) ?? Infinity));
    for (const e of out.keys()) if (isOwner(e) || blocked(e)) out.delete(e);
    return out;
  }
  const blocked = (email) => !!q.isBlocked.get(String(email).toLowerCase());
  function unblock(email) {
    q.unblock.run(String(email).toLowerCase());
    log('unblock', email, null, null);
  }

  return {
    blocked,
    unblock,
    blockedList: () => q.blockedAll.all(),
    importMembers,
    isOwner,
    member,
    invitedAnywhere,
    letIn,
    invite,
    couldInvite,
    admit,
    inviteRight,
    cutOff,
    mayCutOff,
    sessionStarted,
    branch,
    shareOf,
    tree: () => q.all.all(),
    /** Everyone else who's named as someone who may sign in, or was invited to an app. */
    guests: () =>
      [...new Set([...(policy.signin === '*' ? [] : policy.signin), ...q.all.all().map((m) => m.email)])].filter(
        (e) => !isOwner(e) && !blocked(e),
      ),
    vouches,
    events: (n = 20) => q.recent.all(n),
    log,
  };
}
