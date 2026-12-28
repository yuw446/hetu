// A fresh check that it's really them, before a step that lets someone or something in: a passkey (Touch ID, Face ID, Windows Hello, a
// phone). A session lasts a month, and every home.test app is sent its cookie, so neither a signed-in browser nor that cookie is enough.
//
// - Passing gives a cookie that only this address is sent, tied to the session, and kept in memory: a restart asks again.
// - A check is made for one step and what it's about, and used up by it. Someone with a passkey can choose in Settings that one lasts 5 or 10
//   minutes instead (wait): then it also counts for the other steps meanwhile, in that browser, among those in MAY_WAIT. The desk shows that
//   it's running (settings/check-time.js), and it ends early by a press there, and when they stop everything that agents do.
// - Those in STAY open something to work in, where asking at each save is no use: 10 minutes, whatever was chosen. 'unlock' is bound to one board (locks.js).
// - Someone without a passkey signs in with Google again, started for the check: the browser that comes back gets the same cookie. How lately
//   the session began says nothing, since a copy of its cookie would say the same. Google can't be made to ask again where it's signed in,
//   so that's little more than a press: once someone has a passkey, only a passkey counts.
// - Whoever lost every passkey keeps the desk. passkeys.js, on the server, takes them away, and then Google counts again.
// - A passkey belongs to this one address (its RP ID), so no other home.test app can ask for it. There is no attestation: what's added is
//   believed because whoever adds it has just passed the check. The browser hands over the public key in a form Node reads, and it has to be
//   the one the authenticator wrote down, to the byte, so nothing here parses CBOR.
import crypto from 'node:crypto';
import { NO_TRAIL, newId } from '../system/trail.js';
import { MAY_WAIT, STAY, STEPS, WAITS } from './check-steps.js';
export { STEPS, WAITS };

const LASTS = 10 * 60_000,
  ASK = 5 * 60_000,
  MIN = 60_000;
const MOST = 10;
const ALGS = [-7, -8, -257]; // ES256, EdDSA, RS256 (Windows Hello)
const ID = /^[A-Za-z0-9_-]{16,1364}$/,
  OF = /^[A-Za-z0-9_-]{0,1364}$/; // an id is at most 1,023 bytes
export const DEVICES = ['Mac', 'iPad', 'iPhone', 'Android', 'Windows', 'Linux'];
/** Who keeps a passkey, by the number it gives itself (github.com/passkeydeveloper/passkey-authenticator-aaguids). Only its own word. */
const KEEPERS = {
  'fbfc3007-154e-4ecc-8c0b-6e020557d7bd': 'Apple Passwords',
  'dd4ec289-e01d-41c9-bb89-70fa845d4bf2': 'Apple Passwords',
  'ea9b8d66-4d01-1d21-3ce4-b6b48cb575d4': 'Google Password Manager',
  'adce0002-35bc-c60a-648b-0b25f1f05503': 'Chrome on Mac',
  '08987058-cadc-4b81-b6e1-30de50dcbe96': 'Windows Hello',
  '9ddd1817-af5a-4672-a2b9-3e3dd95000a9': 'Windows Hello',
  '6028b017-b1d4-4c02-b4b3-afcdafc96bb2': 'Windows Hello',
  'bada5566-a7aa-401f-bd96-45619a55120d': '1Password',
  'd548826e-79b4-db40-a3d8-11116f7e8349': 'Bitwarden',
};

const sha = (s) => crypto.createHash('sha256').update(s).digest('base64url');
const bytes = (s) => Buffer.from(String(s ?? ''), 'base64url');

