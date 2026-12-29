// Custom cards: their code, what they save, and what they may ask for.
import { MADE_ID, MAX_CODE } from '../../custom/made.js';
import { makeParts } from '../../custom/made-parts.js';
import { waysIn } from '../../custom/bring.js';
import { codeBack } from '../../custom/code-back.js';
import { chatsFor } from '../../agents/work-agent.js';
import { partsNamed } from '../../../desk/custom/looks.js';
import { unzip, Http, MAX_BODY, readBody, readRaw, json, NEXT } from '../../system/web.js';

export function makeCustom(hetu) {
  const {
    auth,
    ai,
    components,
    broken,
    desk,
    home,
    made,
    story,
    jobs,
    trail,
    trust,
    guestTurns,
    histories,
    undoing,
    keptTests,
    hetuStory,
    sure,
    asSeen,
    mayTouch,
    wishes,
  } = hetu;
  const parts = makeParts(),
    chats = chatsFor(auth);
  /** What an open card's page brings of it. */
  const keep = (email, card, b) => {
    if (b?.piece) return made.room.set(email, card, b.piece);
    const { status, ...rest } = made.keep(email, card, b);
    if (status === 200) {
      broken?.heard(email, card, b);
      if (b?.out !== undefined) ai?.stirred(email);
    }
    return { status, ...rest };
  };
  return async (req, res, url, p, email) => {
    if (made && p.startsWith('/desk/api/made/')) {
      const [, , , , id, card] = p.split('/');
      // An artifact Fran pasted. It comes compressed: nginx lets 64 KB through here.
      if (id === 'paste' && card === undefined && req.method === 'POST') {
        if (!auth.profiles.makes(email)) throw new Http(404, 'Pasting an artifact is for Fran.');
        let code;
        try {
          code = (await unzip(await readRaw(req, MAX_BODY), { maxOutputLength: MAX_CODE * 4 })).toString('utf8');
        } catch (e) {
          if (e instanceof Http) throw new Http(413, 'That’s too long for a card.');
          throw new Http(
            400,
            e.code === 'ERR_BUFFER_TOO_LARGE' ? 'That’s too long for a card.' : 'That didn’t arrive whole. Try again.',
          );
        }
        const { status, ...rest } = await made.paste(email, code, url.searchParams.get('name'));
        return json(res, status, rest);
      }
      // Code out of a link (made.js, takeLinked): with a name it's brought in, and without one only looked up.
      if (id === 'linked' && card === undefined && req.method === 'POST') {
        if (!auth.isOwner(email) || home) throw new Http(404, 'Custom cards are for Hetu’s owner.');
        let code;
        try {
          code = (await unzip(await readRaw(req, MAX_BODY), { maxOutputLength: MAX_CODE * 4 })).toString('utf8');
        } catch (e) {
          if (e instanceof Http || e.code === 'ERR_BUFFER_TOO_LARGE')
            throw new Http(413, 'That’s too long for a card.');
          throw new Http(400, 'That didn’t arrive whole. Try again.');
        }
        const { status, ...rest } = made.takeLinked(email, code, url.searchParams.get('name'));
        return json(res, status, rest);
      }
      // A card from the docs (docs.js), made as it is there.
      if (id === 'example' && card === undefined && req.method === 'POST') {
        if (!auth.isOwner(email)) throw new Http(404, 'Custom cards are for Hetu’s owner.');
        const b = await readBody(req),
          { status, ...rest } = await made.example(email, String(b?.page), Number(b?.n));
        return json(res, status, rest);
      }
      // One of Hetu's own cards made theirs, so that its code can change, and what Hetu's card is to keep when they go back (own.js). Only here: no tool reaches them.
      if (id === 'own' && card && ['GET', 'POST'].includes(req.method)) {
        if (!auth.isOwner(email) || home) throw new Http(404, 'Custom cards are for Hetu’s owner.');
        mayTouch(desk.locks.card(email, card));
        const { status, ...rest } =
          req.method === 'GET' ? made.own.back(email, card) : await made.own.mine(email, card, await readBody(req));
        return json(res, status, rest);
      }
      // A card made theirs beside Hetu's own, and what Hetu changed since put into it (joining.js). Only here too.
      if (id === 'join' && card && ['PUT', 'POST'].includes(req.method)) {
        if (!auth.isOwner(email) || home) throw new Http(404, 'Custom cards are for Hetu’s owner.');
        const b = await readBody(req);
        if (req.method === 'POST') mayTouch(desk.locks.card(email, card));
        if (b?.ask) {
          const { status, ...rest } = made.own.ask(email, card, b);
          return json(res, status, rest);
        }
        const { status, ...rest } =
          req.method === 'PUT' ? made.own.compare(email, card, b?.picks) : await made.own.join(email, card, b);
        return json(res, status, rest);
      }
      // One that came in a file may run now.
      // Their yes to code from someone else, and taking back a yes to any code (desk/custom/access.js). Neither is in reach of a tool. fed: what the page showed that reaches it.
      if (id === 'backs' && card === undefined && req.method === 'GET')
        return json(res, 200, { backs: made.backs(email) });
      if (MADE_ID.test(id) && card === 'run' && req.method === 'POST') {
        mayTouch(desk.locks.made(email, id));
        const b = await readBody(req);
        asSeen(email, { made: id }, b);
        const { status, ...rest } = await trail.around(
          { do: 'code-allowed', who: email, artifact: id, version: String(b?.stamp ?? '').slice(0, 16) },
          () => made.letRun(email, id, b?.stamp),
          { kind: 'grant' },
        );
        return json(res, status, rest);
      }
      if (MADE_ID.test(id) && card === 'back' && req.method === 'POST') {
        const b = await readBody(req);
        const { status, cards, ...rest } = await trail.around(
          { do: 'code-off', who: email, artifact: id, version: String(b?.stamp ?? '').slice(0, 16) },
          () => codeBack(hetu, email, id, b?.stamp),
          { kind: 'grant', safer: true },
        );
        return json(res, status, rest);
      }
      // Trusting the agent that wrote a card's code as it is now, for a while, and ending that (trust.js). Only here: no tool reaches it.
      if (trust && id === 'trust') {
        if (!auth.isOwner(email)) throw new Http(403, 'Not for you.');
        if (!card && req.method === 'GET') return json(res, 200, { trusts: trust.list(email) });
        if (card && req.method === 'DELETE') {
          trust.end(email, card);
          return json(res, 200, { trusts: trust.list(email) });
        }
        if (!card && req.method === 'POST') {
          const b = await readBody(req),
            w = made.writer(email, String(b?.artifact));
          if (!w || w.held || w.stamp !== b?.stamp)
            throw new Http(409, 'Its code has changed since. Look at the card again.');
          const { status, ...rest } = trust.give(email, w.conn, sure(req, 'trust'));
          return json(res, status, { ...rest, trusts: trust.list(email) });
        }
        throw new Http(404, 'Not found');
      }
      // The pictures that Picture cards plugged into it made lately (from: those cards), and the ones it holds on to.
      const held = ai && /^\/desk\/api\/made\/cards\/([a-z0-9-]{1,40})\/pictures$/.exec(p);
      if (held && ['GET', 'PUT'].includes(req.method)) {
        const { status, ...rest } = ai.holding(email, held[1], req.method === 'PUT' ? await readBody(req) : null);
        return json(
          res,
          status,
          req.method === 'PUT' || status !== 200
            ? rest
            : {
                ...rest,
                last: ai.lastDrawn(
                  email,
                  String(url.searchParams.get('from') || '')
                    .split(',')
                    .filter(Boolean)
                    .slice(0, 40),
                ),
              },
        );
      }
      // Which agents may read those (agents/histories.js), and their yes or no for one, from that window. An owner's only.
      const readers = /^\/desk\/api\/made\/cards\/([a-z0-9-]{1,40})\/readers$/.exec(p);
      if (readers) {
        if (!auth.isOwner(email) || !histories) throw new Http(403, 'Not for you.');
        if (!['GET', 'PUT'].includes(req.method)) throw new Http(404, 'Not found');
        const { status = 200, ...rest } =
          req.method === 'GET'
            ? histories.forCard(email, readers[1])
            : histories.set(email, readers[1], await readBody(req));
        return json(res, status, rest);
      }
      // A card's Versions window: its older saves, one of them, going back to it and deleting it.
      const past = /^\/desk\/api\/made\/cards\/([a-z0-9-]{1,40})\/saved(?:\/(\d{1,9}|changed))?(\/back)?$/.exec(p);
      if (past) {
        const [, on, n, back] = past;
        if (req.method === 'DELETE' || back) mayTouch(desk.locks.card(email, on));
        const r =
          req.method === 'GET' && !back
            ? n
              ? n === 'changed'
                ? made.changedOf(email, on)
                : made.saveOf(email, on, n)
              : made.savesOf(email, on)
            : req.method === 'POST' && n && back
              ? await made.goBack(email, on, n, await readBody(req))
              : req.method === 'DELETE' && n && !back
                ? made.forgetOne(email, on, n)
                : null;
        if (!r) throw new Http(404, 'Not found');
        const { status, ...rest } = r;
        return json(res, status, rest);
      }
      // The room a card asked for (made-room.js): what it keeps there, their yes to it, taking that back, and one piece. Its pieces come in by keep.
      const its = /^\/desk\/api\/made\/cards\/([a-z0-9-]{1,40})\/room(\/piece)?$/.exec(p);
      if (its) {
        const [, on, piece] = its,
          name = url.searchParams.get('name') || '';
        let r = null;
        if (piece) {
          if (req.method === 'GET') r = await made.room.get(email, on, name);
          else if (req.method === 'DELETE') r = made.room.drop(email, on, name);
        } else if (req.method === 'GET') r = made.room.list(email, on);
        else if (req.method === 'PUT') {
          mayTouch(desk.locks.card(email, on));
          const { mb, made: asked } = (await readBody(req)) || {};
          r = await trail.around({ do: 'room-on', who: email, card: on }, () => made.room.give(email, on, mb, asked), {
            kind: 'grant',
          });
        } else if (req.method === 'DELETE')
          r = await trail.around({ do: 'room-off', who: email, card: on }, () => made.room.end(email, on), {
            kind: 'grant',
            safer: true,
          });
        if (!r) throw new Http(404, 'Not found');
        const { status, ...rest } = r;
        return json(res, status, rest);
      }
      // closed: what's in the card is kept from agents, so an agent's new code for it always asks.
      if (id === 'cards' && card && req.method === 'GET')
        return json(res, 200, {
          ...made.card(email, card),
          turn: made.turnOf(email, card),
          kind: made.kindSaved(email, card),
          room: made.room.about(email, card),
          shapes: made.shapesOf(email, card),
          ...(made.isClosed(email, card) ? { closed: true } : {}),
        });
      // The same, but large: packed, a part at a time. The last one to come saves it.
      const part = /^\/desk\/api\/made\/cards\/([a-z0-9-]{1,40})\/parts\/([0-9a-f]{16})$/.exec(p);
      if (part && req.method === 'PUT') {
        const n = (k) => Number(url.searchParams.get(k) ?? NaN),
          got = await parts.take(email, part[2], n('n'), n('of'), await readRaw(req, MAX_BODY)),
          { status, ...rest } = got.body === undefined ? got : await keep(email, part[1], got.body);
        return json(res, status, rest);
      }
      if (id === 'cards' && card && req.method === 'PUT') {
        const { status, ...rest } = await keep(email, card, await readBody(req));
        return json(res, status, rest);
      }
      // Deleting what a card saved: only what it had before ('older'), or all of it ('all'). Its own call, so no save of a card's code can do it.
      const forgot = /^\/desk\/api\/made\/cards\/([a-z0-9-]{1,40})\/saved\/(older|all)$/.exec(p);
      if (forgot && req.method === 'DELETE') {
        mayTouch(desk.locks.card(email, forgot[1]));
        const { status, ...rest } = made.forget(email, forgot[1], forgot[2] === 'all');
        return json(res, status, rest);
      }
      // How to use it (desk/cards/howto.js).
      if (MADE_ID.test(id) && card === 'howto' && ['GET', 'PUT'].includes(req.method)) {
        const { status, ...rest } =
          req.method === 'PUT'
            ? made.setHowto(email, id, await readBody(req))
            : made.howto(email, id)
              ? { status: 200, ...made.howto(email, id) }
              : { status: 404, error: 'This artifact was deleted.' };
        return json(res, status, rest);
      }
      // The code editor (desk/custom/editor.js), for the cards on someone's own desk. For an owner a save gets what the code loads from the web; anyone
      // else has less room and fewer turns, and gets nothing from the web (made.js, guest-turns.js). What it sends comes compressed, as above.
      if (MADE_ID.test(id) && ['edit', 'save'].includes(card)) {
        const answer = ({ status, ...rest }) => json(res, status, rest);
        let r = guestTurns.look(email);
        if (r) return answer(r);
        if (req.method === 'GET' && card === 'edit') r = made.edit(email, id);
        else if (req.method === 'DELETE' && card === 'edit')
          r = url.searchParams.has('looked')
            ? made.dropLook(email, id, Number(url.searchParams.get('rev')), url.searchParams.get('looked'))
            : made.dropDraft(email, id, url.searchParams.has('rev') ? Number(url.searchParams.get('rev')) : undefined);
        else if (req.method === 'PUT') {
          const packed = await readRaw(req, MAX_BODY).catch((e) => {
            throw new Http(
              e.status === 413 ? 413 : 400,
              e.status === 413 ? 'That’s too long for a card.' : 'That didn’t arrive whole. Try again.',
            );
          });
          r = await guestTurns.alone(email, async () => {
            let body;
            try {
              body = JSON.parse(await unzip(packed, { maxOutputLength: MAX_CODE * 6 }));
            } catch (e) {
              throw new Http(
                e.code === 'ERR_BUFFER_TOO_LARGE' ? 413 : 400,
                e.code === 'ERR_BUFFER_TOO_LARGE'
                  ? 'That’s too long for a card.'
                  : 'That didn’t arrive whole. Try again.',
              );
            }
            return (
              ((card === 'save' || body?.run) && guestTurns.try(email)) ||
              (card === 'save' ? made.save(email, id, body) : made.draft(email, id, body))
            );
          });
          if (card === 'save' && r.status === 200 && r.was && chats(email))
            undoing?.used(email, id, r.was.mixed, r.version);
        } else throw new Http(404, 'Not found');
        return answer(r);
      }
      // Whether an agent's new versions go in at once, and going back from one that did (new-versions.js). Only here: no tool reaches them.
      if (
        undoing &&
        (p === '/desk/api/made/at-once' || (MADE_ID.test(id) && card === 'revert')) &&
        req.method === 'POST'
      ) {
        if (!auth.isOwner(email)) throw new Http(403, 'Not for you.');
        const b = (await readBody(req)) || {},
          on = b.on === true;
        const { status, ...rest } =
          card === 'revert'
            ? await undoing.revert(email, id, b)
            : undoing.set(email, on, on ? sure(req, 'versions') : {});
        return json(res, status, rest);
      }
      // The owner saves the tries since the last saved version as one, with a note (custom/made-tries.js). Only here: no tool reaches it.
      if (MADE_ID.test(id) && card === 'keep' && req.method === 'POST') {
        if (!chats(email)) throw new Http(403, 'Not for you.');
        const b = (await readBody(req)) || {},
          what = typeof b.what === 'string' ? b.what.trim() : '';
        if (!what) return json(res, 400, { error: 'Say in a few words what’s different.' });
        const { status, ...rest } = made.saving.save(email, id, b.version);
        if (status === 200)
          story?.whole(email, { artifact: id, ...rest, kind: b.kind, what, suggested: b.suggested === true });
        return json(res, status, rest);
      }
      // An agent's change that waits on the card, taken whole or turned down by a press there. Only here: no tool reaches it.
      if (MADE_ID.test(id) && card === 'offer' && ['POST', 'DELETE'].includes(req.method)) {
        if (!chats(email)) throw new Http(404, 'Custom cards’ code is changed by Hetu’s owner.');
        const b = await readBody(req);
        const { status, ...rest } =
          req.method === 'DELETE'
            ? made.leaveOffer(email, id, b)
            : await trail.around(
                { do: 'code-allowed', who: email, artifact: id, version: String(b?.offer ?? '').slice(0, 16) },
                () => made.takeOffer(email, id, b),
                { kind: 'grant' },
              );
        if (status === 200) {
          if (req.method === 'DELETE') {
            story?.left(email, id);
            jobs?.left(email, id);
          } else undoing?.used(email, id, [b?.offer], rest.version);
        }
        return json(res, status, rest);
      }
      // The tests that stay with it (custom/kept-tests.js). Only here: an agent adds one with artifact_test, and changes none.
      if (keptTests && MADE_ID.test(id) && card === 'tests' && ['GET', 'POST'].includes(req.method)) {
        if (!chats(email)) throw new Http(404, 'Not found');
        if (req.method === 'POST') mayTouch(desk.locks.made(email, id));
        const { status, ...rest } =
          req.method === 'GET'
            ? keptTests.list(email, id)
            : await keptTests.act(email, id, (await readBody(req)) || {});
        return json(res, status, rest);
      }
      // Its versions, for its story (desk/agents/card-story.js). The notes come with the chats.
      if (MADE_ID.test(id) && card === 'story' && req.method === 'GET') {
        if (!chats(email)) throw new Http(404, 'Not found');
        const versions = made.versionsOf(email, id);
        if (!versions.length) throw new Http(404, 'This artifact was deleted.');
        const all = story?.list(email) ?? {},
          notes = (x) => all[x]?.kept ?? [];
        const before = made.before(email, id, versions, notes);
        const began = made.beginning(email, id),
          { own } = made.own.told(email, id); // one of Hetu's own cards made theirs: what Hetu's gained since
        return json(res, 200, {
          versions,
          began,
          ...(own && hetuStory
            ? { hetu: { ...own, ...(began.at ? { since: began.at, line: hetuStory.since(own.kind, began.at) } : {}) } }
            : {}),
          notes: notes(id),
          before,
        });
      }
      if (MADE_ID.test(id) && card === 'versions' && req.method === 'GET') {
        const a = made.get(email, id, Number(url.searchParams.get('n')));
        if (!a) throw new Http(404, 'That version is gone.');
        if (a.held) throw new Http(403, made.OLDER);
        return json(res, 200, { code: a.code, name: a.name, version: a.version });
      }
      // At which version a link to such a card was made (words.js): at says when that was, or v which one it's kept on.
      if (MADE_ID.test(id) && card === 'link' && req.method === 'GET') {
        const g = url.searchParams,
          l = made.linked(email, id, Date.parse(g.get('at') || ''), Math.trunc(Number(g.get('v'))) || 0);
        if (!l) throw new Http(404, 'This artifact was deleted.');
        return json(res, 200, l);
      }
      if (MADE_ID.test(id) && card === undefined && req.method === 'GET') {
        const a = made.get(email, id);
        if (!a) throw new Http(404, 'This artifact was deleted.');
        const since = Number(url.searchParams.get('since'));
        return json(res, 200, {
          ...a,
          ...(components?.chartIn(a) ? { chart: components.chartIn(a) } : {}),
          ways: waysIn(a.code),
          parts: partsNamed(a.code),
          ...wishes?.fresh.readFor(email, id),
          ...(since > 0 ? { hers: made.onlyHers(email, id, since) } : {}),
          ...(trust && auth.isOwner(email) && !a.held ? trust.about(email, made.writer(email, id)) : {}),
        });
      }
      if (MADE_ID.test(id) && card === undefined && req.method === 'DELETE') {
        const { status, ...rest } = made.remove(email, id);
        return json(res, status, rest);
      }
      throw new Http(404, 'Not found');
    }
    return NEXT;
  };
}
