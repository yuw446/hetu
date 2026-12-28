// Who gets in to what's shown to friends (shows.js): each friend by a link of their own and a code sent to the same address, the owner by a link that counts once, and,
// if the owner wants it, anyone by a link that has the show's key in it.
// Codes, cookies and the owner's link are kept as hashes. A friend's link and the key are kept as they are, so that the owner can hand them over again. All of it is in memory alone and goes with what it opens.
import crypto from 'node:crypto';
import { LETTERS, lettersOf } from '../people/codes.js';

const MINUTE = 60_000,
  HOUR = 60 * MINUTE;
const CODE_LASTS = 10 * MINUTE,
  CODE_TRIES = 5,
  CODES_AN_HOUR = 5,
  CODES_A_DAY = 20,
  BY_KEY = 40; // who came by the key, at once
export const sha = (s) => crypto.createHash('sha256').update(String(s)).digest('hex');
const secret = () => crypto.randomBytes(32).toString('base64url'),
  bad = (status, error) => ({ status, error });

/** shows: email → what they show. send(email, subject, text): one email, answers '' or why not. origin: where friends open it. gone(show, who): someone isn't named any more. */
export function makeDoor({ shows, send, origin, now, gone = () => {} }) {
  async function invite(s, who) {
    const token = secret();
    s.people.set(who, { token, hash: sha(token), code: null, sent: [] });
    const name = s.by || 'A friend',
      no = await send(
        who,
        `${name} wants to show you something live`,
        `Hello,\n\n${name} (${s.email}) is showing you “${s.title}” live, from Hetu. Open it here:\n\n${origin}/#${token}\n\nHetu then sends a code to this address, to be sure it’s you. You can watch along, or try things on a copy of your own. It ends by itself.\n\nIf you didn’t expect this, you can leave it.`,
      );
    if (no) s.people.delete(who);
    return no;
  }
  /** The link in that friend's email, for its owner to hand over another way. It opens nothing without the code sent to the friend. */
  function linkFor(s, who) {
    const p = s.people.get(who);
    return p ? `${origin}/#${p.token}` : '';
  }
  function unname(s, who) {
    s.people.delete(who);
    for (const [k, g] of s.guests) if (g.who === who) s.guests.delete(k);
    gone(s, who);
    s.streams.end((g) => g.who === who, { end: true });
  }
  const same = (a, b) => a.length === b.length && crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));
  /** Whoever came by the key never takes the place of someone who came another way. */
  function room(s, key) {
    const alike = [...s.guests].filter(([, g]) => g.key === key);
    if (alike.length < (key ? BY_KEY : 60)) return;
    const open = s.streams.guests();
    s.guests.delete((alike.find(([, g]) => !open.has(g)) || alike[0])[0]);
  }
  const let_ = (s, who, { owner = false, key = false } = {}) => {
    const cookie = secret();
    room(s, key);
    s.guests.set(sha(cookie), { who, owner, key, at: now() });
    return { status: 200, in: true, cookie, id: s.id, who };
  };
  const NOT = bad(404, 'This link doesn’t lead anywhere any more. Ask for a new one.');
  const byToken = (token) => {
    const h = sha(token);
    for (const s of shows.values()) {
      if (s.own && same(s.own.hash, h) && s.own.until > now()) return { s, owner: true };
      for (const [who, p] of s.people) if (same(p.hash, h)) return { s, who, p };
    }
    return null;
  };
  /** Someone opened their link: the owner's own look gets straight in, and a friend is sent a code. */
  async function knock(token) {
    const { s, who, p, owner } = byToken(token) || {};
    if (!s) return NOT;
    if (owner) {
      s.own = null; // it counts once
      return let_(s, 'you', { owner: true });
    }
    const said = { status: 200, code: true, to: who.replace(/^(.).*(?=@)/, '$1…'), by: s.by };
    if (p.code && now() - p.code.at < MINUTE) return said; // the page was only loaded again
    p.sent = p.sent.filter((t) => now() - t < HOUR);
    s.codes = s.codes.filter((t) => now() - t < 24 * HOUR);
    if (p.sent.length >= CODES_AN_HOUR || s.codes.length >= CODES_A_DAY)
      return bad(429, 'That’s many codes. Try again in an hour.');
    const code = String(crypto.randomInt(1_000_000)).padStart(6, '0');
    p.sent.push(now());
    s.codes.push(now());
    p.code = { hash: sha(`${s.id} ${code}`), at: now(), tries: 0 };
    const no = await send(
      who,
      `${code} is your code for Hetu`,
      `Hello,\n\nYour code is ${code}. It opens what ${s.by || 'your friend'} is showing you, for 10 minutes.\n\nIf you didn’t ask for it, you can leave it.`,
    );
    if (!no) return said;
    p.code = null;
    return bad(503, 'The code couldn’t be emailed just now. Try again in a moment.');
  }
  function enter(token, code) {
    const { s, who, p } = byToken(token) || {};
    if (!s || !p) return NOT;
    if (!p.code || now() - p.code.at > CODE_LASTS || p.code.tries >= CODE_TRIES)
      return bad(410, 'That code is over. Load this page again for a new one.');
    p.code.tries++;
    if (!same(p.code.hash, sha(`${s.id} ${String(code).replace(/\D/g, '')}`)))
      return bad(403, 'That isn’t the code. Look at the email again.');
    p.code = null;
    return let_(s, who);
  }
  /** The key of this show, for a link that anyone may open. It stays the same until it's taken back. */
  function makeKey(s) {
    s.key ||= Array.from({ length: 12 }, () => LETTERS[crypto.randomInt(LETTERS.length)]).join('');
  }
  const keyLink = (s) => (s.key ? `${origin}/#key=${s.key.replace(/(.{4})(?=.)/g, '$1-')}` : '');
  /** Take it back: everyone who came by it is out at once. */
  function endKey(s) {
    s.key = '';
    for (const [k, g] of s.guests) if (g.key) s.guests.delete(k);
    s.streams.end((g) => g.key, { end: true });
  }
  /** Someone has the key, from the link or typed. It asks for nothing more. */
  function unlock(said) {
    const h = sha(lettersOf(said));
    for (const s of shows.values())
      if (s.key && s.until > now() && same(sha(s.key), h)) {
        const who = `link ${crypto.randomBytes(4).toString('hex')}`; // each browser is someone of its own
        return { ...let_(s, who, { key: true }), who: 'someone with the link' };
      }
    return bad(404, 'This key doesn’t open anything now. Ask for a new one.');
  }
  /** Whose cookie this is: { s, guest }, or null. */
  function of(cookie) {
    if (!cookie) return null;
    const h = sha(cookie);
    for (const s of shows.values()) {
      const guest = s.guests.get(h);
      if (guest && s.until > now()) return { s, guest };
    }
    return null;
  }
  /** A link for the owner alone, which counts once. */
  function ownLink(s) {
    const token = secret();
    s.own = { hash: sha(token), until: now() + 5 * MINUTE };
    return `${origin}/#${token}`;
  }
  return { invite, linkFor, unname, makeKey, keyLink, endKey, unlock, knock, enter, of, ownLink };
}
