// The sealed page that reads a PDF or a 3D model for a File card (desk/cards/file.js). Such a file can come from anyone, and the
// library that reads it can have a hole. So the page has no address of its own and no way to Hetu, and may reach nothing but its
// one script; the card hands it the file and hears what's in it over a channel. libs/viewers makes the scripts.
const VERSION = 3; // also VIEWERS in desk/cards/file.js: a browser keeps a script for good, so a changed one needs a new number
export const VIEWERS = `/desk/viewers/${VERSION}/`;
const NAMED = new RegExp(`^${VIEWERS}(model|pdf)(\\.js)?$`);
const STYLE = `html{color-scheme:light}html,body{margin:0;height:100%;background:transparent}body{overflow:auto;touch-action:pan-x pan-y;font:13px/1.45 system-ui,sans-serif}canvas{display:block;width:100%;height:100%}
body:has(>canvas){overflow:hidden;touch-action:none}body>canvas:focus-visible{outline:2px solid Highlight;outline-offset:-2px}main{box-sizing:border-box;padding:12px;display:grid;gap:12px;overscroll-behavior:contain}
.page{background:#fff;color:#555;box-shadow:0 0 0 1px #0002;overflow:hidden}.page.bad{display:grid;place-content:center}`;

/** What's asked for at this address: { name, script }, or null. */
export function viewerAt(path) {
  const m = NAMED.exec(path);
  return m && { name: m[1], script: !!m[2] };
}

/** origin: Hetu's own address, which the rules have to name: to a page without one, 'self' is nobody. */
export function viewerPage(name, origin) {
  const script = `${origin}${VIEWERS}${name}.js`;
  return {
    body: `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>File</title><style>${STYLE}</style><body><script src="${script}"></script></body></html>`,
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
      'X-DNS-Prefetch-Control': 'off',
      // Calls between browsers aren't covered by the policy below. Chromium 152 and later keep this one, which has to name the script;
      // elsewhere the first lines of the script take those calls away (libs/viewers/wire.js).
      'Connection-Allowlist': `("${script}")`,
      // blob: is what the page makes itself: PDF.js's worker, and the pictures in a 3D model.
      'Content-Security-Policy': `sandbox allow-scripts; default-src 'none'; script-src ${script}; worker-src blob:; style-src 'unsafe-inline'; img-src blob: data:; font-src blob: data:; connect-src blob: data:; form-action 'none'; base-uri 'none'; frame-ancestors ${origin}`,
    },
  };
}
