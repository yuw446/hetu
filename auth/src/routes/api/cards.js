// What cards keep and show: records, files, items, tasks, thoughts, patches.
import { MAX_DOC } from '../../cards/patches.js';
import { MAX_WORDS } from '../../cards/filed.js';
import { GUARD } from '../../cards/files.js';
import { treeOf } from '../../cards/invites.js';
import { PAGES } from '../../system/docs.js';
import { unzip, Http, MAX_BODY, giveFile, readBody, readRaw, json, NEXT } from '../../system/web.js';

export function makeCards(hetu) {
  const {
    auth,
    desk,
    filed,
    hetuStory,
    home,
    inventory,
    items,
    made,
    opened,
    frozen,
    patches,
    records,
    tasks,
    thoughts,
    known,
    notesFor,
    wordsFor,
    inventoryFor,
    itemsFor,
    tasksFor,
    thoughtsFor,
    clientsFor,
    mayTouch,
  } = hetu;
  return async (req, res, url, p, email) => {
    // The rows of Records cards (records.js): what changed since a page last looked, and changes, each made by itself.
    const rows = /^\/desk\/api\/records\/([a-z0-9-]{1,40})(\/take|\/copies)?$/.exec(p);
    if (records && p === '/desk/api/records' && req.method === 'GET') return json(res, 200, records.closed(email));
    if (records && rows && (req.method === 'POST' || (req.method === 'GET' && rows[2] !== '/take'))) {
      const { status, ...rest } =
        req.method === 'GET'
          ? rows[2]
            ? records.copies(email, rows[1])
            : records.read(email, rows[1], url.searchParams.get('since'))
          : rows[2] === '/copies'
            ? desk.locks.card(email, rows[1]) || records.putBack(email, rows[1], (await readBody(req))?.copy)
            : rows[2]
              ? desk.locks.card(email, rows[1]) || records.take(email, rows[1], (await readBody(req))?.from)
              : records.change(email, rows[1], await readBody(req));
      return json(res, status, rest);
    }
    // A File card's file in a program on this person's own computer (opened.js). Only the desk begins one: no agent, chain or timer can.
    if (p === '/desk/api/opened' || p.startsWith('/desk/api/opened/')) {
      if (!opened || !clientsFor(email) || !notesFor(email))
        throw new Http(404, 'Opening files in programs isn’t set up here.');
      const answer = ({ status, ...rest }) => json(res, status, rest),
        job = /^\/desk\/api\/opened\/([a-f0-9]{24})$/.exec(p)?.[1];
      if (job && req.method === 'DELETE') return answer(opened.stop(email, job));
      if (!job && req.method === 'GET')
        return answer(
          opened.of(
            email,
            String(url.searchParams.get('note')),
            String(url.searchParams.get('name')).slice(0, 200),
            String(url.searchParams.get('file')),
          ),
        );
      if (!job && req.method === 'POST') {
        const b = (await readBody(req)) || {};
        mayTouch(desk.locks.piece(email, String(b.note))); // its saves change the card, so on a sensitive one it waits for the check
        return answer(await opened.start(email, b));
      }
      throw new Http(405, 'Not here.');
    }
    // A picture of a .blend, rendered with Blender on this person's own Mac (rendered.js). Only the desk asks for one, or says that a file was picked in it.
    const drawn = /^\/desk\/api\/rendered(?:\/([a-f0-9]{24})|\/(own))?$/.exec(p);
    if (drawn) {
      if (!opened || !clientsFor(email) || !notesFor(email)) throw new Http(404, 'Rendering isn’t set up here.');
      const [, job, mine] = drawn,
        r = opened.renders;
      if (req.method !== 'POST' && !(job && req.method === 'DELETE')) throw new Http(405, 'Not here.');
      const { status, ...rest } =
        req.method === 'DELETE'
          ? r.stop(email, job)
          : job
            ? r.place(email, job)
            : mine
              ? r.own(email, (await readBody(req))?.file)
              : await r.start(email, (await readBody(req)) || {});
      return json(res, status, rest);
    }
    // The words in a File card's file, as the page read them (filed.js). They come compressed, like a patch.
    const words = /^\/desk\/api\/filed\/([A-Za-z0-9]{4,64})$/.exec(p);
    if (filed && words && notesFor(email) && ['GET', 'PUT'].includes(req.method)) {
      const body =
        req.method === 'GET'
          ? undefined
          : await unzip(await readRaw(req, MAX_BODY), { maxOutputLength: MAX_WORDS })
              .then(JSON.parse)
              .catch((e) => {
                if (e instanceof Http) throw e;
                return null;
              });
      const { status, ...rest } = body === undefined ? filed.get(email, words[1]) : filed.put(email, words[1], body);
      return json(res, status, rest);
    }
    // The person's own boxes and items, for the inventory cards (inventory.js), and their photos.
    if (p === '/desk/api/inventory' || p.startsWith('/desk/api/inventory/')) {
      if (!inventoryFor(email)) throw new Http(404, 'There’s no inventory here.');
      const answer = ({ status, ...rest }) => json(res, status, rest),
        [, photo, small] = /^\/desk\/api\/inventory\/photos\/([0-9a-f]{32})(\/small)?$/.exec(p) || [];
      if (photo && req.method === 'GET') return giveFile(req, res, inventory.file(email, photo, !!small));
      if (photo && req.method === 'PUT') {
        const n = (k) => Number(url.searchParams.get(k) ?? NaN),
          bytes = await readRaw(req, MAX_BODY);
        return answer(
          small
            ? inventory.addSmall(email, photo, bytes)
            : inventory.addPhoto(email, photo, n('item'), n('from'), n('of'), bytes),
        );
      }
      // What's theirs in the Invento app, copied in here (from-invento.js).
      if (p === '/desk/api/inventory/invento' && req.method === 'GET')
        return answer(await inventory.invento.plan(email));
      if (p === '/desk/api/inventory/invento' && req.method === 'POST') {
        const b = await readBody(req);
        return answer(
          b?.done === undefined ? await inventory.invento.bring(email) : inventory.invento.done(email, b.done),
        );
      }
      if (p === '/desk/api/inventory/invento/photo' && req.method === 'GET') {
        const n = (k) => Number(url.searchParams.get(k) || NaN),
          { bytes, id, ...rest } = await inventory.invento.photo(email, n('item'), n('n'));
        if (!bytes) return answer(rest);
        res.writeHead(200, {
          ...GUARD,
          'Content-Type': 'application/octet-stream',
          'Cache-Control': 'no-store',
          'X-Photo': id,
          'X-Photos': rest.of,
        });
        return void res.end(bytes);
      }
      if (p !== '/desk/api/inventory') throw new Http(404, 'Not found');
      if (req.method === 'GET') return answer(inventory.read(email, url.searchParams.get('since')));
      if (req.method === 'POST') return answer(inventory.change(email, await readBody(req)));
      throw new Http(405, 'Not that way.');
    }
    // Invento's items, for item cards (items.js). They're Fran's.
    if (p === '/desk/api/items' && req.method === 'GET') {
      if (!itemsFor(email)) throw new Http(404, 'Items aren’t set up here.');
      const { status, ...rest } = await items.state(email);
      return json(res, status, rest);
    }
    // What the words in a note stand for (words.js), and one such thing with what mentions it. Fran's too.
    if ((p === '/desk/api/words' || p === '/desk/api/words/thing') && req.method === 'GET') {
      if (!wordsFor(email)) throw new Http(404, 'Names aren’t set up here.');
      const { status, ...rest } =
        p === '/desk/api/words' ? await known.all() : await known.one(url.searchParams.get('id'));
      return json(res, status, rest);
    }
    // The to-do app's tasks, for Tasks cards (tasks.js). They're Fran's.
    if (p === '/desk/api/tasks' && ['GET', 'POST'].includes(req.method)) {
      if (!tasksFor(email)) throw new Http(404, 'Tasks aren’t set up here.');
      const { status, ...rest } =
        req.method === 'GET'
          ? await tasks.since(url.searchParams.get('since'))
          : await tasks.save((await readBody(req))?.docs);
      return json(res, status, rest);
    }
    // The garden's thoughts, for Garden cards. They're Fran's too.
    if (p === '/desk/api/garden' && ['GET', 'POST'].includes(req.method)) {
      if (!thoughtsFor(email)) throw new Http(404, 'The garden isn’t set up here.');
      const { status, ...rest } =
        req.method === 'GET'
          ? await thoughts.since(url.searchParams.get('since'))
          : await thoughts.save((await readBody(req))?.docs);
      return json(res, status, rest);
    }
    // Who invited whom, and who vouches for whom, for the Invite tree card (invites.js). Other people's addresses, so for an owner alone.
    if (p === '/desk/api/invites' && req.method === 'GET') {
      if (!auth.isOwner(email) || home) throw new Http(404, 'Not found');
      return json(res, 200, {
        people: treeOf(auth.sharing.tree(), { isOwner: auth.isOwner, label: auth.appLabel }),
        vouches: auth.sharing.vouches.standing(auth.maySignIn),
      });
    }
    // The patches of Pd cards (patches.js). One comes compressed: nginx lets 64 KB through here.
    const patch = /^\/desk\/api\/patches\/([a-z0-9-]{1,40})$/.exec(p);
    if (patches && patch && ['GET', 'PUT'].includes(req.method)) {
      let body;
      if (req.method === 'PUT')
        try {
          body = JSON.parse(await unzip(await readRaw(req, MAX_BODY), { maxOutputLength: MAX_DOC }));
        } catch (e) {
          throw new Http(
            e.status || 400,
            e.status === 413 || e.code === 'ERR_BUFFER_TOO_LARGE'
              ? 'That patch is too big for a card.'
              : 'That isn’t a patch.',
          );
        }
      const { status, ...rest } =
        body === undefined ? patches.get(email, patch[1]) : patches.put(email, patch[1], body);
      return json(res, status, rest);
    }
    // The picture of a frozen card (frozen.js), in pieces.
    const still = /^\/desk\/api\/frozen\/([a-z0-9][a-z0-9-]{0,39})$/.exec(p);
    if (frozen && still && ['GET', 'PUT'].includes(req.method)) {
      const n = (k) => Number(url.searchParams.get(k) ?? NaN);
      if (req.method === 'PUT') {
        const { status, ...rest } = frozen.put(
          email,
          still[1],
          n('at'),
          n('from'),
          n('of'),
          await readRaw(req, MAX_BODY, 'Send at most 64 KB at once.'),
        );
        return json(res, status, rest);
      }
      const r = frozen.get(email, still[1], n('at'));
      if (!r) throw new Http(404, 'There’s no picture of that card.');
      res.writeHead(200, {
        'Content-Type': r.kind,
        'Content-Length': r.bytes.length,
        'Cache-Control': 'private, max-age=31536000, immutable',
        'X-Content-Type-Options': 'nosniff',
        'Content-Security-Policy': "default-src 'none'; sandbox",
        'Cross-Origin-Resource-Policy': 'same-origin',
      });
      return void res.end(r.bytes);
    }
    // What changed on one of Hetu's own kinds of card, and what's coming (hetu-story.js). What was asked for and the pull requests are the owner's.
    const told = /^\/desk\/api\/hetu-story\/([a-z]{1,20})(\/coming)?$/.exec(p);
    if (hetuStory && told && req.method === 'GET') {
      const owner = auth.isOwner(email);
      if (!told[2]) return json(res, 200, { ok: true, line: hetuStory.of(told[1], owner) });
      if (!owner) throw new Http(404, 'Not found');
      return json(res, 200, { ok: true, ...(await hetuStory.coming(email, told[1])) });
    }
    // The docs for whoever makes cards (docs.js), all at once: the window looks through them by itself.
    if (made && p === '/desk/api/docs' && req.method === 'GET') {
      if (!auth.isOwner(email)) throw new Http(404, 'Not found');
      return json(res, 200, { pages: PAGES });
    }
    return NEXT;
  };
}
