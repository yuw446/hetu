// A signed history that can be checked: who changed what and when, each entry linked to the one before it.
// What it's for, and what a check does and doesn't show: auth/desk/boards/keeping.md, "The signed history".
//
// - Each thing (a board, a custom card, a note) has a chain of its own. An entry is a line of JSON (body) with a signature. It names the
//   entry before it by its fingerprint, so changing, taking out or adding an old one breaks all that follow.
// - An entry never holds what was made, only a fingerprint of it, mixed with a random salt that's kept beside the content itself. Once
//   content and salt are deleted, nobody can find out from the fingerprint what it was, not even by guessing. So anything can still go.
// - A person is { node, account }: the fingerprint of the signing key of the Hetu they're on, and a random id they have there. The one
//   place that says which email an account is, is seal_accounts.
// - The key is in a file of its own, outside the database, in the folder the nightly backup leaves out. After a restore there's a new
//   one, which vouches for the older one's entries as it found them, and the check says since when.
//
// The same file is in auth/src and pieces/src, since the two are built apart: change both (auth/test/boards/seal.test.js compares them).
// proof-check.js checks a proof file with it, without a running Hetu.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { AsyncLocalStorage } from 'node:async_hooks';

const SIGNED = 'hetu-history-1\n',
  VOUCHED = 'hetu-history-key-1\n',
  PROVED = 'hetu-history-proof-1\n',
  MARKED = 'hetu-history-mark-1\n'; // so that a signature for one is never one for another
export const PROOF = 'history-proof-1';
const CONN = /^[\w-]{1,40}$/;
const sha = (text) => crypto.createHash('sha256').update(text).digest('base64url');
const keyId = (pub) => sha(Buffer.from(pub, 'base64url'));
const publicKey = (pub) => crypto.createPublicKey({ key: Buffer.from(pub, 'base64url'), format: 'der', type: 'spki' });
const verify = (what, text, sig, pub) => {
  try {
    return crypto.verify(null, Buffer.from(what + text), publicKey(pub), Buffer.from(String(sig), 'base64url'));
  } catch {
    return false;
  }
};

/** What someone's word for who made a version comes to. */
const VIA = { you: 'person', claude: 'ai', file: 'file', visitor: 'visitor', '': 'hetu' };
export const viaOf = (by) => VIA[by] ?? 'person';

const acting = new AsyncLocalStorage();
/** fn(), with every change made in it by an AI known as this connection's. */
export const actingAs = (conn, fn) => (CONN.test(conn ?? '') ? acting.run(conn, fn) : fn());

/** This Hetu's own signing key, made the first time: { id, pub, sign(text), fresh }. */
export function sealKey(dataDir) {
  const dir = path.join(dataDir, 'backups'),
    file = path.join(dir, 'history-key.pem');
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const fresh = !fs.existsSync(file);
  if (fresh)
    fs.writeFileSync(file, crypto.generateKeyPairSync('ed25519').privateKey.export({ type: 'pkcs8', format: 'pem' }), {
      mode: 0o600,
      flag: 'wx',
    });
  return keyFrom(fs.readFileSync(file, 'utf8'), fresh);
}
export function keyFrom(pem, fresh = true) {
  const priv = crypto.createPrivateKey(pem);
  if (priv.asymmetricKeyType !== 'ed25519') throw new Error('The history’s key has to be an Ed25519 key.');
  const pub = crypto.createPublicKey(priv).export({ type: 'spki', format: 'der' }).toString('base64url');
  return {
    id: keyId(pub),
    pub,
    fresh,
    sign: (text) => crypto.sign(null, Buffer.from(text), priv).toString('base64url'),
  };
}

/** A fingerprint of a text that says nothing without its salt. */
export const covered = (text, salt) =>
  crypto.createHmac('sha256', Buffer.from(salt, 'base64url')).update(text).digest('base64url');
const cover = (text) => {
  const salt = crypto.randomBytes(32).toString('base64url');
  return { salt, of: covered(text, salt) };
};

/**
 * One chain, read from its entries ([{ body, sig }], in order): { versions, problems, last, from, count, keys }.
 * versions: what each version was signed as, by number. problems: [{ i, why }]. keys: { id: public key }, those that may be trusted.
 * every: verify each signature. Otherwise only the last of each key: it signed the fingerprints of all the ones before.
 */
