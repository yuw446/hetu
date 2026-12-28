// Semantic and Picture cards, and styles.
import fs from 'node:fs';
import { pipeline } from 'node:stream';
import { FORMS } from '../../cards/sends.js';
import { Http, MAX_BODY, readBody, readRaw, json, giveFile, NEXT } from '../../system/web.js';

export function makeAiCards(hetu) {
  const { auth, ai, desk, judge, sends, shots, styles, trail, webbed, aiFor, keysFor, shotsFor, sure, mayTouch } = hetu;
  return async (req, res, url, p, email) => {
    // Reading and searching the web, in Settings under Sites (cards/web-page.js, web-search.js): the owner's switch for everyone, and whose key each person searches with.
    if (['/desk/api/web', '/desk/api/web/people'].includes(p)) {
      if (!webbed || !auth.isOwner(email)) throw new Http(404, 'Not found');
      const people = auth.sharing.guests();
      if (req.method === 'PUT' && p === '/desk/api/web') webbed.pages.setAll(email, (await readBody(req))?.on === true);
      else if (req.method === 'PUT') {
        const b = (await readBody(req)) || {},
          whom = String(b.email ?? '').toLowerCase();
        if (!people.includes(whom)) throw new Http(404, 'There’s nobody here by that address.');
        if (b.way === 'mine') sure(req, 'runs', whom); // it spends the owner's money
        const r = webbed.searches.setPerson(email, whom, b.way);
        if (r.error) throw new Http(r.status, r.error);
      } else if (req.method !== 'GET') throw new Http(404, 'Not found');
      return json(res, 200, { on: !webbed.pages.isOff(), ...webbed.searches.settings(email, people) });
    }
    // Semantic cards (ai.js): a board's cards and how far they are, saving one, its past runs, and starting or stopping a chain.
    if (p === '/desk/api/ai' || p.startsWith('/desk/api/ai/')) {
      if (!aiFor(email)) throw new Http(404, 'Semantic cards aren’t set up here.');
      const answer = ({ status, ...rest }) => json(res, status, rest);
      if (p === '/desk/api/ai' && req.method === 'GET') return answer(ai.state(email, url.searchParams.get('board')));
      if (p === '/desk/api/ai/check' && req.method === 'GET')
        return answer(ai.check(email, url.searchParams.get('board'), url.searchParams.get('card')));
      if (p === '/desk/api/ai/watch' && req.method === 'GET') {
        // Held open while the board's cards are at work, for what an AI writes to show as it's written.
        let stop = null;
        const first = [],
          tell = (x) => (res.headersSent ? res.write(`data: ${JSON.stringify(x)}\n\n`) : first.push(x));
        if (!(stop = ai.watch(email, url.searchParams.get('board'), tell)))
          throw new Http(429, 'Too many pages are watching.');
        res.writeHead(200, {
          'Content-Type': 'text/event-stream; charset=utf-8',
          'Cache-Control': 'no-store',
          'X-Accel-Buffering': 'no',
          'X-Content-Type-Options': 'nosniff',
        });
        first.forEach(tell);
        // A page that reads too slowly, or someone who may no longer look, is let go. The page asks again by itself.
        const beat = setInterval(() => {
          if (aiFor(email) && res.writableLength < 1e6) res.write(': still here\n\n');
          else res.destroy();
        }, 20_000);
        beat.unref();
        res.on('error', () => {});
        res.on('close', () => {
          clearInterval(beat);
          stop();
        });
        return;
      }
      // Who runs the AI everywhere (ai-boards.js). Only this page asks for it: no tool of an agent's can.
      if (p === '/desk/api/ai/everywhere' && req.method === 'PUT') {
        const b = await readBody(req);
        if (ai.touched(email, b).some((board) => judge?.rules(email, { board }))) sure(req, 'judge', judge.its(email));
        return answer(await ai.setEverywhere(email, b));
      }
      if (p === '/desk/api/ai/models' && req.method === 'GET')
        return answer(await ai.models(email, url.searchParams.get('who') || 'claude'));
      if (p === '/desk/api/ai/run' && req.method === 'POST') {
        const b = (await readBody(req)) || {};
        return answer(
          ai.run(email, b.board, b.from, 'you', b.text, b.again ?? null, b.outlet, b.pictures, undefined, {
            approve: b.approve,
            goOn: b.goOn === true,
            busy: b.busy,
          }),
        );
      }
      // A few more runs once the day's are used up (ai-more.js). Whether that's asked at all comes first, so a check isn't spent on nothing.
      if (p === '/desk/api/ai/more' && req.method === 'POST') {
        if (!ai.asksRuns(email)) throw new Http(409, 'There are AI runs left already.');
        return answer(ai.allowRuns(email, sure(req, 'runs')));
      }
      // A still for a Semantic card, in pieces (ai.js), and which waiting card it's for.
      const pic = /^\/desk\/api\/ai\/pictures\/([a-z0-9]{16,40})$/.exec(p);
      if (pic && req.method === 'PUT')
        return answer(
          ai.picture(
            email,
            pic[1],
            Number(url.searchParams.get('piece')),
            Number(url.searchParams.get('of')),
            await readRaw(req, MAX_BODY),
          ),
        );
      // A picture that a Picture card made (pictures.js).
      const drawn = /^\/desk\/api\/ai\/drawn\/([0-9a-f]{32})$/.exec(p);
      if (drawn && req.method === 'GET') {
        const r = ai.drawn(email, drawn[1]);
        if (!r) throw new Http(404, 'That picture isn’t kept any more.');
        res.writeHead(200, {
          'Content-Type': r.kind,
          'Content-Length': r.size,
          'Cache-Control': 'private, max-age=31536000, immutable',
          'X-Content-Type-Options': 'nosniff',
          'Content-Security-Policy': "default-src 'none'; sandbox",
          'Cross-Origin-Resource-Policy': 'same-origin',
        });
        return void pipeline(fs.createReadStream(r.path), res, () => {}); // bit by bit: a page may ask for many at once
      }
      if (p === '/desk/api/ai/give' && req.method === 'POST') {
        const b = (await readBody(req)) || {};
        return answer(ai.give(email, b.board, b.card, b.picture, b.from));
      }
      if (p === '/desk/api/ai/stop' && req.method === 'POST') {
        const b = (await readBody(req)) || {},
          cards = Array.isArray(b.cards) ? b.cards.filter((x) => typeof x === 'string').slice(0, 500) : null;
        if (b.all !== true) return answer(ai.stop(email, b.board, b.card || null));
        // Video cards aren't steps of a chain, but "all" is all. Asking Google to stop can take a while, and the card shows how that went.
        if (shotsFor(email))
          for (const p of desk.list(email).find((x) => x.id === b.board)?.layout.panes || [])
            if (p.app === 'shot' && (!cards || cards.includes(p.id)))
              shots.stop(email, p.id).catch((err) => console.error('video card:', String(err.message || err)));
        return answer(ai.stopAll(email, b.board, cards));
      }
      if (p === '/desk/api/ai/decide' && req.method === 'POST') {
        const b = (await readBody(req)) || {};
        // An API call that changes something, or has a key: who says yes is checked, as where a key is allowed.
        if (b.yes === true && ai.waiting(email).some((x) => x.card === b.card && (x.key || x.does !== 'GET')))
          sure(req, 'api', String(b.card));
        return answer(
          await ai.decide(
            email,
            b.board,
            b.card,
            b.chain,
            b.yes === true,
            b.text ?? null,
            String(b.n ?? ''),
            b.approve,
            b.once === true,
          ),
        );
      }
      const hook = /^\/desk\/api\/ai\/cards\/([a-z0-9-]{1,40})\/hook$/.exec(p);
      if (hook && req.method === 'POST') {
        const b = (await readBody(req)) || {};
        mayTouch(desk.locks.card(email, hook[1]));
        if (b.fresh === true || !ai.hooked(email, hook[1])) sure(req, 'hook', hook[1]);
        return answer(ai.hook(email, b.board, hook[1], b.fresh === true));
      }
      // The yes to the address on a Web page card (cards/web-page.js). Only this page gives it: no tool of an agent's can.
      const web = /^\/desk\/api\/ai\/cards\/([a-z0-9-]{1,40})\/page$/.exec(p);
      if (web && req.method === 'DELETE') return answer(webbed.pages.takeBack(email, web[1]));
      if (web && req.method === 'PUT') {
        const b = (await readBody(req)) || {};
        mayTouch(desk.locks.card(email, web[1]));
        return answer(webbed.pages.allow(email, web[1], String(b.url ?? '')));
      }
      // The yes to the words on a Search card, and to a Semantic card choosing its own (cards/web-search.js). Only this page gives these too.
      const seek = /^\/desk\/api\/ai\/cards\/([a-z0-9-]{1,40})\/search$/.exec(p);
      if (seek && webbed && req.method === 'DELETE') return answer(webbed.searches.takeBack(email, seek[1]));
      if (seek && webbed && req.method === 'PUT') {
        const b = (await readBody(req)) || {};
        mayTouch(desk.locks.card(email, seek[1]));
        return answer(
          b.words !== undefined
            ? webbed.searches.source.allow(email, seek[1], String(b.words))
            : webbed.searches.set(email, seek[1], b.on === true, String(b.ask ?? '')),
        );
      }
      // Where a Send webhook card sends to (sends.js): it goes in here, and only its host and its end come out.
      const to = /^\/desk\/api\/ai\/cards\/([a-z0-9-]{1,40})\/address$/.exec(p);
      if (to && ['PUT', 'DELETE'].includes(req.method)) {
        if (!sends || !auth.isOwner(email))
          throw new Http(403, 'Send webhook cards are for whoever this Hetu belongs to.');
        const b = (await readBody(req)) || {},
          note = { who: email, card: to[1] };
        if (
          !desk
            .list(email)
            .some((x) => x.id === b.board && x.layout.panes.some((y) => y.id === to[1] && y.app === 'send'))
        )
          throw new Http(404, 'That card isn’t on this board any more.');
        if (req.method === 'DELETE')
          return answer(
            await trail.around({ do: 'address-removed', ...note }, () => sends.remove(email, to[1]), {
              safer: true,
              kind: 'grant',
            }),
          );
        mayTouch(desk.locks.card(email, to[1]));
        if (b.form !== undefined)
          return answer(
            await trail.around(
              { do: 'address-form', ...note, ...(FORMS.includes(b.form) ? { form: b.form } : {}) },
              () => sends.dress(email, to[1], b.form),
              { kind: 'grant' },
            ),
          );
        return answer(
          await trail.around(
            { do: 'address-set', ...note, ...sure(req, 'address', to[1]) },
            () => sends.set(email, to[1], b.address),
            { kind: 'grant' },
          ),
        );
      }
      // What a Job card is for, and its Start and Stop (job-cards.js). Start lets an agent run by itself, so it's checked who it is.
      const work = /^\/desk\/api\/ai\/cards\/([a-z0-9-]{1,40})\/job$/.exec(p);
      if (work && req.method === 'POST') {
        const b = (await readBody(req)) || {};
        if (b.do !== 'stop') mayTouch(desk.locks.card(email, work[1]));
        if (b.do === 'start') sure(req, 'job', work[1]);
        return answer(ai.job(email, work[1], b));
      }
      const back = /^\/desk\/api\/ai\/cards\/([a-z0-9-]{1,40})\/answer$/.exec(p);
      if (back && req.method === 'PUT') return answer(ai.putBack(email, back[1], (await readBody(req))?.run));
      const card = /^\/desk\/api\/ai\/cards\/([a-z0-9-]{1,40})(\/history)?$/.exec(p);
      if (card && !card[2] && req.method === 'PUT' && judge?.rules(email, { card: card[1] }))
        sure(req, 'judge', judge.its(email));
      if (card && !card[2] && req.method === 'PUT') {
        const b = (await readBody(req)) || {},
          save = () => ai.save(email, card[1], b);
        return answer(webbed ? webbed.searches.around(email, card[1], save) : save());
      }
      if (card?.[2] && req.method === 'GET') return json(res, 200, { runs: ai.history(email, card[1]) });
      throw new Http(404, 'Not found');
    }
    // Style cards (styles.js): what's on one, and its pictures. For whoever has Picture cards: anyone who can save a key.
    if (p.startsWith('/desk/api/styles/')) {
      if (!styles || !keysFor(email)) throw new Http(404, 'Style cards aren’t set up for you here.');
      const answer = ({ status, ...rest }) => json(res, status, rest),
        f = /^\/desk\/api\/styles\/file\/([0-9a-f]{32})$/.exec(p);
      if (f && req.method === 'GET') return giveFile(req, res, styles.file(email, f[1]));
      const [, card, ref] =
        /^\/desk\/api\/styles\/cards\/([a-z0-9][a-z0-9-]{0,39})(?:\/refs\/([0-9a-f]{32}))?$/.exec(p) || [];
      if (!card) throw new Http(404, 'Not found');
      if (!ref && req.method === 'GET') return answer(styles.state(email, card));
      if (!['PUT', ...(ref ? ['DELETE'] : [])].includes(req.method)) throw new Http(405, 'Not that way.');
      mayTouch(desk.locks.card(email, card));
      const n = (k) => Number(url.searchParams.get(k) ?? NaN);
      return answer(
        !ref
          ? styles.save(email, card, await readBody(req))
          : req.method === 'DELETE'
            ? styles.dropRef(email, card, ref)
            : styles.addRef(email, card, ref, n('from'), n('of'), await readRaw(req, MAX_BODY)),
      );
    }
    return NEXT;
  };
}
