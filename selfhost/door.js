// Signing in to a Hetu at home (home.sh), where there's no Google client. The sign-in (auth/) asks this small program what it otherwise asks
// Google: who is it? The answer is always the owner, and only for a browser that brings a code which the owner's own terminal has just shown.
// A code works once, for 15 minutes, and a new one ends the one before. Only settings.js starts it, and only for an address on this computer.
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';

export const LASTS = 15 * 60_000;
const LETTERS = 'abcdefghijkmnpqrstuvwxyz23456789', // none that look alike
  LENGTH = 24; // 120 bits, so guessing is no way in
const hash = (s) => crypto.createHash('sha256').update(String(s)).digest('hex');
const same = (a, b) => crypto.timingSafeEqual(Buffer.from(hash(a)), Buffer.from(hash(b)));
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const typed = (s) =>
  String(s || '')
    .toLowerCase()
    .replace(/[\s-]/g, '');

/** A new code, kept in file only as its hash. The one before ends. */
export function newCode(file, now = Date.now()) {
  const code = Array.from({ length: LENGTH }, () => LETTERS[crypto.randomInt(LETTERS.length)]).join('');
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  fs.writeFileSync(`${file}.new`, JSON.stringify({ hash: hash(code), until: now + LASTS }), { mode: 0o600 });
  fs.renameSync(`${file}.new`, file);
  return code;
}

/** Whether this is the code there is. If so it's used up. A wrong one leaves the right one as it was. */
export function useCode(file, code, now = Date.now()) {
  let kept;
  try {
    kept = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return false;
  }
  if (!(kept.until > now) || !same(kept.hash, hash(typed(code)))) return false;
  try {
    fs.unlinkSync(file); // only one can do this
    return true;
  } catch {
    return false;
  }
}

const KEEP = 'hetu-door';
// The link carries the code behind a #, which no server or log gets. It's kept in this tab for the moment the sign-in takes to come back here.
const FROM_LINK = `sessionStorage.setItem('${KEEP}', location.hash.slice(1)); location.replace('/login');`;
const FILL_IN = `const c = sessionStorage.getItem('${KEEP}'); sessionStorage.removeItem('${KEEP}');
if (c) { const f = document.querySelector('form'); f.code.value = c; f.submit(); }`;
const allow = (script) => `'sha256-${crypto.createHash('sha256').update(script).digest('base64')}'`;
const STYLE = `
  :root { color-scheme: light dark; --bg: #fbfaf8; --fg: #16150f; --dim: #6b6a62; --line: #16150f33; --bad: #a3341f; --dot: #16150f24; }
  @media (prefers-color-scheme: dark) { :root { --bg: #12110e; --fg: #ecebe4; --dim: #a09e94; --line: #ecebe440; --bad: #f0917d; --dot: #ecebe41f; } }
  * { box-sizing: border-box; margin: 0; }
  body { min-height: 100vh; min-height: 100dvh; display: grid; grid-template-columns: minmax(0, 26rem); place-content: center; padding: 24px; background: var(--bg) radial-gradient(var(--dot) 1px, transparent 1.5px) center / 24px 24px; color: var(--fg); font: 16px/1.5 Inter, system-ui, sans-serif; }
  main { background: var(--bg); box-shadow: 0 0 16px 16px var(--bg); }
  h1 { font-size: 2.25rem; line-height: 1.1; letter-spacing: -0.02em; font-weight: 650; }
  p { margin-top: 1rem; color: var(--dim); }
  p.bad { color: var(--bad); }
  form { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 1.5rem; }
  input, button { font: inherit; height: 44px; border-radius: 8px; border: 1px solid var(--line); }
  input { flex: 1 1 10rem; min-width: 0; padding: 0 12px; background: transparent; color: inherit; }
  button { flex: 0 1 auto; padding: 0 20px; background: var(--fg); color: var(--bg); border-color: var(--fg); font-weight: 600; cursor: pointer; }
  :focus-visible { outline: 2px solid var(--fg); outline-offset: 2px; }
  code { font: 0.9em ui-monospace, Menlo, monospace; color: var(--fg); white-space: nowrap; }`;

/**
 * The program itself. base: Hetu's address. owner: who it says it is. id, secret: what the sign-in shows it, made at each start.
 * nginx passes on only /door/, so /token is there for the sign-in alone.
 */