export function readChain(entries, { whose, thing, keys, every = false }) {
  const versions = new Map(),
    problems = [],
    signers = [],
    bad = (i, why) => problems.push({ i, why });
  let before = null,
    from = 0,
    late = false; // late: it starts with what's left of something deleted, and nothing came after that yet
  for (const [k, { body, sig }] of entries.entries()) {
    let e;
    try {
      e = JSON.parse(body);
    } catch {
      bad(k + 1, 'An entry can’t be read.');
      break;
    }
    if (e?.v !== 1) {
      bad(k + 1, 'An entry is of a kind this check doesn’t know.');
      break;
    }
    if (e.whose !== whose || e.thing !== thing) bad(e.i, 'An entry belongs to something else.');
    if (!k) {
      from = e.at;
      // What was deleted for good leaves its last entry, which says so.
      if (e.i !== 1 ? e.do !== 'gone' : e.prev !== '') bad(e.i, 'The entries before this one are missing.');
      late = e.i !== 1 && e.do === 'gone';
    } else if (e.i !== before.i + 1 || e.prev !== before.h)
      bad(e.i, 'This entry doesn’t follow from the one before it.');
    // After that, only something made anew can follow. What came back still had its versions, so then the ones before were taken out.
    if (late && e.do !== 'gone') {
      if (e.do !== 'save') bad(e.i, 'The entries before this one are missing.');
      late = false;
    }
    const next = entries[k + 1]?.body,
      last = !next || !next.includes(`"node":"${e.node}"`);
    if (!Object.hasOwn(keys, e.node)) {
      if (last) bad(e.i, 'This was signed with a key that isn’t this Hetu’s.');
    } else if ((every || last) && !verify(SIGNED, body, sig, keys[e.node])) bad(e.i, 'The signature is wrong.');
    if (signers.at(-1)?.id !== e.node) signers.push({ id: e.node, from: e.at });
    if (e.do === 'blank') {
      const { of, ...rest } = versions.get(e.n) || e;
      versions.set(e.n, rest);
    } // when and by whom stay
    else if (e.of || e.blank) versions.set(e.n, e);
    for (const n of Array.isArray(e.less) ? e.less : []) versions.delete(n);
    before = { i: e.i, h: sha(body), at: e.at };
  }
  return { versions, problems, last: before, from, count: entries.length, signers };
}

