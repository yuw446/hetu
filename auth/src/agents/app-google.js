// Google's ways, where people sign in to Gmail (app-checked.js). They differ from the other apps' in a few things (app-signin.js):
//
// - Google takes only programs that were made by hand on its site, so Fran makes one there once and pastes its ID and secret in Settings. The same one
//   can serve Google's other apps later.
// - Without `access_type=offline` a sign-in ends after an hour, and only `prompt=consent` gives one that lasts every time.
// - It doesn't know `resource` (RFC 8707). What a sign-in is good for is its scopes, and Hetu sends it to the one address in the table.
// - A person can untick what's asked for, so what was given is compared.
// - Ending one sign-in ends all that Google gave this program for that account, a newer one too.
export const GOOGLE = 'https://accounts.google.com';
const SCOPE = 'https://www.googleapis.com/auth/';

/** issuer → what's different there. page: where the program is made by hand. */
export const WAYS = {
  [GOOGLE]: {
    byHand: {
      page: 'https://console.cloud.google.com/auth/overview/personal',
      at: 'Google',
      id: /^[0-9]{6,20}-[a-z0-9]{10,60}\.apps\.googleusercontent\.com$/,
      secret: /^[A-Za-z0-9_-]{20,100}$/,
    },
    adds: { access_type: 'offline', prompt: 'consent' },
    noResource: true,
    endsAll: true,
  },
};
export const wayOf = (issuer) => (Object.hasOwn(WAYS, issuer) ? WAYS[issuer] : {});
/** What's asked for in Gmail, each with what it allows in words. Neither can send: a new draft is all the second one can make. */
export const MAIL = {
  looks: { [`${SCOPE}gmail.readonly`]: 'read your mail' },
  changes: { [`${SCOPE}gmail.drafts.create`]: 'create drafts' },
};