const PROTECT = Buffer.from('\xa1\x6bcredProtect', 'latin1'); // a map of one, in CBOR. Its level follows, 1 to 3
/** What an authenticator says of itself: { rp, up, uv, count }, and when a passkey is made { keeper, id, key } too. Nothing may be left over, but credProtect, which Chrome asks security keys for. */
export function readAuth(b) {
  if (b.length < 37) return null;
  const flags = b[32],
    out = { rp: b.subarray(0, 32), up: !!(flags & 1), uv: !!(flags & 4), count: b.readUInt32BE(33) };
  if (!(flags & 64)) return b.length === 37 && !(flags & 128) ? out : null;
  if (flags & 128) {
    if (!b.subarray(-PROTECT.length - 1, -1).equals(PROTECT) || ![1, 2, 3].includes(b.at(-1))) return null;
    b = b.subarray(0, -PROTECT.length - 1);
  }
  if (b.length < 55) return null;
  const long = b.readUInt16BE(53);
  if (long > 1023 || b.length <= 55 + long) return null;
  return {
    ...out,
    keeper: b
      .subarray(37, 53)
      .toString('hex')
      .replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, '$1-$2-$3-$4-$5'),
    id: b.subarray(55, 55 + long).toString('base64url'),
    key: b.subarray(55 + long),
  };
}
/** The one way an authenticator writes this key down (CTAP2's canonical CBOR): a map of numbers, in this order. */
export function written(k, alg) {
  const j = k.export({ format: 'jwk' }),
    hex = (h) => Buffer.from(h, 'hex'),
    part = (s) => bytes(s);
  if (alg === -7) return Buffer.concat([hex('a5010203262001215820'), part(j.x), hex('225820'), part(j.y)]);
  if (alg === -8) return Buffer.concat([hex('a4010103272006215820'), part(j.x)]);
  const n = part(j.n),
    e = part(j.e),
    size = Buffer.alloc(2);
  size.writeUInt16BE(n.length);
  return Buffer.concat([hex('a401030339010020'), hex('59'), size, n, hex('21'), Buffer.from([0x40 + e.length]), e]);
}
/** A public key as the browser gave it, if it's of the kind it says and strong enough. */
export function readKey(der, alg) {
  try {
    const k = crypto.createPublicKey({ key: der, format: 'der', type: 'spki' }),
      d = k.asymmetricKeyDetails;
    if (alg === -7) return k.asymmetricKeyType === 'ec' && d.namedCurve === 'prime256v1' ? k : null;
    if (alg === -8) return k.asymmetricKeyType === 'ed25519' ? k : null;
    if (alg === -257)
      return k.asymmetricKeyType === 'rsa' && d.modulusLength >= 2048 && d.modulusLength <= 8192 ? k : null;
  } catch {}
  return null;
}

/** base: this service's address. session(req): { email, id } of who asks, or null; id stands for that session.
 * changed(email, how, name): their passkeys changed: 'added', 'removed', or 'cleared' on the server. */
