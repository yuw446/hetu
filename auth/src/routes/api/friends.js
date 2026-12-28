// Showing cards of a board to friends (friends/shows.js), for its owner's own pages. No tool of an agent's reaches these.
import { Http, NEXT, json, readBody } from '../../system/web.js';

const MOST = 256 * 1024; // of one update: deploy/nginx-hetu.conf lets as much through at this one address

/** What the window asks, with nothing else in it. */
function wants(b) {
  const text = (v, most = 200) => (typeof v === 'string' ? v.slice(0, most) : undefined),
    ids = (v) => (Array.isArray(v) ? v.slice(0, 200).map((x) => String(x).slice(0, 40)) : undefined),
    each = (v, of) =>
      v && typeof v === 'object'
        ? Object.fromEntries(
            Object.entries(v)
              .slice(0, 200)
              .map(([k, x]) => [k.slice(0, 40), of(x)]),
          )
        : undefined;
  const all = {
    board: text(b.board, 40),
    behind: text(b.behind, 40),
    cards: ids(b.cards),
    writes: ids(b.writes),
    saved: each(b.saved, (x) => x === true),
    knew: each(b.knew, (x) => ids(x) || []),
    title: text(b.title),
    by: text(b.by),
    people: Array.isArray(b.people) ? b.people.slice(0, 20).map((x) => String(x).slice(0, 254)) : undefined,
    hours: Number.isInteger(b.hours) ? b.hours : undefined,
    copy: typeof b.copy === 'boolean' ? b.copy : undefined,
    wishes: typeof b.wishes === 'boolean' ? b.wishes : undefined,
    levels:
      b.levels && typeof b.levels === 'object'
        ? Object.fromEntries(
            Object.entries(b.levels)
              .slice(0, 20)
              .filter(([who, x]) => who.length < 255 && (x === 'edit' || x === 'look')),
          )
        : undefined,
    together: typeof b.together === 'boolean' ? b.together : undefined,
    stays: typeof b.stays === 'boolean' ? b.stays : undefined,
    key: typeof b.key === 'boolean' ? b.key : undefined,
    pointers: typeof b.pointers === 'boolean' ? b.pointers : undefined,
  };
  return Object.fromEntries(Object.entries(all).filter(([, v]) => v !== undefined));
}