export function makeDoor({ base, owner, id, secret, file, now = Date.now }) {
  const BACK = `${base}/auth/google/callback`,
    given = new Map(); // what a browser takes back to the sign-in: until when it's good
  const send = (res, status, title, body, script = '') => {
    res.writeHead(status, {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store',
      'Referrer-Policy': 'same-origin',
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': `default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'${script ? `; script-src ${allow(script)}` : ''}`,
    });
    res.end(`<!doctype html>
<html lang="en">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title>
<style>${STYLE}</style>
<main>${body}</main>${script ? `<script>${script}</script>` : ''}
</html>
`);
  };
  const ask = (res, state, wrong = false) =>
    send(
      res,
      wrong ? 400 : 200,
      'Open Hetu',
      `<h1>Open Hetu</h1>
<p>Paste the code from your terminal.</p>
<form method="post" action="/door/in"><input type="hidden" name="state" value="${esc(state)}"><input name="code" required autofocus autocomplete="off" autocapitalize="off" spellcheck="false" aria-label="Code"${wrong ? ' aria-invalid="true" aria-describedby="wrong"' : ''}><button>Open</button></form>
${wrong ? '<p class="bad" id="wrong" role="alert">That code doesn’t work. Each one works once, for 15 minutes.</p>' : ''}
<p>For a new code, run <code>sh home.sh</code> again in Hetu’s <code>selfhost</code> folder.</p>`,
      wrong ? '' : FILL_IN,
    );
  const read = async (req) => {
    let s = '';
    for await (const part of req) if ((s += part).length > 8192) throw new Error('too long');
    return new URLSearchParams(s);
  };
  const json = (res, status, body) => {
    res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify(body));
  };

  async function answer(req, res) {
    const url = new URL(req.url, 'http://door'),
      at = `${req.method} ${url.pathname}`;
    if (at === 'GET /door/') return send(res, 200, 'Opening Hetu', '<h1>Opening Hetu</h1>', FROM_LINK);
    if (at === 'GET /door/in') {
      const q = url.searchParams;
      if (q.get('client_id') !== id || q.get('redirect_uri') !== BACK || !/^[0-9a-f]{32}$/.test(q.get('state') || ''))
        return send(res, 400, 'Open Hetu', '<h1>Start again</h1><p><a href="/login">Sign in</a></p>');
      return ask(res, q.get('state'));
    }
    if (at === 'POST /door/in') {
      if (req.headers.origin !== base) return send(res, 403, 'Open Hetu', '<h1>Start again</h1>');
      const f = await read(req),
        state = f.get('state') || '';
      if (!/^[0-9a-f]{32}$/.test(state)) return send(res, 400, 'Open Hetu', '<h1>Start again</h1>');
      if (!useCode(file, f.get('code'), now())) return ask(res, state, true);
      const code = crypto.randomBytes(24).toString('hex');
      given.clear();
      given.set(code, now() + 60_000);
      res.writeHead(303, {
        Location: `${BACK}?${new URLSearchParams({ state, code })}`,
        'Cache-Control': 'no-store',
      });
      return res.end();
    }
    if (at === 'POST /token') {
      const f = await read(req),
        until = given.get(f.get('code'));
      if (!same(f.get('client_secret') || '', secret) || f.get('client_id') !== id || f.get('redirect_uri') !== BACK)
        return json(res, 401, { error: 'invalid_client' });
      given.delete(f.get('code'));
      if (!(until > now())) return json(res, 400, { error: 'invalid_grant' });
      const part = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
      return json(res, 200, {
        // Unsigned: the sign-in reads it only out of this answer, over the container's own loopback, as it does Google's over https.
        id_token: `${part({ alg: 'none' })}.${part({
          iss: 'https://accounts.google.com', // the one name the sign-in takes this answer under
          aud: id,
          email: owner,
          email_verified: true,
          exp: Math.floor(now() / 1000) + 60,
        })}.`,
      });
    }
    return json(res, 404, { error: 'not found' });
  }
  return http.createServer((req, res) =>
    answer(req, res).catch(() => (res.headersSent ? res.end() : json(res, 400, { error: 'bad request' }))),
  );
}