export function makeCheck({ db, base, session, trail = NO_TRAIL, changed = () => {}, now = Date.now }) {
  const { origin, hostname, protocol } = new URL(base),
    secure = protocol === 'https:',
    COOKIE = secure ? '__Host-hetu_check' : 'hetu_check';
  const rp = crypto.createHash('sha256').update(hostname).digest();
  prepare(db);
  const q = {
    all: db.prepare('SELECT * FROM passkeys WHERE email = ? ORDER BY at'),
    one: db.prepare('SELECT * FROM passkeys WHERE email = ? AND id = ?'),
    taken: db.prepare('SELECT 1 FROM passkeys WHERE id = ?'),
    add: db.prepare(
      'INSERT INTO passkeys (id, email, key, alg, count, name, ways, at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
    ),
    used: db.prepare('UPDATE passkeys SET count = ?, used_at = ? WHERE id = ?'),
    drop: db.prepare('DELETE FROM passkeys WHERE email = ? AND id = ?'),
    handle: db.prepare('SELECT handle FROM passkey_people WHERE email = ?'),
    named: db.prepare('INSERT INTO passkey_people (email, handle) VALUES (?, ?)'),
    cleared: db.prepare('SELECT * FROM passkeys_cleared ORDER BY id'),
    told: db.prepare('DELETE FROM passkeys_cleared WHERE id = ?'),
    wait: db.prepare('SELECT minutes FROM check_waits WHERE email = ?'),
    setWait: db.prepare(
      'INSERT INTO check_waits (email, minutes) VALUES (?, ?) ON CONFLICT (email) DO UPDATE SET minutes = excluded.minutes',
    ),
  };
  const asked = new Map(); // what for and the session → { challenge, step, of, checked, until }
  const passed = new Map(); // the cookie's hash → { email, session, step, by, entry, at, until }. step: '' for one that counts for other steps too. by: the passkey, or 'google'
  const forms = new Map(); // a form's id → { email, session, route, fields, until }
  const tidy = () => {
    for (const m of [asked, passed, forms]) for (const [k, x] of m) if (x.until <= now()) m.delete(k);
  };

  const known = (step, of = '') => STEPS.includes(step) && typeof of === 'string' && OF.test(of);
  /** The minutes they chose. With Google as the check it's always every time, since that is little more than a press. */
  const wait = (email) => {
    const m = way(email) === 'passkey' ? q.wait.get(email)?.minutes : 0;
    return WAITS.includes(m) ? m : 0;
  };
  /** How many minutes a check for this step counts, for the page to say: 0 when it's used up at once. */
  const lasts = (email, step) => (STAY.has(step) ? LASTS / MIN : MAY_WAIT.has(step) ? wait(email) : 0);
  /** What the dialog is told: how they'd pass, for which step and what it's about, and for how many minutes that counts, if it does. */
  function needs(email, step, of) {
    const min = lasts(email, step);
    return { way: way(email), step, ...(of ? { of } : {}), ...(min ? { lasts: min } : {}) };
  }
  const bound = (email, step, of = '') =>
    lasts(email, step) && !STAY.has(step) ? '' : step === 'notice' ? 'notice ' : `${step} ${of}`;
  // A cookie for each sort, so that none ends another.
  const OPEN = `${COOKIE}_open_`,
    nameOf = (want) =>
      want.startsWith('unlock ')
        ? OPEN + want.slice(7)
        : STAY.has(want.split(' ')[0])
          ? `${COOKIE}_${want.split(' ')[0]}`
          : want
            ? `${COOKIE}_step`
            : COOKIE;
  const tokens = (req, name) =>
    String(req.headers.cookie || '')
      .split(';')
      .map((x) => x.trim())
      .filter((x) => x.startsWith(`${name}=`))
      .map((x) => x.slice(name.length + 1));
  /** How they'd pass: 'passkey', or 'google' for someone who has none. */
  const way = (email) => (q.all.all(email).length ? 'passkey' : 'google');
  /** The check that holds for this step, as the trail names it, or '' when it has to be asked for. One that doesn't last is used up here,
   *  unless this only looks. */
  function holds(req, step, of = '', look = false) {
    const s = session(req);
    if (!s || !known(step, of)) return '';
    const want = bound(s.email, step, of);
    for (const t of tokens(req, nameOf(want))) {
      const k = sha(t),
        x = passed.get(k);
      if (!x || x.until <= now() || x.email !== s.email || x.session !== s.id || x.step !== want) continue;
      if (x.by === 'google' ? way(s.email) !== 'google' : !q.one.get(s.email, x.by)) continue; // its passkey is gone, or there's one by now
      if (!want && x.at + wait(s.email) * MIN <= now()) continue; // they chose less since
      if (!lasts(s.email, step) && !look) passed.delete(k);
      return x.entry;
    }
    return '';
  }
  /** The boards whose sensitive cards are open in this browser, and for how many ms more: { board: ms }. */
  function opened(req) {
    const names = [
        ...new Set(
          String(req.headers.cookie || '')
            .split(';')
            .map((x) => x.trim().split('=')[0])
            .filter((x) => x.startsWith(OPEN)),
        ),
      ],
      out = {};
    for (const n of names) {
      const of = n.slice(OPEN.length);
      if (holds(req, 'unlock', of))
        out[of] = Math.max(...tokens(req, n).map((t) => (passed.get(sha(t))?.until ?? 0) - now()));
    }
    return out;
  }
  /** The time in which risky steps go on without asking, in this browser: how many ms are left. */
  function left(req) {
    const s = session(req);
    if (!s || !holds(req, 'key', '', true)) return 0;
    const all = tokens(req, COOKIE).map((t) => passed.get(sha(t)));
    return Math.max(0, ...all.map((x) => (x && !x.step ? Math.min(x.until, x.at + wait(s.email) * MIN) - now() : 0)));
  }
  /** End that time, in all their browsers. */
  function endShared(email) {
    for (const [k, x] of passed) if (x.email === email && !x.step) passed.delete(k);
  }
  /** Close one of them again: the cookie that ends it. */
  function close(req, of) {
    for (const t of tokens(req, OPEN + of)) passed.delete(sha(t));
    return `${OPEN}${of}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secure ? '; Secure' : ''}`;
  }
  /** They passed: the cookie that says so. */
  function grant(s, step, of, by) {
    tidy();
    const token = crypto.randomBytes(32).toString('base64url'),
      entry = newId(),
      want = bound(s.email, step, of),
      long = want ? LASTS : wait(s.email) * MIN; // one that's for its step alone waits that long to be used
    trail.tell(
      {
        id: entry,
        do: 'checked',
        who: s.email,
        with: by === 'google' ? 'google' : 'passkey',
        step,
        ...(step === 'unlock' ? { board: of } : {}),
      },
      'door',
    );
    passed.set(sha(token), { email: s.email, session: s.id, step: want, by, entry, at: now(), until: now() + long });
    return `${nameOf(want)}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${long / 1000}${secure ? '; Secure' : ''}`;
  }
  /** A Google sign-in that was started for a check came back to the browser that started it, with a new session: its cookies, if it counts. */
  function byGoogle(s, step, of) {
    if (!known(step, of) || way(s.email) !== 'google') return [];
    const form = forms.get(of);
    if (form && form.email === s.email) form.session = s.id;
    return [grant(s, step, of, 'google')];
  }

  /** Keep a form while they're asked, here and not in the page: its id. */
  function keep(req, route, fields) {
    const s = session(req),
      id = crypto.randomBytes(18).toString('base64url');
    tidy();
    const mine = [...forms].filter(([, f]) => f.email === s.email);
    if (mine.length >= 20) forms.delete(mine[0][0]);
    forms.set(id, { email: s.email, session: s.id, route, fields, until: now() + LASTS });
    return id;
  }
  /** That form, for the session that sent it: { route, fields }, or null. */
  function kept(req, id) {
    const s = session(req),
      f = forms.get(id);
    return s && f && f.until > now() && f.email === s.email && f.session === s.id
      ? { route: f.route, fields: f.fields }
      : null;
  }
  const drop = (id) => {
    forms.delete(id);
  };

  const list = (email) => q.all.all(email).map((r) => ({ id: r.id, name: r.name, at: r.at, usedAt: r.used_at }));
  /** For travel mode (../system/travel.js), whose text a computer checks itself: { hostname, passkeys: [{ id, ways, key, alg }] }. */
  const forTravel = (email) => ({
    hostname,
    origin,
    passkeys: q.all
      .all(email)
      .map((r) => ({ id: r.id, ways: JSON.parse(r.ways), key: Buffer.from(r.key).toString('base64url'), alg: r.alg })),
  });
  const shown = (r) => ({ type: 'public-key', id: r.id, transports: JSON.parse(r.ways) });
  function handleOf(email) {
    let h = q.handle.get(email)?.handle;
    if (!h) {
      h = crypto.randomBytes(32).toString('base64url');
      q.named.run(email, h);
    }
    return h;
  }
  /** What the browser is asked for a check: { step, of }. */
  function ask(req, { step, of = '' } = {}) {
    const s = session(req);
    if (!s) return { status: 401, error: 'Sign in first.' };
    const mine = q.all.all(s.email);
    if (!known(step, of) || !mine.length) return { status: 400, error: 'There’s no passkey to ask for.' };
    tidy();
    const challenge = crypto.randomBytes(32).toString('base64url');
    asked.set(`check ${s.id}`, { challenge, step, of, until: now() + ASK });
    return {
      status: 200,
      options: {
        challenge,
        rpId: hostname,
        timeout: ASK,
        userVerification: 'required',
        allowCredentials: mine.map(shown),
      },
    };
  }
  /** What the browser is asked for a new passkey. checked: the check that allowed it, which is used up now, so its answer needs no other. */
  function askNew(req, checked) {
    const s = session(req),
      mine = q.all.all(s.email);
    if (mine.length >= MOST) return { status: 409, error: `${MOST} passkeys is the most. Remove one first.` };
    tidy();
    const challenge = crypto.randomBytes(32).toString('base64url');
    asked.set(`add ${s.id}`, { challenge, checked, until: now() + ASK });
    return {
      status: 200,
      options: {
        challenge,
        rp: { id: hostname, name: 'Hetu' },
        timeout: ASK,
        attestation: 'none',
        excludeCredentials: mine.map(shown),
        pubKeyCredParams: ALGS.map((alg) => ({ type: 'public-key', alg })),
        user: { id: handleOf(s.email), name: s.email, displayName: s.email },
        authenticatorSelection: { residentKey: 'preferred', userVerification: 'required' },
      },
    };
  }
  /** Whether what came back answers what was asked, from this address and with whoever holds the passkey there: { a: what was asked, x: what the authenticator said }, or null. */
  function heard(s, what, b, type) {
    const k = `${what} ${s.id}`,
      a = asked.get(k);
    asked.delete(k); // one try each
    if (!a || a.until <= now()) return null;
    let c;
    try {
      c = JSON.parse(bytes(b?.client).toString('utf8'));
    } catch {
      return null;
    }
    if (c?.type !== type || c.challenge !== a.challenge || c.origin !== origin || c.crossOrigin === true) return null;
    const x = readAuth(bytes(b.data));
    return x && x.rp.equals(rp) && x.up && x.uv ? { a, x } : null;
  }
  const NO = { status: 403, error: 'That passkey wasn’t accepted. Try again.' };
  /** { id, client, data, sig }: a passkey's answer. Passing also gives { cookies }. where: the trail's place, if it's refused. */
  function pass(req, b, where) {
    const s = session(req);
    if (!s) return { status: 401, error: 'Sign in first.' };
    const got = heard(s, 'check', b, 'webauthn.get'),
      r = ID.test(b?.id) ? q.one.get(s.email, b.id) : null,
      no = (why = 'passkey') => {
        trail.refused(why, where);
        return NO;
      };
    if (!got || !r || got.x.id !== undefined) return no();
    const said = Buffer.concat([bytes(b.data), crypto.createHash('sha256').update(bytes(b.client)).digest()]),
      { count } = got.x;
    let good = false;
    try {
      good = crypto.verify(r.alg === -8 ? null : 'sha256', said, readKey(Buffer.from(r.key), r.alg), bytes(b.sig));
    } catch {}
    if (!good) return no();
    // A counter that doesn't go up means a copy. Passkeys that are shared between someone's devices keep it at 0.
    if ((count || r.count) && count <= r.count) return no('passkey-count');
    q.used.run(count, now(), r.id);
    return { status: 200, ok: true, cookies: [grant(s, got.a.step, got.a.of, r.id)] };
  }
  /** { id, client, data, key, alg, ways, device }: a new passkey, asked for just now. */
  function add(req, b) {
    const s = session(req);
    if (!s) return { status: 401, error: 'Sign in first.' };
    const got = heard(s, 'add', b, 'webauthn.create'),
      der = bytes(b?.key),
      key = got && ALGS.includes(b.alg) && readKey(der, b.alg);
    if (!key || !ID.test(b.id) || got.x.id !== b.id || !got.x.key.equals(written(key, b.alg)))
      return { status: 400, error: 'That passkey couldn’t be added. Try again.' };
    if (q.taken.get(b.id)) return { status: 409, error: 'That passkey is here already.' };
    const mine = q.all.all(s.email),
      on = DEVICES.includes(b.device) ? b.device : '',
      name = `${KEEPERS[got.x.keeper] || 'Passkey'}${on ? `, made on ${['Android', 'Windows', 'Linux'].includes(on) ? on : `your ${on}`}` : ''}`;
    if (mine.length >= MOST) return { status: 409, error: `${MOST} passkeys is the most. Remove one first.` };
    trail.act({ do: 'passkey-added', who: s.email, first: !mine.length, checked: got.a.checked }, 'grant');
    q.add.run(
      b.id,
      s.email,
      der,
      b.alg,
      got.x.count,
      name,
      JSON.stringify((Array.isArray(b.ways) ? b.ways : []).filter((w) => /^[a-z-]{2,20}$/.test(w)).slice(0, 6)),
      now(),
    );
    if (!mine.length) q.setWait.run(s.email, 0); // what was chosen with passkeys that are gone doesn't come back
    changed(s.email, 'added', name);
    return { status: 200, passkeys: list(s.email) };
  }
  function remove(req, id, checked) {
    const s = session(req),
      r = s && q.one.get(s.email, id);
    if (!r) return { status: 404, error: 'That passkey is gone already.' };
    trail.act({ do: 'passkey-removed', who: s.email, checked }, 'grant');
    q.drop.run(s.email, id);
    changed(s.email, 'removed', r.name);
    return { status: 200, passkeys: list(s.email) };
  }
  /** Choose how long a check counts. More takes a check for just that: sure(minutes) asks for it, and answers what the trail notes. Less counts at once,
   *  in all their browsers. */
  function setWait(req, minutes, sure) {
    const s = session(req);
    if (!s) return { status: 401, error: 'Sign in first.' };
    if (!WAITS.includes(minutes)) return { status: 400, error: 'That isn’t one of the choices.' };
    if (minutes && way(s.email) !== 'passkey') return { status: 400, error: 'Add a passkey first.' };
    const was = wait(s.email),
      more = minutes > was;
    if (minutes === was) return { status: 200, wait: was };
    const e = { do: 'check-wait', who: s.email, minutes, was, ...(more ? sure(String(minutes)) : {}) };
    if (more) trail.act(e, 'grant');
    q.setWait.run(s.email, minutes);
    if (!more) {
      if (!minutes) endShared(s.email);
      trail.tell(e, 'grant');
    }
    return { status: 200, wait: minutes };
  }
  /** What the command on the server took away since the last look. Only the running service writes the trail, and sends email. */
  function news() {
    for (const r of q.cleared.all()) {
      q.told.run(r.id);
      trail.tell({ do: 'passkeys-cleared', whom: r.email, count: r.n, by: 'server' }, 'grant');
      changed(r.email, 'cleared', `${r.n}`);
    }
  }
  /** A session ended. */
  const end = (id) => {
    for (const m of [passed, forms]) for (const [k, x] of m) if (x.session === id) m.delete(k);
  };
  return {
    holds,
    opened,
    close,
    way,
    wait,
    needs,
    lasts,
    setWait,
    left,
    endShared,
    known,
    byGoogle,
    keep,
    kept,
    drop,
    forTravel,
    list,
    ask,
    askNew,
    pass,
    add,
    remove,
    news,
    end,
  };
}

/** The tables: the passkeys, a random name for each person that only their password app keeps, and what the command took away. */
export function prepare(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS passkeys (id TEXT PRIMARY KEY, email TEXT NOT NULL, key BLOB NOT NULL, alg INTEGER NOT NULL, count INTEGER NOT NULL,
      name TEXT NOT NULL, ways TEXT NOT NULL, at INTEGER NOT NULL, used_at INTEGER); CREATE INDEX IF NOT EXISTS passkeys_email ON passkeys(email);
    CREATE TABLE IF NOT EXISTS passkey_people (email TEXT PRIMARY KEY, handle TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS check_waits (email TEXT PRIMARY KEY, minutes INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS passkeys_cleared (id INTEGER PRIMARY KEY, email TEXT NOT NULL, n INTEGER NOT NULL, at INTEGER NOT NULL)`);
}
