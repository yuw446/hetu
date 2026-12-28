// Invite codes (src/people/codes.js): where a friend uses one, and Fran's pages to make, show and cancel them.
import { CONFIRM_CSP, Http, readBody, html, redirect, NEXT } from '../system/web.js';
import { deskVersion } from '../system/desk-files.js';

export function makeJoining(hetu) {
  const { auth, confirm, letsIn, trail, ipOf } = hetu;
  const script = (name) => `/desk/v/${deskVersion()}/settings/${name}.js`;
  const HEAD = { 'Content-Security-Policy': CONFIRM_CSP, 'Referrer-Policy': 'same-origin' };
  const join = (res, status, more) => html(res, status, auth.byCode.pages.join(script('join'), more), HEAD);
  return async (req, res, url, p) => {
    if (p === '/join' && req.method === 'GET') return join(res, 200);
    if (p === '/join/already' && req.method === 'GET') return html(res, 200, auth.byCode.pages.already(), HEAD);
    if (p === '/join' && req.method === 'POST') {
      const b = (await readBody(req)) || {},
        said = String(b.code ?? '').slice(0, 40),
        hit = auth.byCode.codes.find(said, ipOf(req));
      if (!hit.ok) {
        trail.refused('code', { ip: ipOf(req) });
        return join(res, hit.status, { said, why: hit.why });
      }
      if (b.go !== '1') return html(res, 200, auth.byCode.pages.invited(said, hit, hit.straight), HEAD);
      const out = auth.login('/', req, '', '', hit.id);
      return out.page
        ? html(res, out.status, out.page, { 'Set-Cookie': out.cookies })
        : redirect(res, out.redirect, out.cookies);
    }
    if (!/^\/codes(\/|$)/.test(p)) return NEXT;
    const me = auth.sessionEmail(req);
    if (!me) return redirect(res, `/login?rd=${encodeURIComponent('/account')}`);
    if (!auth.isOwner(me)) throw new Http(404, 'Not found');
    const says = (status, text) =>
      html(
        res,
        status,
        auth.page(
          'Invite code',
          `<h1>Invite code</h1><p>${text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)}</p><p><a href="/account">Back</a></p>`,
        ),
      );

    if (p === '/codes' && req.method === 'POST') {
      const b = (await readBody(req)) || {},
        fields = {
          apps: Object.keys(b)
            .filter((k) => k.startsWith('app_') && b[k] === '1')
            .map((k) => k.slice(4))
            .join(','),
          most: String(b.most ?? ''),
          lasts: String(b.lasts ?? ''),
        },
        ok = auth.byCode.codes.read(me, fields);
      if (!ok.ok) return says(400, ok.why);
      return confirm(req, res, { route: '/codes', step: 'invite', fields, says: auth.byCode.says('/codes', fields) });
    }
    if (p === '/codes/answer' && req.method === 'POST') {
      const b = (await readBody(req)) || {},
        x = auth.byCode.codes.waiting(me, b.id);
      if (!x) return says(404, 'That isn’t waiting any more.');
      if (b.yes !== '1') {
        auth.byCode.codes.answer(me, x.id, false);
        trail.tell({ do: 'not-let-in', who: me, whom: x.email, app: x.apps.join(','), code: x.code }, 'grant');
        return redirect(res, `/codes/${x.code}`);
      }
      const fields = { id: x.id, email: x.email, app: x.apps.join(','), code: x.code };
      return confirm(req, res, { route: p, step: 'invite', fields, says: auth.byCode.says(p, fields) });
    }
    if (p === '/codes/show' && req.method === 'POST') {
      const id = String(((await readBody(req)) || {}).id ?? '');
      if (!auth.byCode.codes.get(me, id)?.on) return says(404, 'That code doesn’t work any more.');
      const fields = { id };
      return confirm(req, res, { route: p, step: 'invite', fields, says: auth.byCode.says(p, fields) });
    }
    if (p === '/codes/cutoff' && req.method === 'POST') {
      const c = auth.byCode.codes.get(me, String(((await readBody(req)) || {}).id ?? ''));
      if (!c) return says(404, 'There’s no such code any more.');
      const lost = [];
      for (const x of c.people.filter((x) => x.state === 'in'))
        if (auth.maySignIn(x.email)) {
          await letsIn(req, '/cutoff', { email: x.email, app: '' });
          lost.push(x.email);
        }
      return says(200, lost.length ? `Cut off ${lost.join(', ')}.` : 'Nobody who came by that code is in any more.');
    }
    // Cancelling never waits for a check, as with cutting off.
    if (p === '/codes/end' && req.method === 'POST') {
      const id = String(((await readBody(req)) || {}).id ?? '');
      if (!auth.byCode.codes.end(me, id)) return says(404, 'There’s no such code any more.');
      trail.tell({ do: 'code-cancelled', who: me, code: id }, 'grant');
      return redirect(res, `/codes/${id}`);
    }
    const one = /^\/codes\/([\w-]{24})$/.exec(p),
      c = one && req.method === 'GET' && auth.byCode.codes.get(me, one[1]);
    return c
      ? html(res, 200, auth.byCode.pages.show(c, script('code-page')), HEAD)
      : says(404, 'There’s no such code any more.');
  };
}
