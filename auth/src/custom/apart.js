// Performance mode: four more addresses for the pages of custom cards, run0 to run3 in front of Hetu's own, so that Chrome runs the cards in up to four processes
// (desk/custom/apart.js chooses which). They answer one thing: GET of a saved card's page, with the same checks and the same sandbox as at Hetu's own address
// (routes/pages.js). For all else there's nothing there: the sign-in cookie comes along to every name in front of Hetu's, so no other address may be reached by one.
// deploy/nginx-cards.conf lets the names lead here, and CARDS_APART says so. The names are refused also before that, and no website gets one (cards/site.js).
export const NAMES = ['run0', 'run1', 'run2', 'run3'];
const PAGE = /^\/desk\/made\/[a-z0-9]{6,40}\/[1-9]\d{0,5}$/; // not 0, code that's being tried

/** base: Hetu's own address, from its settings and never from a request. domain: whom the sign-in cookie goes to. on: the names lead here.
 * passed(req): a program's pass shows this desk (people/rooms.js), which isn't sent to them. */
export function makeApart({ base, domain = '', on = false, passed = () => false }) {
  const { protocol, host, hostname, origin } = new URL(base),
    names = new Set(NAMES.map((n) => `${n}.${hostname}`)),
    site = domain.replace(/^\./, '').toLowerCase(),
    signed = !!site && (hostname === site || hostname.endsWith(`.${site}`)); // without the cookie there, no page would come
  const origins = on && signed ? NAMES.map((n) => `${protocol}//${n}.${host}`) : [],
    /** Whether a request came to one of the names, whatever port it says. */
    at = (req) =>
      names.has(
        String(req.headers.host || '')
          .toLowerCase()
          .replace(/:\d*$/, '')
          .replace(/\.$/, ''),
      );
  return {
    at,
    /** The four addresses, for the desk and its policy. None while it isn't set up. */
    forDesk: (req) => (passed(req) ? [] : origins),
    /** Whether a request came to one of them for anything but the one thing that's there. */
    shut: (req, url) => at(req) && !(req.method === 'GET' && !req.headers.upgrade && PAGE.test(url.pathname)),
    /** The page's headers there: the same, but that Hetu's desk may frame it, which is at another address. */
    headers: (all) => ({
      ...all,
      'Content-Security-Policy': all['Content-Security-Policy'].replace(
        "frame-ancestors 'self'",
        `frame-ancestors ${origin}`,
      ),
    }),
  };
}
/** The same, from this server's settings. Null without an address of its own, as while it's being written. */
export const apartFrom = (cfg, base, auth) =>
  base
    ? makeApart({
        base,
        domain: String(cfg.COOKIE_DOMAIN || ''),
        on: cfg.CARDS_APART === 'on',
        passed: (req) => !!auth.rooms?.of(req),
      })
    : null;
