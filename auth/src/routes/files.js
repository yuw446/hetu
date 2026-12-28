// Web pages framed in a card, and the files in notes.
import { FRAME_PATH } from '../cards/pages.js';
import { GUARD } from '../cards/files.js';
import { Http, NEXT } from '../system/web.js';

export function makeFilesOfNotes(hetu) {
  const { desk, pages, attached, notesFor, atDesk } = hetu;
  return async (req, res, url, p) => {
    // The page of ours around a web page on a board (pages.js): only inside the desk.
    if (pages && p === FRAME_PATH && req.method === 'GET') {
      const around =
        atDesk(req) &&
        (req.headers['sec-fetch-dest'] || 'iframe') === 'iframe' &&
        (req.headers['sec-fetch-site'] || 'same-origin') === 'same-origin'
          ? pages.around(url.searchParams.get('u') || '', url.searchParams.get('to') || '')
          : null;
      if (!around) throw new Http(404, 'Not found');
      res.writeHead(200, around.headers);
      return res.end(around.body);
    }
    // A file from a note. The name after its id is only for reading; who may see it is asked every time.
    const file = desk && /^\/desk\/files\/([0-9a-f]{16})\/[^/]{1,1000}$/.exec(p);
    if (file) {
      const email = atDesk(req);
      if (!email || !notesFor(email) || req.method !== 'GET') {
        for (const [k, v] of Object.entries(GUARD)) res.setHeader(k, v);
        throw new Http(!email ? 401 : 404, !email ? 'Sign in first.' : 'Not found');
      }
      return attached.give(req, res, email, file[1]);
    }
    return NEXT;
  };
}