/** key: sealKey(). */
export function makeSeals({ db, key, now = Date.now }) {
  db.exec(`CREATE TABLE IF NOT EXISTS seals (whose TEXT NOT NULL, thing TEXT NOT NULL, i INTEGER NOT NULL, body TEXT NOT NULL, sig TEXT NOT NULL, PRIMARY KEY (whose, thing, i)) WITHOUT ROWID;
    CREATE TABLE IF NOT EXISTS seal_accounts (email TEXT PRIMARY KEY, id TEXT NOT NULL UNIQUE);
    CREATE TABLE IF NOT EXISTS seal_keys (id TEXT PRIMARY KEY, pub TEXT NOT NULL, at INTEGER NOT NULL, by TEXT NOT NULL DEFAULT '', sig TEXT NOT NULL DEFAULT '');
    CREATE TABLE IF NOT EXISTS seal_began (what TEXT PRIMARY KEY, at INTEGER NOT NULL);`);
  const q = {
    last: db.prepare('SELECT i, body FROM seals WHERE whose = ? AND thing = ? ORDER BY i DESC LIMIT 1'),
    add: db.prepare('INSERT INTO seals (whose, thing, i, body, sig) VALUES (?, ?, ?, ?, ?)'),
    all: db.prepare('SELECT body, sig FROM seals WHERE whose = ? AND thing = ? ORDER BY i'),
    cut: db.prepare('DELETE FROM seals WHERE whose = ? AND thing = ? AND i < ?'),
    account: db.prepare('SELECT id FROM seal_accounts WHERE email = ?'),
    join: db.prepare('INSERT INTO seal_accounts (email, id) VALUES (?, ?)'),
    keys: db.prepare('SELECT * FROM seal_keys ORDER BY at, rowid'),
    addKey: db.prepare('INSERT INTO seal_keys (id, pub, at) VALUES (?, ?, ?)'),
    vouch: db.prepare('UPDATE seal_keys SET by = ?, sig = ? WHERE id = ?'),
    began: db.prepare('SELECT at FROM seal_began WHERE what = ?'),
    begin: db.prepare('INSERT INTO seal_began (what, at) VALUES (?, ?)'),
  };
  const known = q.keys.all();
  // A key that was made just now stands in for one that was lost. One that was there already vouches for nobody: a stranger's key in this
  // table is what someone would leave who changed the entries without having the real one.
  if (key.fresh)
    for (const k of known) if (!k.by && k.id !== key.id) q.vouch.run(key.id, key.sign(`${VOUCHED}${k.id}`), k.id);
  if (!known.some((k) => k.id === key.id)) q.addKey.run(key.id, key.pub, now());
  /** The keys whose entries hold: this one, and those it or one of them vouched for: { id: public key }. */
  function keys() {
    const all = q.keys.all().filter((k) => keyId(k.pub) === k.id),
      out = { [key.id]: key.pub };
    for (let more = true; more;) {
      more = false;
      for (const k of all)
        if (!Object.hasOwn(out, k.id) && Object.hasOwn(out, k.by) && verify(VOUCHED, k.id, k.sig, out[k.by])) {
          out[k.id] = k.pub;
          more = true;
        }
    }
    return out;
  }
  /** The random id that stands for a person in every entry. */
  function accountOf(email) {
    const e = String(email).toLowerCase(),
      had = q.account.get(e)?.id;
    if (had) return had;
    const id = `p-${crypto.randomBytes(12).toString('hex')}`;
    q.join.run(e, id);
    return id;
  }

  /**
   * Sign one entry. e: { do, n, by, at, … }.
   *   save    version n is this text, by someone ('you', 'claude', 'file' or ''), since at. The same n again takes its place.
   *   kept    the same version again, with only what isn't told of as a change: where its cards sit.
   *   found   the same, for a version that was there before signing began: what it was that day, not who really made it.
   *   blank   what version n held was taken out. undone: version n was taken back at once.   less: numbers of versions no longer kept.
   *   gone    the thing was deleted. back: it was there again.
   * Answers the salt to keep beside the text, and to delete with it.
   */
  function seal(email, thing, { do: did, n, text, by = '', at, less, blank }) {
    if (isOff(thing)) return '';
    const whose = accountOf(email),
      last = q.last.get(whose, thing),
      t = now(),
      c = text === undefined ? null : cover(text),
      via = viaOf(by),
      conn = via === 'ai' ? acting.getStore() : null;
    const body = JSON.stringify({
      v: 1,
      node: key.id,
      whose,
      thing,
      i: (last?.i || 0) + 1,
      at: t,
      do: did,
      ...(n ? { n } : {}),
      ...(at !== undefined && at !== t ? { since: at } : {}),
      ...(c ? { of: c.of } : {}),
      ...(blank ? { blank: true } : {}),
      ...(less?.length ? { less } : {}),
      by: { ...(via === 'hetu' ? {} : { account: whose }), via, ...(conn ? { conn } : {}) },
      prev: last ? sha(last.body) : '',
    });
    q.add.run(whose, thing, (last?.i || 0) + 1, body, key.sign(SIGNED + body));
    return c?.salt || '';
  }
  /** It's deleted for good: all that stays is the entry that says so. */
  function cut(email, thing) {
    if (isOff(thing)) return;
    const whose = accountOf(email),
      last = q.last.get(whose, thing);
    if (last) q.cut.run(whose, thing, last.i);
  }
  const off = new Set(),
    isOff = (thing) => off.has(thing.slice(0, thing.indexOf(':')));
  /**
   * Once ever, sign what was there before signing began: each(row) for every one of rows(), then after(). Later, a version without an entry is one that
   * something else put there. kind: 'board', 'card' or 'note'. It never throws, since the service has to start: a row that can't be read stays
   * unsigned, which the check then says, and when nothing can be written, signing that kind is off until the next start tries again.
   */
  function begin(kind, rows, each, after = () => {}) {
    try {
      if (q.began.get(kind)) return;
      db.exec('SAVEPOINT beginning');
      try {
        let left = 0,
          why = '';
        for (const r of rows()) {
          db.exec('SAVEPOINT one');
          try {
            each(r);
          } catch (err) {
            db.exec('ROLLBACK TO one');
            left++;
            why ||= String(err?.message || err);
          }
          db.exec('RELEASE one');
        }
        after();
        q.begin.run(kind, now());
        db.exec('RELEASE beginning');
        if (left)
          console.error(`signed history: ${left} version(s) of a ${kind} can't be read and stay unsigned:`, why);
      } catch (err) {
        db.exec('ROLLBACK TO beginning; RELEASE beginning');
        throw err;
      }
    } catch (err) {
      off.add(kind);
      console.error(`Signing versions of every ${kind} is off:`, String(err?.message || err));
    }
  }
  /** Something to know a text by later, that nobody can find it out from without the key: the same text always gets the same signature. */
  const mark = (text) => `s:${sha(key.sign(MARKED + text))}`;

  /**
   * Whether the versions of a thing are as they were signed. rows: [{ n, at, by, salt, text }], those there are; text is null for one that's
   * blank, or a function that reads it. Answers { versions, problems: [{ n, why }], from, last, signers }. It takes breaks, so that
   * a long history doesn't hold up everybody else.
   */
  async function check(email, thing, rows) {
    if (isOff(thing)) return null;
    const whose = accountOf(email),
      entries = q.all.all(whose, thing),
      chain = readChain(entries, { whose, thing, keys: keys() }),
      problems = chain.problems.map(({ i, why }) => ({ entry: i, why })),
      left = new Map(chain.versions);
    let k = 0;
    for (const r of rows) {
      const e = left.get(r.n),
        bad = (why) => problems.push({ n: r.n, why });
      left.delete(r.n);
      if (++k % 40 === 0) await new Promise((go) => setImmediate(go));
      if (!e) {
        bad('Nothing was signed for this version.');
        continue;
      }
      let text = null;
      try {
        text = typeof r.text === 'function' ? r.text() : r.text;
      } catch {
        bad('This version can’t be read.');
        continue;
      }
      if (!e.of) {
        if (text !== null) bad('This version was blanked, and something is in it again.');
      } else if (text === null) bad('What this version held is gone, and nobody blanked it.');
      else if (!r.salt || covered(text, r.salt) !== e.of) bad('This version was changed after it was signed.');
      if ((e.since ?? e.at) !== r.at || e.by?.via !== viaOf(r.by)) bad('Who made this version, or when, was changed.');
    }
    for (const n of left.keys()) problems.push({ n, why: 'This version is missing.' });
    return { versions: rows.length, problems, from: chain.from, last: chain.last, signers: chain.signers };
  }

  /** The chains of these things ([{ email, thing }]) as a file for anyone to check: only fingerprints, times and ids. with: chains and keys from elsewhere on this Hetu, { keys, chains }. */
  function proof(things, more = { keys: {}, chains: [] }) {
    const chains = [
      ...things
        .map(({ email, thing }) => {
          const whose = accountOf(email);
          return { whose, thing, entries: q.all.all(whose, thing) };
        })
        .filter((c) => c.entries.length),
      ...more.chains,
    ];
    const all = { ...more.keys, ...keys() },
      heads = Object.fromEntries(chains.map((c) => [`${c.whose} ${c.thing}`, sha(c.entries.at(-1).body)]));
    const says = JSON.stringify({ node: key.id, at: now(), keys: Object.keys(all), heads });
    return { hetu: PROOF, says, sig: key.sign(PROVED + says), keys: all, chains };
  }
  return { node: key.id, keys, accountOf, seal, cut, begin, isOff, mark, check, proof };
}

