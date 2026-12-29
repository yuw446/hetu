// What changed elsewhere, and what’s pinned.
import { chatsFor } from '../../agents/work-agent.js';
import { Http, readBody, json, NEXT } from '../../system/web.js';

/** Changes made on a computer without internet, which wait to be brought in (boards/back.js). */
export const backFor = (kept, email) => {
  const waits = kept?.back?.waiting(email) || [];
  return waits.length ? { back: waits } : {};
};

const some = (name, list) => (list?.length ? { [name]: list } : {});

export function makeChanges(hetu) {
  const {
    agent,
    auth,
    bar,
    boardStorage,
    components,
    desk,
    friends,
    home,
    kept,
    linked,
    made,
    picked,
    view,
    visitors,
    cordValues,
    pings,
    pinned,
    records,
    routines,
    safety,
    shots,
    talks,
    tour,
    looks,
    visitorWishes,
    trust,
    tryouts,
    undoing,
    keptTests,
    liveFor,
    wishes,
    working,
    shotsFor,
    talksRev,
    shutFor,
    sensitiveFor,
  } = hetu;
  const chats = chatsFor(auth);
  return async (req, res, url, p, email) => {
    // What changed since a page last looked: each board's version, and each artifact's.
    if (p === '/desk/api/changes' && req.method === 'GET') {
      const quiet = url.searchParams.has('quiet'),
        asks = quiet ? null : tour?.heard(email),
        toSee = looks && auth.isOwner(email) ? looks.heard(email, quiet) : [],
        wished = visitorWishes && auth.isOwner(email) ? visitorWishes.list(email) : [],
        test =
          !quiet && tryouts && chats(email) && url.searchParams.has('tests')
            ? tryouts.offer(
                email,
                url.searchParams.get('tests') === 'sealed',
                url.searchParams.get('tests') === 'safe',
                url.searchParams.has('joins'),
              )
            : null,
        keeps = keptTests && chats(email) ? keptTests.state(email) : {},
        shrink = !quiet && tryouts && auth.isOwner(email) ? tryouts.shrinks.offer(email) : null,
        pick = !quiet && !!picked && auth.isOwner(email) && picked.heard(email),
        eyes = !quiet && !!view && auth.isOwner(email) && view.heard(email),
        carried = !quiet && !!cordValues && chats(email) && cordValues.heard(email),
        atWork = working && chats(email) ? working.marks(email) : [],
        goes = auth.isOwner(email) ? agent?.offers?.together.marks(email) : null,
        unopened = desk.unopened(email),
        settled = boardStorage && auth.isOwner(email) ? boardStorage.notices.settled(email) : 0,
        { locked: fixed = [], clamped = [], pins = [] } = desk.settings(email);
      if (!quiet) pings?.seen(email, req.headers['x-hetu-board'] || '');
      // A page that seals cards runs what hasn't been tested yet.
      if (!quiet && Object.keys(keeps).length && url.searchParams.get('tests') === 'sealed') keptTests.look(email);
      return json(res, 200, {
        ...(auth.check ? { sensitive: sensitiveFor(req, email) } : {}),
        boards: desk.stamps(email),
        shut: shutFor(email),
        ...(trust && auth.isOwner(email) ? { trusts: trust.list(email).map((t) => t.id) } : {}),
        ...(fixed.length ? { locked: fixed } : {}),
        ...(clamped.length ? { clamped } : {}),
        ...(pins.length ? { pins } : {}),
        ...(unopened.length ? { unopened } : {}),
        ...(settled ? { settled } : {}),
        made: made?.stamps(email) || {},
        ...(components?.stamp(email) ? { draws: components.stamp(email) } : {}),
        ...(Object.keys(made?.turns(email) || {}).length ? { turns: made.turns(email) } : {}),
        ...(Object.keys(made?.backs(email) || {}).length ? { backs: made.backs(email) } : {}),
        offered: (made?.offered(email) || []).map((o) => ({
          ...o,
          ...(goes?.[o.id] ? { goes: goes[o.id] } : {}),
          ...wishes?.fresh.readFor(email, o.id),
          ...agent?.offers?.codeFrom(email, o.id),
          ...(undoing?.asks && auth.isOwner(email) ? { asks: undoing.asks(email, o) } : {}),
          ...(undoing?.care ? { care: undoing.care(email, o) } : {}), // for everyone: without it nothing is ticked beforehand
        })),
        ...(undoing?.state && auth.isOwner(email) ? { newer: undoing.state(email) } : {}),
        ...(Object.keys(keeps).length ? { tests: keeps } : {}),
        howtos: made?.howtos(email) || {},
        ...(records ? { records: records.stamps(email) } : {}),
        ...(pinned && auth.isOwner(email) && pinned.rev(email) ? { pinned: pinned.rev(email) } : {}),
        ...(friends && auth.isOwner(email) && friends.state(email) ? { friends: friends.state(email) } : {}),
        ...(friends?.stays && auth.isOwner(email) ? some('stays', friends.stays.about(email)) : {}),
        ...(friends?.stays && some('shared', friends.stays.shared(auth.sessionEmail(req)))),
        ...(visitors && auth.isOwner(email) && visitors.state(email) ? { wrote: visitors.state(email) } : {}),
        ...(routines && auth.isOwner(email)
          ? { routines: safety ? safety.brief(email, routines.brief(email)) : routines.brief(email) }
          : {}),
        ...(linked?.rev(email) ? { linked: linked.rev(email) } : {}),
        ...(bar?.rev(email) ? { bar: bar.rev(email) } : {}),
        ...(asks ? { tour: asks } : {}),
        ...(toSee.length ? { looks: toSee } : {}),
        ...(wished.length ? { visitorWishes: wished } : {}),
        ...(atWork.length ? { working: atWork } : {}),
        ...(wishes && (auth.isOwner(email) || liveFor(email)) && wishes.rev(email)
          ? { wishes: wishes.rev(email) }
          : {}),
        ...(talks && chats(email) && talksRev(email) ? { talks: talksRev(email) } : {}),
        ...(test ? { test } : {}),
        ...(shrink ? { shrink } : {}),
        ...(pick ? { pick } : {}),
        ...(eyes ? { view: true } : {}),
        ...(carried ? { carried } : {}),
        ...(shotsFor(email) && shots.stamp(email) ? { shots: shots.stamp(email) } : {}),
        ...(home ? { home: home.state() } : {}),
        ...backFor(kept, email),
      });
    }
    // Values from cards in the bar (pinned.js). Only here, never with the desk's state: a browser keeps that for offline. A page that hides them says so, and gets none.
    const pinning = /^\/desk\/api\/pinned(\/value)?$/.exec(p);
    if (pinning) {
      if (!pinned || !auth.isOwner(email)) throw new Http(404, 'Not found');
      const values = !url.searchParams.has('hidden');
      if (!pinning[1] && req.method === 'GET') return json(res, 200, { pins: pinned.list(email, values) });
      const does = pinning[1] ? { PUT: pinned.tell } : { POST: pinned.pin, PUT: pinned.change, DELETE: pinned.unpin },
        act = Object.hasOwn(does, req.method) && does[req.method];
      if (!act) throw new Http(404, 'Not found');
      const { status, ...rest } = act(email, (await readBody(req)) || {}, values);
      return json(res, status, rest);
    }
    // Cards pinned to the bar, and what was taken out of it (bar.js).
    if (p === '/desk/api/bar') {
      const act = bar && { POST: bar.pin, PUT: bar.change, DELETE: bar.unpin }[req.method];
      if (bar && req.method === 'GET') return json(res, 200, { bar: bar.told(email) });
      if (!act) throw new Http(404, 'Not found');
      const { status, ...rest } = act(email, (await readBody(req)) || {});
      return json(res, status, rest);
    }
    // A copy on this computer (../home): begin again from Hetu's own board.
    if (home && p === '/desk/api/home/again' && req.method === 'POST') {
      const { status, ...rest } = home.again(String((await readBody(req))?.board));
      return json(res, status, rest);
    }
    // The mark an agent put on a card it's working on, cleared by them (working.js).
    if (working && p === '/desk/api/working' && req.method === 'POST') {
      if (!chats(email)) throw new Http(403, 'Not for you.');
      const { status, ...rest } = working.clear(email, (await readBody(req))?.card);
      return json(res, status, rest);
    }
    return NEXT;
  };
}
