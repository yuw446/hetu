// Connected apps (agents/app-links.js), for the desk's Settings, and Fran's answer to what an agent wants to send to one. Only the owner has them, and no tool reaches these.
import crypto from 'node:crypto';
import { Http, readBody, json, NEXT } from '../../system/web.js';

/** What a check to connect something is for: whichever of these it was asked with, whole. */
const checkOf = (about) =>
  crypto
    .createHash('sha256')
    .update(JSON.stringify(about ?? []))
    .digest('base64url');

export function makeLinked(hetu) {
  const { apps, auth, devMode, live, trail, liveFor, sure } = hetu;
  return async (req, res, url, p, email) => {
    if (!apps || !(p === '/desk/api/linked' || p.startsWith('/desk/api/linked/'))) return NEXT;
    if (!auth.isOwner(email)) throw new Http(404, 'Connected apps are for whoever this Hetu belongs to.');
    const answer = ({ status, ...rest }) => json(res, status, rest);
    if (p === '/desk/api/linked' && req.method === 'GET') {
      const r = await apps.state(email);
      return answer(r.error ? r : { ...r, yolo: apps.yoloUntil(email) });
    }
    const b = req.method === 'GET' ? {} : (await readBody(req)) || {};
    // Yes or no to one use, from the agent's row (desk/agents/app-asks.js).
    if (p === '/desk/api/linked/answer' && req.method === 'POST') {
      if (!liveFor(email)) throw new Http(404, 'No AI can be connected here.');
      const { status, said = '', ...rest } = apps.answer(email, b);
      return json(res, status, status === 200 ? { ...live.state(email), said } : rest);
    }
    // The sessions Fran said yes to, what was changed in the last day, and YOLO mode (desk/agents/app-sessions.js).
    const conn = String((req.method === 'GET' ? url.searchParams.get('conn') : b.conn) ?? '');
    if (p === '/desk/api/linked/changes' && req.method === 'GET') return answer(await apps.changes(email, conn));
    if (p === '/desk/api/linked/end' && req.method === 'POST') {
      const r = await apps.end(email, { conn, app: String(b.app), tool: String(b.tool ?? '') });
      return r.error ? answer(r) : json(res, 200, live.state(email));
    }
    if (p === '/desk/api/linked/yolo' && req.method === 'PUT') {
      const on = b.on === true;
      if (on && !devMode(email)) throw new Http(409, 'YOLO mode is there only while Developer mode is on.');
      const r = await apps.yolo(email, on, on ? sure(req, 'yolo') : {});
      return answer(r.error ? r : { ...r, yolo: apps.yoloUntil(email) });
    }
    // Where to sign in for an app, and adding one that takes a key or nothing. The check is for that address and no other.
    const about = p.endsWith('add')
      ? ['url', b.url]
      : ['again', 'kind', 'url'].map((k) => [k, b[k]]).find(([, v]) => v !== undefined);
    if (['/desk/api/linked/begin', '/desk/api/linked/add'].includes(p) && req.method === 'POST') {
      sure(req, 'link-app', checkOf(about));
      return answer(
        p.endsWith('begin') ? await apps.begin(email, auth.sessionOf(req)?.id, b) : await apps.add(email, b),
      );
    }
    const [, id, what = '', name = ''] =
      /^\/desk\/api\/linked\/(a-[0-9a-f]{16})(?:\/(look|tools|agents|skips)(?:\/([^/]{1,400}))?)?$/.exec(p) || [];
    if (!id) throw new Http(404, 'Not found');
    if (!what && req.method === 'DELETE')
      return answer(
        await trail.around({ do: 'app-disconnect', who: email, app: id }, () => apps.disconnect(email, id), {
          safer: true,
          kind: 'grant',
        }),
      );
    if (what === 'look' && req.method === 'POST') return answer(await apps.again(email, id));
    if (what === 'tools' && name && req.method === 'PUT')
      return answer(await apps.setTool(email, id, decodeURIComponent(name), b));
    if (what === 'tools' && !name && req.method === 'PUT') return answer(await apps.setTools(email, id, b));
    if (what === 'skips' && !name && req.method === 'PUT')
      return answer(await apps.setSkips(email, id, b.on === true, b.on === true ? sure(req, 'skip-app', id) : {}));
    if (what === 'agents' && name && req.method === 'PUT' && typeof b.changes === 'boolean')
      return answer(
        await apps.letChange(email, id, name, b.changes, b.changes ? sure(req, 'let-app-change', `${id}_${name}`) : {}),
      );
    if (what === 'agents' && name && req.method === 'PUT')
      return answer(
        await apps.letIn(email, id, name, b.on === true, b.on === true ? sure(req, 'let-app', `${id}_${name}`) : {}),
      );
    throw new Http(405, 'Not that way.');
  };
}
