// What a website may be called (site.js): <name>.<the host for sites>.
import { NAMES } from '../custom/apart.js';
import { forPreviews } from './site-preview.js';

/** A site's name: letters, digits and single hyphens. Not one that people could take for a part of Hetu, or for one of Fran's apps. */
export const NAME = /^(?=.{2,32}$)[a-z0-9]+(?:-[a-z0-9]+)*$/;
const TAKEN = new Set([
  ...NAMES, // custom cards' pages (custom/apart.js)
  'hetu',
  'www',
  'graph',
  'mcp',
  'api',
  'app',
  'auth',
  'oauth',
  'admin',
  'root',
  'login',
  'logout',
  'signin',
  'signup',
  'sign-in',
  'sign-up',
  'account',
  'accounts',
  'id',
  'sso',
  'password',
  'passkey',
  'passkeys',
  'security',
  'verify',
  'secure',
  'pay',
  'billing',
  'support',
  'help',
  'status',
  'mail',
  'email',
  'smtp',
  'ns',
  'ns1',
  'ns2',
  'desk',
  'settings',
  'staging',
  'pieces',
  'invento',
  'garden',
  'erb',
  'todo',
  'privacy',
  'terms',
]);
/** Why a site can't have this name, or ''. */
export const nameWrong = (n) =>
  !NAME.test(n)
    ? 'A name has 2 to 32 small letters, digits and hyphens, like my-site.'
    : TAKEN.has(n) || forPreviews(n)
      ? `“${n}” is kept for Hetu itself. Choose another name.`
      : '';
/** A name to start from: the card's own, as an address can have it. */
export const nameFrom = (title) => {
  const n = String(title)
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .slice(0, 32)
    .replace(/^-+|-+$/g, '');
  return nameWrong(n) ? '' : n;
};
