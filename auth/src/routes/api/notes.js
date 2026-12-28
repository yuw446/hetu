// Notes, and the files in them.
import { unread } from '../../boards/unread.js';
import { Http, readRaw, NEXT } from '../../system/web.js';

export function makeNotes(hetu) {
  const { desk, fetchImpl, pieces, attached, friends, visitors, notesFor, mayTouch } = hetu;
  return async (req, res, url, p, email) => {
    if (p === '/desk/api/notes' || p.startsWith('/desk/api/notes/')) {
      if (!notesFor(email)) throw new Http(404, 'Notes aren’t set up here.');
      const rest = p.slice('/desk/api/notes'.length);
      if (
        !/^(\/[A-Za-z0-9]{4,64}(\/(history|versions\/\d{1,6}|restore|bin|unbin|order|entries|keep|draft|link))?)?$/.test(
          rest,
        )
      )
        throw new Http(404, 'Not found');
      let body = req.method === 'GET' ? undefined : await readRaw(req, 1024 * 1024);
      // Only a program's save says where it comes from (opened.js): of one job's versions just the newest stay, so a page could push them out.
      if (body?.length) {
        let b;
        try {
          b = JSON.parse(body.toString('utf8'));
        } catch {
          throw new Http(400, 'That isn’t JSON.');
        }
        if (b && typeof b === 'object') {
          delete b.from;
          // The text of a file, to be opened as a note (desk/cards/opening.js). Until the board says so nothing ties the two, so a file no AI may read gets none.
          if (b.of !== undefined && unread(desk, email).notes.has(b.of))
            throw new Http(423, 'This file is private, so it stays on its File card.');
          delete b.of;
        }
        body = JSON.stringify(b);
      }
      if (req.method !== 'GET' && rest) mayTouch(desk.locks.piece(email, rest.split('/')[1]));
      let r;
      try {
        r = await fetchImpl(`${pieces.url}/desk/notes${rest}${url.search}`, {
          method: req.method,
          body,
          headers: {
            authorization: `Bearer ${pieces.token}`,
            'x-pieces-email': email,
            ...(body ? { 'content-type': 'application/json' } : {}),
          },
          signal: AbortSignal.timeout(10000),
        });
      } catch {
        throw new Http(502, 'Notes can’t be reached just now.');
      }
      const text = await r.text();
      if (r.ok && req.method !== 'GET' && rest) friends?.noteSaved(email, rest.split('/')[1]); // who watches it live sees it now
      res.writeHead(r.status, {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
      });
      // Who wrote a version is an id where a friend did (friends/visitors.js). Its owner sees whose.
      return res.end(
        text.replace(/"visitor:([0-9a-f]{12})"/g, (_, id) =>
          JSON.stringify(visitors?.nameOf(email, id) ?? 'A visitor'),
        ),
      );
    }
    // Files in notes (files.js here, and in pieces, which keeps them). The parts of a file are passed on as they come. The other
    // addresses under /desk/api/files/ are for board files (boardfile.js), further down.
    if (p === '/desk/api/files' || p.startsWith('/desk/api/files/uploads/')) {
      if (!notesFor(email)) throw new Http(404, 'Notes aren’t set up here.');
      return attached.upload(req, res, email, p.slice('/desk/api/files'.length), url.searchParams.get('at'));
    }
    return NEXT;
  };
}
