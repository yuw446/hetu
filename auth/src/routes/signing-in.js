// Signing in and out, letting apps and people in, the pages about it, and the yeses that wait for a check.
import { BACK as APPS_BACK, CLIENT as APPS_CLIENT } from '../agents/app-signin.js';
import { BACK as GMAIL_BACK } from '../cards/gmail.js';
import { endGone } from '../agents/endings.js';
import { CONFIRM_CSP, Http, readBody, readRaw, json, html, redirect, foreignPost, NEXT } from '../system/web.js';
import { deskVersion } from '../system/desk-files.js';

export function makeSigningIn(hetu) {
  const {
    auth,
    apps,
    asks,
    browsers,
    gmail,
    sent,
    shots,
    trail,
    trust,
    terms,
    doors,
    drawn,
    confirm,
    LETTING,
    saysOf,
    askedOf,
    letting,
    agreeing,
    ipOf,
  } = hetu;
  return async (req, res, url, p) => {
    if (p === '/.well-known/oauth-authorization-server' || p === '/.well-known/openid-configuration')
      return json(res, 200, auth.serverMeta(), { 'Access-Control-Allow-Origin': '*' });
    if (p === '/.well-known/jwks.json')
      return json(res, 200, auth.jwks(), {
        'Access-Control-Allow-Origin': '*',
        'Cache-Control': 'public, max-age=300',
      });
    if (p === '/oauth/register' && req.method === 'POST') return json(res, 201, auth.register(await readBody(req)));
    if (p === '/oauth/token' && req.method === 'POST')
      return json(res, 200, auth.tokenGrant((await readBody(req)) || {}, req), { Pragma: 'no-cache' });
    if (p === '/oauth/authorize' && (req.method === 'GET' || req.method === 'POST')) {
      const params = req.method === 'POST' ? (await readBody(req)) || {} : Object.fromEntries(url.searchParams);
      const out = auth.authorize(req, params, req.method);
      if (out.confirm) return confirm(req, res, { route: '/oauth/authorize', ...out.confirm });
      return out.page ? html(res, out.status, out.page) : redirect(res, out.redirect, out.cookies || []);
    }

    // A program on someone's own computer asks for a pass to their desk (rooms.js): the page that says so, the code for the pass, and signing out there.
    if (p === '/app/allow' && ['GET', 'POST'].includes(req.method)) {
      const out = auth.appAllow(
        req,
        req.method === 'POST' ? (await readBody(req)) || {} : Object.fromEntries(url.searchParams),
        req.method,
      );
      if (out.confirm) return confirm(req, res, { route: p, ...out.confirm });
      return out.page
        ? html(res, out.status, out.page, { 'Content-Security-Policy': CONFIRM_CSP, 'Referrer-Policy': 'same-origin' })
        : redirect(res, out.redirect, out.cookies || []);
    }
    if (p === '/app/pass' && req.method === 'POST') {
      const { status, ...rest } = auth.rooms.trade((await readBody(req)) || {}, ipOf(req));
      return json(res, status, rest);
    }
    if (p === '/app/out' && req.method === 'POST') {
      const { status, ...rest } = auth.rooms.signOut(((await readBody(req)) || {}).pass);
      return json(res, status, rest);
    }

    if (p === '/login' && req.method === 'GET') {
      const g = url.searchParams,
        out = auth.login(g.get('rd'), req, g.get('check') || '', g.get('of') || '');
      return redirect(res, out.email ? agreeing(out.email, out.redirect) : out.redirect, out.cookies);
    }
    // Where a sign-in window that the desk opened ends: it tells the desk, and closes (desk/settings/back.js).
    if (p === '/signed-in' && req.method === 'GET')
      return html(
        res,
        200,
        auth.page(
          'Signed in',
          `<h1>You’re signed in</h1><p>Hetu goes on where you were. You can close this window.</p><script type="module" src="/desk/v/${deskVersion()}/settings/signed-in.js"></script>`,
        ),
        { 'Content-Security-Policy': CONFIRM_CSP },
      );
    if (p === '/auth/google/callback') {
      const out = await auth.googleBack(req, url);
      return out.page
        ? html(res, out.status, out.page, { 'Set-Cookie': out.cookies })
        : redirect(res, agreeing(out.email, out.redirect), out.cookies);
    }
    // The privacy notice and the user agreement, for anyone, and the page that asks someone new to agree.
    if (terms?.ready && p === '/privacy' && req.method === 'GET') return html(res, 200, terms.textPage('privacy'));
    if (terms?.ready && p === '/terms' && req.method === 'GET') return html(res, 200, terms.textPage('agreement'));
    if (terms?.ready && p === '/agree' && ['GET', 'POST'].includes(req.method)) {
      const f = req.method === 'POST' ? (await readBody(req)) || {} : {},
        rd = auth.safeReturn(req.method === 'POST' ? f.rd : url.searchParams.get('rd')),
        email = auth.anySession(req)?.email;
      if (!email) return redirect(res, `/login?rd=${encodeURIComponent(rd)}`);
      if (req.method === 'POST') terms.agree(email, f.version); // of an older version: they're asked again, below
      return terms.needs(email) ? html(res, 200, terms.askPage(email, rd)) : redirect(res, rd);
    }
    // How Hetu introduces itself where people sign in to a connected app, and the way back from there (app-signin.js). It has to be the browser that began it.
    if (p === APPS_CLIENT && req.method === 'GET' && apps) return json(res, 200, apps.card());
    if (p === APPS_BACK && req.method === 'GET' && apps) {
      const s = auth.sessionOf(req),
        go = async () => {
          const problem = await apps.finish(s?.email, s?.id, url.searchParams);
          return { status: problem ? 400 : 200, problem };
        };
      const { problem } =
        s && (await apps.began(s.email, s.id, url.searchParams))
          ? await trail.around({ do: 'app-connected', who: s.email }, go, { kind: 'grant' })
          : await go();
      return problem
        ? html(
            res,
            400,
            auth.page(
              'Connected apps',
              `<h1>The app isn’t connected</h1><p>${problem.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)}</p><p><a href="/">Back to the desk</a></p>`,
            ),
          )
        : redirect(res, '/?apps');
    }
    // Back from Google, where the owner let Hetu make drafts (gmail.js). It has to be the browser that began it, still signed in.
    if (p === GMAIL_BACK && gmail) {
      const s = auth.sessionOf(req),
        go = async () => {
          const problem = await gmail.finish(s?.email, s?.id, url.searchParams);
          return { status: problem ? 400 : 200, problem };
        };
      const { problem } =
        s && gmail.began(s.email, s.id, url.searchParams)
          ? await trail.around({ do: 'gmail-connected', who: s.email }, go, { kind: 'grant' })
          : await go();
      return problem
        ? html(
            res,
            400,
            auth.page(
              'Gmail',
              `<h1>Gmail isn’t connected</h1><p>${problem}</p><p><a href="/">Back to the desk</a></p>`,
            ),
          )
        : redirect(res, '/');
    }
    if (p === '/logout' && req.method === 'POST') {
      const f = (await readBody(req)) || {},
        email = auth.anySession(req)?.email;
      if (email) {
        trust?.endAll(email);
        shots?.shut(email, undefined, 'signed-out');
        doors.shut(email);
        sent?.shut(email);
        apps?.allOver(email);
        drawn?.ends(email);
        asks?.signedOut(email);
        if (f.everywhere === '1') browsers?.travel?.allOver(email);
      }
      const out = endGone(hetu, email, () => auth.signOut(req, f.everywhere === '1'));
      browsers?.look(); // the pages open on their computer
      return html(
        res,
        200,
        auth.page(
          'Signed out',
          `<h1>Signed out</h1><p>${f.everywhere === '1' ? 'Every Hetu sign-in and Claude connection has ended. Claude’s current access runs out within the hour.' : 'You’re signed out of Hetu in this browser.'}</p><script type="module" src="/desk/v/${deskVersion()}/settings/signed-out.js"></script>`,
        ),
        { 'Set-Cookie': out.cookies, 'Content-Security-Policy': CONFIRM_CSP },
      );
    }
    if (p === '/disconnect' && req.method === 'POST') {
      const app = ((await readBody(req)) || {}).app,
        out = endGone(hetu, auth.sessionEmail(req), () => auth.disconnect(req, app));
      const msg =
        out.status === 200
          ? `Claude is disconnected from ${out.app}. Access it already holds runs out within the hour.`
          : out.status === 401
            ? 'Sign in first.'
            : 'There’s no app by that name.';
      return html(
        res,
        out.status,
        auth.page(
          'Disconnect',
          `<h1>Disconnect</h1><p>${msg.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)}</p><p><a href="/account">Back</a></p>`,
        ),
      );
    }
    // Their yes or no to what an AI asked for (asked.js).
    if (p === '/asked' && req.method === 'POST') {
      const b = (await readBody(req)) || {},
        f = askedOf(req, b.id),
        says = (status, text) =>
          html(res, status, auth.page('Let in', `<h1>${text}</h1><p><a href="/account">Back</a></p>`));
      if (b.again)
        return auth.asked.hear(auth.sessionEmail(req), b.again === 'unknown' ? '' : String(b.again))
          ? says(200, 'It may ask again.')
          : says(404, 'That AI may ask already.');
      if (!f) return says(404, 'That isn’t waiting any more.');
      if (b.yes !== '1') {
        auth.asked.refuse(auth.sessionEmail(req), f.id);
        return says(200, 'Nobody was let in.');
      }
      const c = { route: p, step: 'invite', fields: f };
      return confirm(req, res, { ...c, says: saysOf(c) });
    }
    if (LETTING[p] && req.method === 'POST') {
      const f = (await readBody(req)) || {};
      if (p === '/cutoff' || !auth.sessionEmail(req)) return html(res, ...(await letting(req, p, f))); // cutting off never waits
      const c = {
        route: p,
        step: 'invite',
        fields: {
          email: String(f.email ?? '')
            .trim()
            .toLowerCase(),
          app: String(f.app ?? ''),
          can_invite: f.can_invite === '1' ? '1' : '',
        },
      };
      if (!/^[^\s@]{1,64}@[^\s@]{1,190}$/.test(c.fields.email) || !/^[a-z0-9_-]{0,40}$/i.test(c.fields.app))
        return html(
          res,
          400,
          auth.page(
            LETTING[p][1],
            `<h1>${LETTING[p][1]}</h1><p>That doesn’t look like an email address.</p><p><a href="/account">Back</a></p>`,
          ),
        );
      return confirm(req, res, { ...c, says: saysOf(c) });
    }
    const mailPage = {
      'GET /mail/notice': 'notice',
      'POST /mail/notice': 'notice',
      'POST /mail/notice/send': 'send',
      'POST /mail/invite': 'invite',
      'POST /mail/test': 'test',
    }[`${req.method} ${p}`];
    const mailing = (what, method, f) => {
      const out = auth.mailFrom(req, what, method, f);
      return out.confirm
        ? confirm(req, res, { route: what === 'send' ? '/mail/notice/send' : '/mail/notice', ...out.confirm })
        : out.page
          ? html(res, out.status, out.page)
          : redirect(res, out.redirect, out.cookies);
    };
    if (mailPage && auth.mail)
      return mailing(mailPage, req.method, req.method === 'POST' ? (await readBody(req)) || {} : {});
    // What waited for a check (confirm): the page again, on the way back from Google, and the step itself. It's put through everything it would have been the first time.
    const waits = /^\/confirm\/([\w-]{24})$/.exec(p);
    if (waits && auth.check && ['GET', 'POST'].includes(req.method)) {
      if (req.method === 'POST' && foreignPost(req, auth.baseOrigin))
        throw new Http(403, 'That form has to be sent from Hetu itself.');
      const [, id] = waits,
        f = auth.check.kept(req, id),
        over = () =>
          html(
            res,
            410,
            auth.page(
              'That’s over',
              '<h1>That’s over</h1><p>It waited too long, or it was done already. Start again.</p><p><a href="/account">Back</a></p>',
            ),
          );
      if (!f) return over();
      const step =
          f.route === '/oauth/authorize'
            ? 'connect'
            : f.route === '/app/allow'
              ? 'app'
              : f.route.startsWith('/mail/')
                ? 'notice'
                : 'invite',
        checked = auth.check.holds(req, step, id, req.method === 'GET');
      if (req.method === 'GET' || !checked) {
        const c =
          f.route === '/oauth/authorize'
            ? auth.authorize(req, f.fields, 'GET').confirm
            : f.route === '/app/allow'
              ? auth.appAllow(req, f.fields, 'GET').confirm
              : f.route.startsWith('/mail/')
                ? { says: ['Go on with your notice.'] }
                : { says: saysOf(f) };
        return c ? confirm(req, res, { ...f, ...c, step, passed: !!checked }, id) : over();
      }
      auth.check.drop(id);
      if (step === 'connect') {
        const out = auth.authorize(req, f.fields, 'GET', { passed: checked });
        return out.page ? html(res, out.status, out.page) : redirect(res, out.redirect, out.cookies || []);
      }
      if (step === 'app') {
        const out = auth.appAllow(req, f.fields, 'GET', { passed: checked });
        return out.page
          ? html(res, out.status, out.page, {
              'Content-Security-Policy': CONFIRM_CSP,
              'Referrer-Policy': 'same-origin',
            })
          : redirect(res, out.redirect, out.cookies || []);
      }
      if (step === 'notice')
        return mailing(f.route === '/mail/notice/send' ? 'send' : 'notice', f.fields ? 'POST' : 'GET', f.fields || {});
      return html(
        res,
        ...(await letting(req, f.route, f.fields, { checked, ...(f.fields.conn ? { asked: f.fields.conn } : {}) })),
      );
    }
    // Out of an email. It isn't one of COOKIE_FORMS: it uses no cookie, only the code, and a mail app posts it from elsewhere.
    const stop = /^\/mail\/stop\/([\w-]{24})$/.exec(p);
    if (stop && auth.mail && ['GET', 'POST'].includes(req.method)) {
      const out = auth.mailStop(stop[1], req.method, {
        again: req.method === 'POST' && /^again=1$/.test((await readRaw(req, 4096)).toString('utf8')) ? '1' : '',
      }); // a mail app's own form can be of either kind
      return html(res, out.status, out.page, { 'Referrer-Policy': 'no-referrer' });
    }
    return NEXT;
  };
}
