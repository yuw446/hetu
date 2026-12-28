// What's wrong with the settings (.env), before anything is opened: a Hetu with a setting that would let the wrong people in, or nobody, doesn't start.
import { shelfFrom } from '../shelf/packs.js';

/** The first thing to fix, in words, or ''. policy, google and base: what setup (../server.js) read from cfg. */
export function problemIn(cfg, { PROD, base, google, policy }) {
  const hetu = policy.apps.get('hetu');
  // One on somebody's own computer needs no certificate (selfhost/home.sh).
  if (PROD && !/^(https:\/\/|http:\/\/localhost:\d+$)/.test(base))
    return 'BASE_URL must be the https address (https://hetu.home.test)';
  if (PROD && (!google.clientId || !google.secret)) return 'GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET are needed';
  if (policy.signin !== '*' && !policy.signin.size && !(cfg.DEV_LOGIN_EMAIL && !PROD))
    return 'SIGNIN_EMAILS is empty, so nobody could sign in';
  if (PROD && !policy.apps.size) return 'No APP_<NAME>_… settings, so no app would let anyone in';
  // Hetu passes calls on to Invento and the garden as Fran, so it must never be open to everyone who signs in.
  if (hetu?.emails === '*') return 'APP_HETU_EMAILS must name Fran, not *: Hetu acts as Fran in Invento and the garden';
  if (hetu && hetu.share !== 'off')
    return "APP_HETU_SHARE must be off: Hetu acts as Fran in Invento and the garden, so it can't be shared";
  if ([...policy.apps.values()].some((a) => a.share !== 'off') && !policy.owners.size)
    return 'OWNER_EMAILS is empty, so nobody could start an invitation';
  if (cfg.ALERT_WEBHOOK_URL && !String(cfg.ALERT_WEBHOOK_URL).startsWith('https://'))
    return 'ALERT_WEBHOOK_URL must be an https address';
  if (cfg.ADMIN_TOKEN && String(cfg.ADMIN_TOKEN).trim().length < 32)
    return 'ADMIN_TOKEN must be 32 characters or more (openssl rand -hex 32)';
  if (cfg.ADMIN_TOKEN && !policy.owners.size)
    return "ADMIN_TOKEN is set but OWNER_EMAILS is empty: Hetu's tools act as Fran";
  if (PROD && cfg.COOKIE_DOMAIN && !/^\.?[a-z0-9.-]+$/i.test(cfg.COOKIE_DOMAIN))
    return 'COOKIE_DOMAIN looks wrong (use .home.test)';
  if (cfg.SESSION_COOKIE && !/^[a-z0-9_]{1,40}$/i.test(cfg.SESSION_COOKIE))
    return 'SESSION_COOKIE is letters, digits and _ only';
  try {
    shelfFrom(cfg.SHELF_FROM, { local: !PROD });
  } catch (e) {
    return e.message;
  }
  return '';
}
