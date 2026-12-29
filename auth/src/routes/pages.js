// The desk’s own page and files, and the sealed pages in its cards.
import { headersOf } from '../custom/made.js';
import { DRAW_HEADERS } from '../custom/components.js';
import { TRYOUT } from '../custom/tryout.js';
import { SITES_HEADERS } from '../cards/site.js';
import { PREVIEWS, inWindow } from '../cards/site-preview.js';
import { viewerAt, viewerPage } from '../cards/viewers.js';
import { RUN_PAGE, RUN_PATH, RUN_HEADERS } from '../custom/code-run.js';
import { OURS } from '../boards/ours.js';
import { makeShown, SHOWN } from '../boards/shown.js';
import { packLink, readLink } from '../../desk/shared/links.js';
import { openPage, openCsp } from '../system/open.js';
import { makeMacPage, FILE as MAC_FILE, MAC } from '../system/mac-page.js';
import { chatsFor } from '../agents/work-agent.js';
import { zip, Http, html, noDev, redirect, NEXT } from '../system/web.js';
import {
  DESK_FILES,
  deskPage,
  SEEING,
  SEEING_FILES,
  packedFile,
  PD,
  PD_FILES,
  MEANING,
  MEANING_FILES,
  WRITER,
  deskVersion,
  deskModules,
  deskFile,
} from '../system/desk-files.js';

/** Where the code this Hetu runs can be got (SOURCE_URL), or '': only a plain https address. */
export const sourceOf = (url) => (/^https:\/\/[\w.-]+(:\d+)?(\/[\w./~%@+-]*)?$/.test(url || '') ? url : '');

/** Where they go after agreeing: to the desk, with the pack they came for if there's one (desk/shared/links.js). Nothing else of the address goes along. */
function packIn(url) {
  const x = readLink(`/${url.search}`, url.origin);
  return x?.pack ? packLink(x, '') : '/';
}