/** Check a proof by itself: { node, at, chains: [{ thing, versions, from, last }], problems: [text] }. It may be anyone's file, so it never throws. */
export function readProof(p) {
  const none = (why) => ({ node: '', at: 0, chains: [], problems: [why] });
  if (p?.hetu !== PROOF || typeof p.says !== 'string' || !Array.isArray(p.chains))
    return none('This isn’t a proof from Hetu.');
  try {
    return proven(p);
  } catch {
    return none('The file can’t be read.');
  }
}
function proven(p) {
  const problems = [],
    keys = {},
    says = JSON.parse(p.says);
  for (const [id, pub] of Object.entries(p.keys || {})) if (keyId(pub) === id && says.keys.includes(id)) keys[id] = pub;
  if (!Object.hasOwn(keys, says.node) || !verify(PROVED, p.says, p.sig, keys[says.node]))
    problems.push('The file isn’t signed by the Hetu it names.');
  const heads = { ...says.heads },
    chains = p.chains.map((c) => {
      const r = readChain(Array.isArray(c.entries) ? c.entries : [], {
          whose: c.whose,
          thing: c.thing,
          keys,
          every: true,
        }),
        name = `${c.whose} ${c.thing}`;
      for (const x of r.problems) problems.push(`${c.thing}, entry ${x.i}: ${x.why}`);
      if (!r.last || heads[name] !== r.last.h)
        problems.push(`${c.thing}: its last entry isn’t the one the file was signed for.`);
      delete heads[name];
      return { thing: c.thing, versions: r.versions.size, from: r.from, last: r.last };
    });
  for (const name of Object.keys(heads)) problems.push(`${name.split(' ')[1]} is missing from the file.`);
  return { node: says.node, at: says.at, chains, problems };
}
