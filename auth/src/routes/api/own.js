// What the desk opens with, passkeys, sensitive cards, and settings.
import { MOST_PINS } from '../../../desk/boards/shelf-rules.js';
import { TOP } from '../../../desk/boards/grow-rules.js';
import { MAX_OFFER } from '../../../desk/custom/looks.js';
import { backFor } from './changes.js';
import { markOf } from '../../people/profiles.js';
import { NOT_THERE, Http, readBody, json, jsonSmall, keepScheme, noDev, NEXT } from '../../system/web.js';

export function makeOwnDesk(hetu) {
  const {
    apps,
    auth,
    bar,
    components,
    desk,
    friends,
    heldNotes,
    home,
    kept,
    library,
    made,
    marking,
    opened,
    packages,
    routines,
    safety,
    view,
    talks,
    trail,
    trust,
    welcome,
    ours,
    shelf,
    terms,
    wishes,
    notesFor,
    keysFor,
    aiFor,
    siteFor,
    flyersFor,
    gmailFor,
    shotsFor,
    styles,
    packagesFor,
    wordsFor,
    inventoryFor,
    itemsFor,
    tasksFor,
    thoughtsFor,
    clients,
    clientsFor,
    liveFor,
    devMode,
    talksRev,
    sure,
    shutFor,
    sensitiveFor,
    ipOf,
  } = hetu;
  return async (req, res, url, p, email) => {
    if (p === '/desk/api/state' && req.method === 'GET') {
      const canDev = auth.isOwner(email) && !home,
        only = url.searchParams.get('boards')?.split(','), // a page that has the others already asks for the ones that changed
        came = welcome?.first(email) || '', // came: the board someone new was just given
        beside = came && ours && !home ? await ours.start(email) : []; // and those that come with Hetu, for a look
      if (canDev) desk.system(email);
      return jsonSmall(req, res, 200, {
        email,
        ...(home ? {} : { whose: markOf(email) }),
        ...(auth.profiles.may(auth.sessionEmail(req))
          ? {
              profile: 'personal',
              ...((s) => (s && auth.keep.kept(s) ? { kept: true, visit: auth.keep.left(s) } : {}))(
                auth.anySession(req),
              ),
              worked: auth.profiles.has(email),
              workAis: auth.profiles.together(email).slice(1).flatMap(auth.connections).length,
              workComputers: clients ? auth.profiles.together(email).slice(1).flatMap(clients.computers).length : 0,
            }
          : {}),
        apps: auth.appsFor(email, { dev: devMode(email) && !noDev(req) }),
        boards: only ? desk.look(email).filter((b) => only.includes(b.id)) : desk.look(email),
        shut: shutFor(email),
        makers: desk.makers(email),
        ...(came ? { welcome: came, beside } : {}),
        ...(ours && !home ? { ours: ours.mine(email) } : {}),
        ...(terms?.ready ? { terms: terms.forDesk(email) } : {}),
        ...(!home && !auth.isOwner(email) && auth.sessionEmail(req) === email
          ? { vouch: { asks: auth.sharing.vouches.asks(email, auth.maySignIn).length, by: terms?.name || '' } }
          : {}),
        ...(auth.check ? { passkeys: true, sensitive: sensitiveFor(req, email) } : {}),
        settings: { ...desk.settings(email), dev: devMode(email), canDev },
        notes: notesFor(email),
        ai: aiFor(email),
        keys: keysFor(email),
        linked: !!apps && auth.isOwner(email),
        inventory: inventoryFor(email),
        items: itemsFor(email),
        words: wordsFor(email),
        tasks: tasksFor(email),
        thoughts: thoughtsFor(email),
        shots: shotsFor(email),
        styles: !!styles && keysFor(email),
        flyers: flyersFor(email),
        site: siteFor(email),
        friends: !!friends && auth.isOwner(email),
        ...(routines && auth.isOwner(email)
          ? { routines: safety ? safety.brief(email, routines.brief(email)) : routines.brief(email) }
          : {}),
        gmail: gmailFor(email),
        owner: auth.isOwner(email),
        makes: auth.profiles.makes(email),
        ...(wishes && (auth.isOwner(email) || liveFor(email)) ? { wishes: wishes.rev(email) } : {}),
        ...(talks && auth.isOwner(email) ? { talks: talksRev(email) } : {}),
        made: made?.list(email) || [],
        ...(components?.list(email).length ? { draws: components.list(email) } : {}),
        ...(trust && auth.isOwner(email) ? { trusts: trust.list(email) } : {}),
        ...(bar ? { bar: bar.told(email) } : {}),
        library: library && auth.isOwner(email) ? library.list(email) : null,
        packages: packagesFor(email) ? packages.installed(email) : null,
        ...(shelf && !home ? { shelf } : {}),
        connectors: auth.connectorsFor(email),
        ...(liveFor(email) ? { ais: true } : {}),
        ...(friends?.stays ? { shared: friends.stays.shared(auth.sessionEmail(req)) } : {}), // boards of others (friends/stays.js)
        ...(kept && clientsFor(email) ? { keepers: kept.computers(email) } : {}),
        ...(home ? { home: home.state() } : {}),
        apart: auth.apart?.forDesk(req) || [],
        ...backFor(kept, email),
      });
    }
    // Passkeys (check.js): theirs, what the browser is asked for, its answer, a new one, and removing one.
    if (auth.check && (p === '/desk/api/passkeys' || p.startsWith('/desk/api/passkeys/'))) {
      if (req.method !== 'GET' && auth.rooms?.of(req)) throw new Http(403, NOT_THERE);
      const { check } = auth,
        answer = ({ status, cookies, ...rest }) => json(res, status, rest, cookies ? { 'Set-Cookie': cookies } : {});
      if (p === '/desk/api/passkeys' && req.method === 'GET')
        return json(res, 200, { passkeys: check.list(email), wait: check.wait(email) });
      const small = () => readBody(req, 16 * 1024);
      if (p === '/desk/api/passkeys/ask' && req.method === 'POST') return answer(check.ask(req, (await small()) || {}));
      if (p === '/desk/api/passkeys/check' && req.method === 'POST')
        return answer(check.pass(req, await small(), { ip: ipOf(req) }));
      if (p === '/desk/api/passkeys/new' && req.method === 'POST')
        return answer(check.askNew(req, sure(req, 'add').checked));
      if (p === '/desk/api/passkeys' && req.method === 'POST') return answer(check.add(req, await small()));
      if (p === '/desk/api/passkeys/end' && req.method === 'POST') {
        check.endShared(email);
        return json(res, 200, { ok: true });
      }
      if (p === '/desk/api/passkeys/wait' && req.method === 'PUT')
        return answer(check.setWait(req, (await small())?.minutes, (of) => sure(req, 'wait', of)));
      const id = /^\/desk\/api\/passkeys\/([A-Za-z0-9_-]{16,1364})$/.exec(p)?.[1];
      if (id && req.method === 'DELETE') return answer(check.remove(req, id, sure(req, 'remove', id).checked));
      throw new Http(404, 'Not found');
    }
    // Sensitive cards (marking.js): marking some as locked or private and taking the mark off, opening those of a board for a while, and closing them again.
    if (auth.check && marking && p === '/desk/api/sensitive' && req.method === 'PUT') {
      const b = (await readBody(req)) || {},
        ids = Array.isArray(b.cards) ? [...new Set(b.cards.map(String))].slice(0, TOP) : [],
        // Live, or not any more. Taking it off lets AIs use it without asking, so that wants the check every change to a sensitive card does.
        live = typeof b.live === 'boolean' ? marking.live(email, ids, b.live) : null;
      if (live) {
        if (live.error) throw new Http(live.status, live.error);
        if (!b.live) for (const id of live.boards) sure(req, 'unlock', id);
        const news = desk.locks.setLive(email, live.ids, b.live);
        if (auth.profiles.makes(email)) await heldNotes?.sync();
        if (news.length)
          trail.tell(
            {
              do: b.live ? 'sensitive-on' : 'sensitive-off',
              who: email,
              cards: news,
              count: news.length,
              kind: 'live',
            },
            'grant',
          );
        return json(res, 200, { sensitive: sensitiveFor(req, email) });
      }
      // A page from before there were kinds says on, which is private.
      const kind = ['locked', 'private', ''].includes(b.kind)
        ? b.kind
        : b.on === true
          ? 'private'
          : b.on === false
            ? ''
            : null;
      if (kind === null) throw new Http(400, 'Send kind: "locked", "private" or "".');
      let plan = marking.plan(email, ids, kind);
      if (plan.error) throw new Http(plan.status, plan.error);
      // A card that's only closed by another one's mark: it opens with that mark. When that card was deleted for good, it can be opened here.
      if (!kind && !plan.marks.length) {
        const { live, gone } = marking.closers(email, ids[0]);
        if (live.length || !gone.length)
          return json(res, 200, { sensitive: sensitiveFor(req, email), still: marking.still(email, ids) });
        plan = { ...plan, marks: gone.map((x) => [x, '']), loosens: true, opens: true };
      }
      if (plan.loosens) sure(req, 'loosen', marking.bond(plan.marks));
      // Without a passkey the check is little more than a press, so marking the first card is when it's offered.
      else if (plan.opens || auth.check.way(email) !== 'passkey') for (const id of plan.boards) sure(req, 'unlock', id);
      const news = plan.marks.flatMap(([id, to]) => desk.locks.set(email, [id], to));
      desk.spread.now(email); // written down, so that a cord pulled a moment later opens nothing
      // Notes and the graph keep copies elsewhere, where agents read too. When one of them can't be told the mark stays, the page says so
      // (behind), and they're told again until they know.
      if (auth.profiles.makes(email)) await heldNotes?.sync();
      if (kind) opened?.marked(email, plan.notes); // begun without a check
      if (news.length)
        trail.tell(
          {
            do: kind ? 'sensitive-on' : 'sensitive-off',
            who: email,
            cards: news,
            count: news.length,
            kind: kind || 'none',
          },
          'grant',
        );
      return json(res, 200, {
        sensitive: sensitiveFor(req, email),
        still: kind === 'private' ? [] : marking.still(email, ids),
      });
    }
    if (auth.check && marking && p === '/desk/api/sensitive/reach' && req.method === 'POST') {
      const b = (await readBody(req)) || {},
        { status, ...r } = marking.reach(
          email,
          Array.isArray(b.cards) ? [...new Set(b.cards.map(String))].slice(0, TOP) : [],
        );
      return json(res, status, r);
    }
    if (auth.check && p === '/desk/api/sensitive/open' && req.method === 'POST') {
      const id = String((await readBody(req))?.board ?? '');
      if (!desk.all(email).some((x) => x.id === id)) throw new Http(404, 'That board isn’t there any more.');
      sure(req, 'unlock', id);
      return json(res, 200, { sensitive: sensitiveFor(req, email) });
    }
    if (auth.check && p === '/desk/api/sensitive/close' && req.method === 'POST') {
      const id = String((await readBody(req))?.board ?? ''),
        cookies = desk.list(email).some((x) => x.id === id) ? [auth.check.close(req, id)] : [];
      return json(res, 200, { sensitive: sensitiveFor(req, email) }, cookies.length ? { 'Set-Cookie': cookies } : {});
    }
    // The guide, asked for from the Hetu menu.
    if (welcome && p === '/desk/api/welcome' && req.method === 'POST') {
      const r = welcome.show(email);
      return json(res, r.status, r.error ? { error: r.error } : { board: r.board });
    }
    // The boards that come with Hetu (ours.js): what there is, and putting one on the desk, back as it was left or new. Closing one is deleting it, below.
    if (ours && !home && p === '/desk/api/ours' && req.method === 'GET')
      return json(res, 200, { ours: ours.list(email) });
    const our = /^\/desk\/api\/ours\/([a-z]{1,20})$/.exec(p);
    if (our && ours && !home && req.method === 'DELETE') {
      const { status, ...rest } = ours.forget(email, our[1]);
      return json(res, status, rest);
    }
    if (our && ours && !home && req.method === 'POST') {
      const { status, ...rest } = await ours.open(email, our[1], { fresh: (await readBody(req))?.fresh === true });
      return json(res, status, rest);
    }
    // One setting at a time. Developer mode is anyone's own; for an owner it also lists staging copies of apps. The page
    // reloads after that one, so the frames it may show change with it.
    // Charts of their own in use (components.js), from the row under the card that has one.
    if (components && p === '/desk/api/draws' && ['PUT', 'DELETE'].includes(req.method)) {
      const b = (await readBody(req)) || {};
      const { status, ...rest } =
        req.method === 'DELETE'
          ? components.stop(email, b.as)
          : await trail.around(
              {
                do: 'chart-used',
                who: email,
                artifact: String(b.made ?? '').slice(0, 40),
                version: String(b.key ?? '').slice(0, 16),
              },
              () => components.use(email, b),
              { kind: 'grant' },
            );
      return json(res, status, rest);
    }
    if (p === '/desk/api/settings' && req.method === 'PUT') {
      const b = await readBody(req),
        canDev = auth.isOwner(email);
      if (typeof b?.marks === 'boolean')
        return json(res, 200, { settings: { ...desk.setMarks(email, b.marks), dev: devMode(email), canDev } });
      if (typeof b?.strongBorders === 'boolean')
        return json(res, 200, {
          settings: { ...desk.setStrongBorders(email, b.strongBorders), dev: devMode(email), canDev },
        });
      if (typeof b?.lessMotion === 'boolean')
        return json(res, 200, {
          settings: { ...desk.setLessMotion(email, b.lessMotion), dev: devMode(email), canDev },
        });
      if (typeof b?.boardLoad === 'boolean')
        return json(res, 200, {
          settings: { ...desk.setBoardLoad(email, b.boardLoad), dev: devMode(email), canDev },
        });
      if (b?.scheme !== undefined) {
        const settings = desk.setScheme(email, b.scheme);
        if (!settings)
          throw new Http(400, 'Send { "scheme": "light" } or "dark", or null for what the device is set to.');
        return json(
          res,
          200,
          { settings: { ...settings, dev: devMode(email), canDev } },
          keepScheme(req, settings.scheme),
        );
      }
      // A look for all of Hetu (desk/custom/looks.js), from the card that offers it: every card is told of it, so one whose data agents can't see may not write it.
      if (b?.look !== undefined) {
        if (b.look !== null) {
          const card = String(b.card ?? ''),
            on = desk
              .look(email)
              .flatMap((x) => x.layout.panes)
              .find((x) => x.id === card);
          if (on?.app !== 'made') throw new Http(404, 'That card isn’t on a board any more.');
          if (desk.privateCards(email).has(card) || desk.rowCards(email).has(card))
            throw new Http(
              403,
              'Rows, items or feedback reach this card, so it can’t set how Hetu looks. Put a copy of it on the board without those cords.',
            );
          if (JSON.stringify(b.look).length > MAX_OFFER) throw new Http(400, 'That look is too long.');
        }
        const settings = desk.setLook(email, b.look);
        if (!settings) throw new Http(400, 'Nothing in that look can be used.');
        return json(res, 200, { settings: { ...settings, dev: devMode(email), canDev } });
      }
      if (typeof b?.stableLayout === 'boolean')
        return json(res, 200, {
          settings: { ...desk.setStableLayout(email, b.stableLayout), dev: devMode(email), canDev },
        });
      if (b?.noteLinks !== undefined) {
        const settings = desk.setNoteLinks(email, b.noteLinks);
        if (!settings) throw new Http(400, 'Send { "noteLinks": "away" }, "all" or "never".');
        return json(res, 200, { settings: { ...settings, dev: devMode(email), canDev } });
      }
      if (typeof b?.seeView === 'boolean') {
        if (!b.seeView) view?.forget(email);
        return json(res, 200, { settings: { ...desk.setSeeView(email, b.seeView), dev: devMode(email), canDev } });
      }
      if (typeof b?.edge === 'boolean')
        return json(res, 200, { settings: { ...desk.setEdge(email, b.edge), dev: devMode(email), canDev } });
      if (b?.lock !== undefined) {
        const settings =
          typeof b.lock?.on === 'boolean'
            ? desk.setLocked(email, b.lock.board, b.lock.on, b.lock.controls === true ? 'clamped' : 'locked')
            : null;
        if (!settings) throw new Http(400, 'Send { "lock": { "board": "desk", "on": true } }.');
        return json(res, 200, { settings: { ...settings, dev: devMode(email), canDev } });
      }
      if (typeof b?.quickMenu === 'boolean')
        return json(res, 200, {
          settings: { ...desk.setQuickMenu(email, b.quickMenu), dev: devMode(email), canDev },
        });
      if (b?.quick !== undefined) {
        const settings = desk.setQuick(email, b.quick);
        if (!settings)
          throw new Http(400, 'Send { "quick": ["note", "camera"] }, from 1 to 7 cards, or null for the usual ones.');
        return json(res, 200, { settings: { ...settings, dev: devMode(email), canDev } });
      }
      if (b?.tabs !== undefined) {
        const settings = desk.setTabs(email, b.tabs);
        if (!settings)
          throw new Http(
            400,
            'Send { "tabs": { "top": false, "groups": [{ "id": "g-1", "name": "Home", "boards": ["desk"] }] } }, each board in one group at most.',
          );
        return json(res, 200, { settings: { ...settings, dev: devMode(email), canDev } });
      }
      if (b?.folded !== undefined) {
        const settings = desk.setFolded(email, b.folded);
        if (!settings)
          throw new Http(400, 'Send { "folded": { "groups": { "g-1": true }, "narrow": false } }, or one of the two.');
        return json(res, 200, { settings: { ...settings, dev: devMode(email), canDev } });
      }
      if (b?.opened !== undefined) {
        if (typeof b.opened !== 'string') throw new Http(400, 'Send { "opened": "desk" }, the board that was opened.');
        desk.opened(email, b.opened);
        return json(res, 200, {});
      }
      if (b?.pin !== undefined) {
        const no = desk.pins.set(email, b.pin);
        if (no === 'full') throw new Http(409, `At most ${MOST_PINS} boards can be pinned.`);
        if (no)
          throw new Http(
            400,
            'Send { "pin": { "board": "desk", "on": true } }, and before: a pinned board’s id or null to move it.',
          );
        return json(res, 200, { settings: { ...desk.settings(email), dev: devMode(email), canDev } });
      }
      if (b?.opens !== undefined) {
        if (!desk.openers.set(email, b.opens))
          throw new Http(400, 'Send { "opens": { "types": ["text"], "opener": "note" } }, or null for Hetu’s own.');
        return json(res, 200, { settings: { ...desk.settings(email), dev: devMode(email), canDev } });
      }
      if (home) throw new Http(403, 'Developer mode is turned on in Hetu itself.');
      if (typeof b?.dev !== 'boolean')
        throw new Http(400, 'Send { "dev": true } or { "dev": false }, or marks in its place.');
      if (!b.dev) apps?.allOver(email, { skips: false }); // YOLO mode goes with it
      return json(res, 200, { settings: { ...desk.setDev(email, b.dev), canDev } });
    }
    return NEXT;
  };
}