export function makePagesOfDesk(hetu) {
  const { auth, components, desk, home, made, repos, site, tryouts, terms, devMode, atDesk, spaceOf, agreeing } = hetu,
    { packs, shelf, ipOf } = hetu,
    source = sourceOf(terms?.source),
    foot = [
      ...(terms?.ready
        ? [
            ['/privacy', 'Privacy notice'],
            ['/terms', 'User agreement'],
          ]
        : []),
      ...(source ? [['/source', 'Source code']] : []),
    ],
    mac = desk && makeMacPage({ page: auth.page });
  const visitors = async () => makeShown(packs ? { ours: [...OURS.filter((x) => x.start), ...packs.toPlay()] } : {});
  // The boards that visitors get, made when the first one comes. Without them the open board is still there.
  let shown = null;
  const shownNow = () =>
    (shown ||= visitors().catch((e) => {
      console.error('The boards for visitors couldn’t be made:', e);
      return { script: '', files: new Map() };
    }));
  return async (req, res, url, p) => {
    // Signed in, / is the desk; the list of apps, invitations and connections moved to /account.
    if (p === '/' && req.method === 'GET') {
      const email = desk && atDesk(req),
        work = auth.profiles.inside(req);
      if (terms?.needs(work ? work.person : email)) return redirect(res, agreeing(email, packIn(url)));
      if (email)
        return deskPage(res, work ? [] : auth.appsFor(email, { dev: devMode(email) && !noDev(req) }), auth.baseOrigin, {
          ...(home ? { first: 'boards/home.js' } : {}),
          scheme: desk.settings(email).scheme,
          apart: auth.apart?.forDesk(req),
          shelf: home || work || !shelf ? '' : new URL(shelf).origin,
        });
      const kept = auth.keptPage(req); // in Work, and there's none here any more
      if (kept) return html(res, kept.status, kept.page);
      return html(
        res,
        200,
        desk
          ? openPage(`/desk/v/${deskVersion()}/`, deskModules(['boards/local.js', 'boards/hero.js']), {
              links: !!terms?.ready,
              source,
              shown: (await shownNow()).script,
              mac: mac.ready() ? MAC : '',
            })
          : auth.home(req, { links: foot }),
        desk
          ? {
              'Content-Security-Policy': openCsp(auth.baseOrigin),
              'Referrer-Policy': 'same-origin',
              'X-Content-Type-Options': 'nosniff',
            }
          : {},
      );
    }
    // Hetu's licence (AGPL, in the public copy) asks that whoever uses it over the net can get the code it runs.
    if (p === '/source' && source && req.method === 'GET') return redirect(res, source);
    if ((p === MAC || p === MAC_FILE) && req.method === 'GET') {
      if (!mac?.ready()) throw new Http(404, 'Not found');
      const no = p === MAC ? { status: 200, page: mac.show() } : mac.send(ipOf(req), res);
      return no ? html(res, no.status, no.page) : undefined;
    }
    if (p === '/account' && req.method === 'GET') {
      const email = auth.sessionEmail(req),
        kept = auth.keptPage(req);
      if (kept) return html(res, kept.status, kept.page);
      return terms?.needs(email)
        ? redirect(res, agreeing(email, '/account'))
        : html(res, 200, auth.home(req, { links: foot }));
    }
    if (desk && DESK_FILES[p] && req.method === 'GET') return deskFile(req, res, p);
    if (desk && p.startsWith(SEEING) && Object.hasOwn(SEEING_FILES, p.slice(SEEING.length)) && req.method === 'GET')
      return packedFile(req, res, 'seeing', p.slice(SEEING.length), SEEING_FILES[p.slice(SEEING.length)]);
    if (desk && p.startsWith(MEANING) && Object.hasOwn(MEANING_FILES, p.slice(MEANING.length)) && req.method === 'GET')
      return packedFile(req, res, 'meaning', p.slice(MEANING.length), MEANING_FILES[p.slice(MEANING.length)]);
    if (desk && p.startsWith(SHOWN) && req.method === 'GET') {
      const file = (await shownNow()).files.get(p);
      if (!file) throw new Http(404, 'Not found');
      if (!/\bgzip\b/.test(String(req.headers['accept-encoding'] || '')))
        throw new Http(406, 'This is only sent gzipped');
      res.writeHead(200, {
        ...file.headers,
        // Asked for by a page from before a release, it's another one than its address says.
        ...(url.search === file.search ? {} : { 'Cache-Control': 'no-store' }),
        'Content-Encoding': 'gzip',
        'Content-Length': file.body.length,
      });
      return res.end(file.body);
    }
    const viewer = desk && req.method === 'GET' && viewerAt(p);
    if (viewer?.script) return packedFile(req, res, 'viewers', `${viewer.name}.js`, 'text/javascript');
    if (viewer) {
      const page = viewerPage(viewer.name, auth.baseOrigin);
      res.writeHead(200, page.headers);
      return res.end(page.body);
    }
    if (desk && p === WRITER && req.method === 'GET')
      return packedFile(req, res, 'writer', 'engine.js', 'text/javascript');
    if (desk && p.startsWith(PD) && Object.hasOwn(PD_FILES, p.slice(PD.length)) && req.method === 'GET')
      return packedFile(req, res, 'pd', p.slice(PD.length), PD_FILES[p.slice(PD.length)]);
    if (repos && p === RUN_PATH && req.method === 'GET') {
      if (!auth.isOwner(atDesk(req))) throw new Http(404, 'Not found');
      res.writeHead(200, RUN_HEADERS);
      return res.end(RUN_PAGE);
    }
    // A custom card's page: its own, sealed one (made.js). Only for the person whose card it is.
    const frame = /^\/desk\/made\/([a-z0-9]{6,40})\/(\d{1,6})$/.exec(p);
    if (made && frame && req.method === 'GET') {
      const there = auth.apart?.at(req), // at an address of performance mode, which knows no program's pass
        email = there ? spaceOf(req) : atDesk(req),
        tried = Number(frame[2]) === 0,
        body = email && (tried ? await made.draftPage(email, frame[1]) : await made.page(email, frame[1], frame[2]));
      if (!body) throw new Http(email ? 404 : 401, 'That card can’t be opened.');
      const own = there ? auth.apart.headers(headersOf(body)) : headersOf(body),
        headers = tried ? { ...own, 'Cache-Control': 'no-store' } : own; // code being tried changes at the same address
      // Libraries make it large, so it goes compressed, off the main thread.
      if (!/\bgzip\b/.test(String(req.headers['accept-encoding'] || ''))) {
        res.writeHead(200, headers);
        return res.end(body);
      }
      const small = await zip(body, { level: 4 });
      res.writeHead(200, { ...headers, 'Content-Encoding': 'gzip', Vary: 'Accept-Encoding' });
      return res.end(small);
    }
    // Hetu's own code for a card somebody made theirs, or the two joined, only to look at (joining.js). As sealed as the card itself.
    const beside = /^\/desk\/made\/([a-z0-9]{6,40})\/beside\/([0-9a-f]{16})$/.exec(p);
    if (made && beside && req.method === 'GET') {
      const email = auth.profiles.inside(req) ? null : auth.sessionEmail(req),
        body = email && (await made.own.page(email, beside[1], beside[2]));
      if (!body) throw new Http(email ? 404 : 401, 'That card can’t be opened.');
      res.writeHead(200, { ...headersOf(body), 'Cache-Control': 'no-store' });
      return res.end(body);
    }
    // A website before it goes online (site-preview.js), in the window for websites: only in a frame there, and only for the owner who made it.
    // Not with a program's pass: nothing can be published there either.
    if (site && p.startsWith(PREVIEWS) && req.method === 'GET') {
      const email = auth.profiles.inside(req) ? null : auth.sessionEmail(req),
        framed =
          (req.headers['sec-fetch-dest'] || 'iframe') === 'iframe' &&
          (req.headers['sec-fetch-site'] || 'same-origin') === 'same-origin',
        page =
          email && framed && auth.isOwner(email) ? await site.previews.mine(email, p.slice(PREVIEWS.length)) : null;
      if (!page) throw new Http(email ? 404 : 401, 'This preview is over.');
      res.writeHead(200, inWindow(SITES_HEADERS));
      return res.end(page);
    }
    // The page a chart of their own runs in, while it's in use (components.js).
    const drawn = /^\/desk\/made\/draws\/([0-9a-f]{16})$/.exec(p);
    if (components && drawn && req.method === 'GET') {
      const email = auth.sessionEmail(req),
        body = email && !auth.profiles.inside(req) && components.page(email, drawn[1]);
      if (!body) throw new Http(email ? 404 : 401, 'That chart isn’t in use.');
      res.writeHead(200, { ...DRAW_HEADERS, 'Cache-Control': 'no-store' });
      return res.end(body);
    }
    // A card that an agent tests (tryout.js), sealed the same, for the page that took the test.
    const tested = TRYOUT.exec(p);
    if (tryouts && tested && req.method === 'GET') {
      const email = atDesk(req),
        body = email && chatsFor(auth)(email) && tryouts.page(email, tested[1], Number(tested[2] || 0));
      if (!body) throw new Http(email ? 404 : 401, 'That test is over.');
      res.writeHead(200, { ...headersOf(body), 'Cache-Control': 'no-store' });
      return res.end(body);
    }
    const held = /^\/desk\/v\/([0-9a-f]{12})\/((?:[a-z]+\/)?[\w.-]+)$/.exec(p);
    if (desk && held && DESK_FILES[`/desk/${held[2]}`] && req.method === 'GET')
      return deskFile(req, res, `/desk/${held[2]}`, held[1]);
    return NEXT;
  };
}
