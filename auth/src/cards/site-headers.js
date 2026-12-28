// What every public website (site.js) is sent with. Its sandbox is what keeps the cards' code there away from Hetu, whose session cookie goes to that address too:
// never add allow-same-origin, allow-forms or allow-top-navigation to it. Links may open a new tab outside of it (../site/leave.js), and nothing else may.
const SANDBOX = 'sandbox allow-scripts allow-popups allow-popups-to-escape-sandbox';
/** The rules a page has inside it as well. */
export const RULES =
  "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; font-src data:; connect-src 'none'; form-action 'none'; base-uri 'none'";
/** deploy/nginx-sites.conf and nginx-alias.conf send the same ones, and a test compares them. A card there may be a React page, whose code is put together in
 *  the browser (eval), and may make pictures and sound of its own (blob:). It reaches no address, and each page narrows this again for itself. */
export const SITES_HEADERS = {
  'Content-Type': 'text/html; charset=utf-8',
  'Cache-Control': 'no-cache',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'Permissions-Policy':
    'camera=(), microphone=(), geolocation=(), payment=(), usb=(), publickey-credentials-get=(), publickey-credentials-create=()',
  'Cross-Origin-Opener-Policy': 'same-origin',
  // This keeps WebRTC shut as () does, which the policy doesn't cover, and lets a visitor follow a link, which () would stop too (tried in
  // Chromium 159). An address it doesn't name, such as tel:, puts an error page in the page's place, so email links are named.
  'Connection-Allowlist': '("http://*:*" "https://*:*" "mailto:*")',
  'Content-Security-Policy': `${SANDBOX}; ${RULES}; frame-ancestors 'none'`
    .replace("script-src 'unsafe-inline'", "script-src 'unsafe-inline' 'unsafe-eval'")
    .replace('img-src data:', 'img-src data: blob:; media-src data: blob:'),
};