export function makeFriendsApi(hetu) {
  const { agent, atDesk, auth, desk, friends, visitors, visitorWishes, sure, trail, mayTouch, live } = hetu;
  return async (req, res, url, p, email) => {
    // A request that a friend left (friends/visitor-wishes.js): accepted, declined or done. It may outlast what was shown.
    if (p === '/desk/api/visitor-wishes' && visitorWishes) {
      if (!auth.isOwner(email)) throw new Http(403, 'Not for you.');
      if (req.method !== 'POST') throw new Http(405, 'Not that way.');
      const { status, ...rest } = visitorWishes.press(email, await readBody(req));
      if (status === 200) agent?.look(email);
      return json(res, status, rest);
    }
    if (!p.startsWith('/desk/api/friends')) return NEXT;
    const answer = ({ status, ...rest }) => json(res, status, rest);
    // What friends wrote stays after a show, so what's done with it doesn't ask whether shows are on (friends/visitors.js).
    if (p === '/desk/api/friends/wrote' && req.method === 'POST' && visitors && auth.isOwner(email)) {
      const b = (await readBody(req)) || {},
        id = String(b.piece ?? b.card ?? '');
      if (!/^[A-Za-z0-9-]{1,64}$/.test(id)) throw new Http(400, 'Which one?');
      if (b.do === 'let')
        visitors.answer(email, id); // they pressed “Let it go on” on the card that waits
      else if (b.do === 'saw') visitors.saw(email, id);
      else if (b.do === 'back') {
        mayTouch(desk.locks.piece(email, id));
        const r = await visitors.back(email, id, b.sure === true);
        if (r.note) {
          live?.wrote(email, id);
          friends?.noteSaved(email, id);
        }
        return answer(r);
      } else throw new Http(400, 'Not like that.');
      return answer({ status: 200, wrote: visitors.state(email) });
    }
    // Boards that others share with whoever is signed in here (friends/stays.js): the list, and a way in to one.
    if (p === '/desk/api/friends/shared' && friends?.stays) {
      const me = auth.sessionEmail(req); // the person, never a space or a pass
      if (!me) throw new Http(403, 'Sign in to Hetu first.');
      if (req.method === 'GET') return answer({ status: 200, shared: friends.stays.shared(me) });
      if (req.method !== 'POST') throw new Http(405, 'Not that way.');
      const id = String((await readBody(req, 1024))?.id ?? '').slice(0, 40),
        cookie = String(req.headers.cookie || ''),
        r = friends.stays.enter(me, id, () => auth.sessionEmail({ headers: { cookie } }) === me);
      if (r.link) trail.tell({ do: 'show-opened', show: id, whom: me }, 'door');
      return answer(r);
    }
    if (!friends || !auth.isOwner(email)) throw new Http(404, 'Showing a board to friends isn’t set up here.');
    if (p === '/desk/api/friends' && req.method === 'GET')
      return answer({ status: 200, now: friends.state(email), stays: friends.stays?.list(email) || [] });
    // Where friends point, for the page of theirs that's shown (friends/hands.js).
    if (p === '/desk/api/friends/hands' && req.method === 'GET') {
      const still = () => atDesk(req) === email,
        no = friends.look(email, res, still, () =>
          res.writeHead(200, {
            'Content-Type': 'text/event-stream; charset=utf-8',
            'Cache-Control': 'no-store',
            'X-Accel-Buffering': 'no',
            'X-Content-Type-Options': 'nosniff',
          }),
        );
      return no && answer(no);
    }
    if (req.method !== 'POST') throw new Http(405, 'Not that way.');
    if (p === '/desk/api/friends/live') return answer(friends.say(email, await readBody(req, MOST)));
    const b = (await readBody(req)) || {};
    // Their page has a note open to write in, or not any more (friends/writing.js).
    if (p === '/desk/api/friends/pen')
      return answer(
        await friends.pen(email, String(b.piece ?? '').slice(0, 64), ['keep', 'free'].includes(b.do) ? b.do : 'take'),
      );
    // One of the boards that stay shared: end it, take somebody off, look at what they did. None of it allows more.
    if (p === '/desk/api/friends/stay' && friends.stays) {
      const w = wants({ cards: b.cards, writes: b.writes }),
        text = (v, most) => String(v ?? '').slice(0, most);
      if (b.do === 'show') return answer(await friends.stays.show(email, text(b.piece, 64)));
      return answer(
        friends.stays.change(email, text(b.share, 40), {
          ...{ do: text(b.do, 10), person: text(b.person, 254), n: Number.isInteger(b.n) ? b.n : 0 },
          ...{ cards: w.cards, writes: w.writes },
        }),
      );
    }
    if (p === '/desk/api/friends/lead') return answer(friends.lead(email, b.page));
    if (p === '/desk/api/friends/pointers') return answer(friends.pointers(email, b.on === true));
    if (p === '/desk/api/friends/stop') {
      const x = friends.stop(email);
      if (x) trail.tell({ do: 'show-ended', who: email, show: x.id, why: 'stopped' }, 'grant');
      return answer({ status: 200, now: null });
    }
    if (p === '/desk/api/friends/less') {
      const w = wants({ cards: b.cards, writes: b.writes });
      trail.tell(
        {
          do: 'show-less',
          who: email,
          cards: [...(w.cards || []), ...(w.writes || [])],
          count: b.person ? 1 : 0,
          ...(b.key === false ? { link: 'ended' } : {}),
        },
        'grant',
      );
      return answer(
        friends.less(email, {
          wishes: b.wishes !== false,
          ...{ cards: w.cards, writes: w.writes, person: String(b.person || ''), key: b.key !== false },
        }),
      );
    }
    if (p === '/desk/api/friends/back') {
      const who = String(b.person || '').slice(0, 254),
        r = friends.back(email, who, Number.isInteger(b.n) ? b.n : 0);
      if (r.back) trail.tell({ do: 'show-back', who: email, whom: who, count: r.back }, 'grant');
      return answer(r);
    }
    if (p === '/desk/api/friends/link')
      return answer(friends.link(email, String(b.person || '').slice(0, 254), b.key === true));
    const w = wants(b.what || {}),
      cookie = String(req.headers.cookie || ''),
      still = () => auth.sessionEmail({ headers: { cookie } }) === email; // the sign-in it was started with
    if (!w.board) throw new Http(400, 'Which board?');
    if (p === '/desk/api/friends/look') return answer(await friends.offer(email, w));
    if (!w.cards?.length) throw new Http(400, 'Which cards?');
    if (p === '/desk/api/friends/preview') return answer(await friends.preview(email, w, still));
    if (p !== '/desk/api/friends/start') throw new Http(404, 'Not found');
    const stamp = String(b.stamp ?? '');
    if (!/^[0-9a-f]{64}$/.test(stamp)) throw new Http(400, 'Look at what they’ll see first.');
    return answer(
      await trail.around(
        {
          do: 'show-started',
          who: email,
          board: w.board,
          cards: w.cards || [],
          ...(w.writes?.length ? { writes: w.writes } : {}),
          count: w.people?.length || 0,
          hours: w.hours || 0,
          ...(w.together ? { together: true } : {}),
          ...(w.stays ? { stays: true } : {}),
          ...(w.key ? { link: 'anyone' } : {}),
          ...sure(req, 'show', stamp),
        },
        () => friends.start(email, w, stamp, still),
        { kind: 'grant' },
      ),
    );
  };
}
