// The shelf (../shelf/packs.js): its pages, and the files of its packs. Open to anyone, once SHELF=1. It only ever answers a GET, keeps nothing, and sends no cookie.
import fs from 'node:fs';
import { packPage, shelfPage, SHELF_CSP } from '../shelf/shelf-page.js';
import { deskVersion } from '../system/desk-files.js';
import { html, json, redirect, zip, Http, NEXT } from '../system/web.js';

const PICTURES = new URL('../shelf/packs/', import.meta.url);
const HOUR = 'public, max-age=3600'; // no longer: a release that's taken off has to be gone
/** Of the files and the list, which any Hetu's page may fetch. They're the same for everyone. */
const OPEN_TO_ALL = { 'Access-Control-Allow-Origin': '*', 'X-Content-Type-Options': 'nosniff' };
const SEALED = { 'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'; sandbox" };

export function makeShelfPages(hetu) {
  const { auth, desk, packs, terms } = hetu;
  return async (req, res, url, p) => {
    if (!packs || !desk || (p !== '/shelf' && !p.startsWith('/shelf/'))) return NEXT;
    if (!['GET', 'HEAD'].includes(req.method)) throw new Http(405, 'The shelf can only be looked at.');
    if (p === '/shelf/') return redirect(res, '/shelf');
    /** Something that's the same for everyone, gzipped for whoever takes it. */
    const send = async (type, body, headers) => {
      const small = body.length > 2000 && /\bgzip\b/.test(String(req.headers['accept-encoding'] || ''));
      const sent = small ? await zip(body) : Buffer.from(body);
      res.writeHead(200, {
        'Content-Type': type,
        'Content-Length': sent.length,
        Vary: 'Accept-Encoding',
        ...(small ? { 'Content-Encoding': 'gzip' } : {}),
        ...headers,
      });
      res.end(req.method === 'HEAD' ? '' : sent);
    };
    if (p === '/shelf/list.json') return json(res, 200, packs.list(), { ...OPEN_TO_ALL, 'Cache-Control': 'no-cache' });
    const picture = /^\/shelf\/pictures\/([a-z]{1,20}(?:-light|-dark)?\.webp)$/.exec(p)?.[1];
    if (picture) {
      const file = new URL(picture, PICTURES);
      if (!fs.existsSync(file)) throw new Http(404, 'Not found');
      const body = fs.readFileSync(file);
      res.writeHead(200, {
        'Content-Type': 'image/webp',
        'Content-Length': body.length,
        'Cache-Control': HOUR,
        'X-Content-Type-Options': 'nosniff',
      });
      return void res.end(req.method === 'HEAD' ? '' : body);
    }
    const file = packs.fileAt(p);
    if (file)
      return send('application/json; charset=utf-8', file.text, {
        ...OPEN_TO_ALL,
        ...SEALED,
        'Cache-Control': HOUR,
        'Content-Disposition': `attachment; filename="${p.split('/')[2]}-${file.n}.hetu.json"`,
      });
    const [, key, n] = /^\/shelf\/([a-z]{1,20})(?:\/code-(\d{1,3})\.txt)?$/.exec(p) || [],
      x = key && packs.one(key),
      code = n && x?.now.code[Number(n) - 1];
    if (code)
      return send('text/plain; charset=utf-8', code.text, {
        ...SEALED,
        'X-Content-Type-Options': 'nosniff',
        'Cache-Control': HOUR,
      });
    if (p !== '/shelf' && (!x || n)) throw new Http(404, 'That isn’t on the shelf.');
    const o = { signed: !!auth.sessionEmail(req), base: `/desk/v/${deskVersion()}/`, links: !!terms?.ready };
    return html(res, 200, x ? packPage(x, o) : shelfPage(packs.all(), o), {
      'Content-Security-Policy': SHELF_CSP,
      'Referrer-Policy': 'same-origin',
      'X-Content-Type-Options': 'nosniff',
    });
  };
}
