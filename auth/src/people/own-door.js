// Whose AI is calling at the address for a person's own boards (agents/own.js), and what the page says that lets one in.
//
// The connection belongs to a person, whose address it's kept under, and to one of their spaces (profiles.js). For Work the space is a value of its own
// beside the address: in the connection's row, in the code it's made with and in each token. So whatever goes by the person, as a cut-off or signing out
// everywhere, finds it too, and nothing takes the one for the other.
import crypto from 'node:crypto';
import { isSpace } from './profiles.js';

/** SQL: whose boards a connection reaches, which is what everything but the person's own list of connections goes by. */
export const WHOSE = "iif(space = '', email, space)";
/** Connections from before there were spaces are all a person's own. */
export function withSpaces(db) {
  if (!db.prepare("SELECT 1 FROM pragma_table_info('oauth_grants') WHERE name = 'space'").get())
    db.exec("ALTER TABLE oauth_grants ADD COLUMN space TEXT NOT NULL DEFAULT ''");
}

/**
 * iss, key: who signs, { kid, priv }. at: the address, or '' where nobody can connect. may(person, space): whether they may, now. its(whose, conn): the
 * connection's row, while it's there. appsOf(person): the apps they may use there: [{ name, label }].
 */
export function makeCallerOf({ iss, key, at, may, its, appsOf, now }) {
  const pub = crypto.createPublicKey(key.priv);
  /** Whose AI is calling: { email, conn, program, apps, others }, or null. email is the space, whose boards it reaches. From the token alone, which has to be
   *  one this service signed for that address, and from what holds now: a person cut off, or a connection that was ended, is out at once. */
  return function callerOf(req) {
    const token = /^Bearer\s+(\S{1,4096})$/i.exec(req.headers.authorization || '')?.[1],
      parts = String(token || '').split('.');
    if (!at || parts.length !== 3) return null;
    try {
      const [head, claims] = parts.slice(0, 2).map((x) => JSON.parse(Buffer.from(x, 'base64url').toString('utf8'))),
        t = Math.floor(now() / 1000);
      if (head.alg !== 'EdDSA' || head.typ !== 'at+jwt' || head.kid !== key.kid) return null;
      if (!crypto.verify(null, Buffer.from(`${parts[0]}.${parts[1]}`), pub, Buffer.from(parts[2], 'base64url')))
        return null;
      const { email, space = '' } = claims;
      if (claims.iss !== iss || claims.aud !== at || !(claims.exp > t) || typeof email !== 'string') return null;
      if (space !== '' && !isSpace(space)) return null;
      const row = may(email, space) && its(space || email, claims.conn);
      if (!row || row.space !== space) return null;
      // Work has no apps, and isn't told which ones the person has.
      const all = space ? [] : appsOf(email),
        allowed = row.apps.split(',');
      return {
        email: space || email,
        conn: row.conn,
        program: row.name,
        apps: all.filter((a) => allowed.includes(a.name)),
        others: all.filter((a) => !allowed.includes(a.name)),
      };
    } catch {
      return null;
    }
  };
}

/** What the page that lets an AI into Work says. calls: what the program calls itself, or ''. */
export const WORK_SAYS = {
  title: 'Connect to Work',
  head: 'an AI to Work',
  asks: 'see and change every board in your Work profile',
  does: (calls) =>
    `An AI${calls ? ` that calls itself “${calls}”` : ''} will be able to see and change every board in your Work profile. It can’t reach Work’s notes, keys or custom cards, or anything in Personal.`,
};
/** To an owner who comes from Personal, whose AIs have Hetu's own address. */
export const OPEN_WORK =
  'This address is for the boards in your Work profile, and this browser has Personal open. Open Work in the Hetu menu, then connect again.';

/** Where an AI that isn't signed in finds out how to (RFC 9728): what that page says, or null when nobody can connect here (at: ''), and what sends it there. */
export const signsInAt = (base, at = '') => ({
  ownMeta: () =>
    at
      ? {
          resource: at,
          authorization_servers: [base],
          bearer_methods_supported: ['header'],
          scopes_supported: ['mcp'],
          resource_name: 'Your boards on Hetu (河图)',
        }
      : null,
  ownChallenge: (hadToken) =>
    `Bearer resource_metadata="${base}/boards/mcp/about"${hadToken ? ', error="invalid_token"' : ''}`,
});
