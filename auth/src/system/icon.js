// Hetu's icon: the middle of the River Chart (one to five; the whole chart is too fine at this size), for browser tabs and
// the iPhone's Home Screen. An iPhone takes only a PNG, and asks for it without the sign-in cookie, so both are open to anyone.
// apple-touch-icon.png is desk/icon.svg at 180 px without the rounded corners, which the phone cuts itself.
import fs from 'node:fs';

export const ICON_LINKS =
  '<link rel="icon" href="/icon.svg" type="image/svg+xml"><link rel="apple-touch-icon" href="/apple-touch-icon.png"><meta name="apple-mobile-web-app-title" content="Hetu">';

const PNG = ['apple-touch-icon.png', 'image/png'];
// The -precomposed name is one iPhones also try by themselves.
const ICONS = {
  '/icon.svg': ['icon.svg', 'image/svg+xml'],
  '/apple-touch-icon.png': PNG,
  '/apple-touch-icon-precomposed.png': PNG,
};

/** Answers a request for an icon. False when it's for something else. */
export function sendIcon(req, res, p) {
  if (!Object.hasOwn(ICONS, p) || !['GET', 'HEAD'].includes(req.method)) return false;
  const [file, type] = ICONS[p],
    body = fs.readFileSync(new URL(`../../desk/${file}`, import.meta.url));
  res.writeHead(200, {
    'Content-Type': type,
    'Content-Length': body.length,
    'Cache-Control': 'public, max-age=86400',
    'X-Content-Type-Options': 'nosniff',
  });
  res.end(body);
  return true;
}
