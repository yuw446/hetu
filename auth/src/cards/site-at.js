// Public websites (site.js), put together for the server once their names lead here.
import { detailsFrom } from '../people/terms.js';
import { aliasesOf } from './site-alias.js';
import { makeSite } from './site.js';

/** readNote(email, id): from the notes service. Answers { host, site }: '' and '' without websites. */
export function siteAt(cfg, { db, desk, made, auth, readNote }) {
  const host = String(cfg.SITES_HOST || '')
    .trim()
    .toLowerCase();
  if (!host) return { host, site: '' };
  const site = makeSite({
    ...{ db, desk, made, host },
    aliases: aliasesOf(cfg.SITES_ALIASES, host),
    preview: cfg.SITES_PREVIEW === 'on',
    counting: String(cfg.SITES_SEEN || '').trim(), // the same
    readNote: async (email, id) => (auth.isOwner(email) ? readNote(email, id) : null),
    may: (email) => auth.maySignIn(email) && auth.isOwner(email),
    to: detailsFrom(cfg).who.split(',')[0].trim(), // this and mail: for messages from visitors (site-letters.js)
    mail: () => auth.mail,
  });
  return { host, site };
}
