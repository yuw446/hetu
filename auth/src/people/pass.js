// A token that Hetu signs for one request to one of the apps, as one person. The app checks it as it does any token from this sign-in.
import crypto from 'node:crypto';

const PASS_TTL = 60; // seconds that one holds

/** jwt(claims): signs them (core.js). iss: this sign-in's address. */
export function makePass({ jwt, iss, now }) {
  /** For the app that takes tokens for aud. client: what asks. more: what else the token says. */
  return function pass(email, aud, client, more = {}) {
    const iat = Math.floor(now() / 1000);
    return jwt({
      iss,
      sub: email,
      email,
      aud,
      client_id: client,
      ...more,
      scope: 'mcp',
      iat,
      exp: iat + PASS_TTL,
      jti: crypto.randomBytes(12).toString('base64url'),
    });
  };
}
