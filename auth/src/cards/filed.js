// The words in the files of File cards (desk/cards/file.js), as the page read them: a chain of Semantic cards runs here, where
// nothing opens a PDF. One text for each card's note, with the file it was read from. The files are in the pieces service.
import { onlyFile } from '../../desk/cards/file-kinds.js';
import { MAX_TEXT } from '../../desk/cords/patch.js';

export const MAX_WORDS = MAX_TEXT * 6 + 100; // bytes, unpacked
const NOTE = /^[A-Za-z0-9]{4,64}$/,
  FILE = /^[0-9a-f]{16}$/,
  DAY = 24 * 3600_000;

export function makeFiled({ db, desk, now = Date.now }) {
  db.exec(
    'CREATE TABLE IF NOT EXISTS desk_filed (email TEXT NOT NULL, note TEXT NOT NULL, file TEXT NOT NULL, text TEXT NOT NULL, updated_at INTEGER NOT NULL, PRIMARY KEY (email, note))',
  );
  const q = {
    get: db.prepare('SELECT file, text FROM desk_filed WHERE email = ? AND note = ?'),
    all: db.prepare('SELECT note, updated_at FROM desk_filed WHERE email = ?'),
    save: db.prepare(
      'INSERT INTO desk_filed (email, note, file, text, updated_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT(email, note) DO UPDATE SET file = excluded.file, text = excluded.text, updated_at = excluded.updated_at',
    ),
    drop: db.prepare('DELETE FROM desk_filed WHERE email = ? AND note = ?'),
  };
  const who = (email) => String(email).toLowerCase();
  const onBoards = (e) =>
    new Set(
      desk
        .list(e)
        .flatMap((b) => b.layout.panes)
        .filter((p) => p.app === 'file' && p.piece)
        .map((p) => p.piece),
    );
  /** What was read of a card's file: { file, text }, both '' when nothing was yet. */
  function get(email, note) {
    const r = q.get.get(who(email), String(note));
    return { status: 200, file: r?.file || '', text: r?.text || '' };
  }
  function put(email, note, body) {
    const e = who(email);
    if (!NOTE.test(note)) return { status: 404, error: 'There’s no such file.' };
    if (!FILE.test(body?.file ?? '') || typeof body.text !== 'string' || body.text.length > MAX_TEXT)
      return { status: 400, error: 'Send { "file": "<id>", "text": "…" }.' };
    q.save.run(e, note, body.file, body.text, now());
    // A card taken off the boards leaves its text behind for a day. The page reads the file again if it comes back. (A new card's
    // text can be here before its board is saved.)
    const here = onBoards(e);
    for (const r of q.all.all(e)) if (!here.has(r.note) && r.updated_at < now() - DAY) q.drop.run(e, r.note);
    return { status: 200 };
  }
  /** For a chain: the text, or null when the file hasn't been read yet. body: the card's note as it is now, since the words of a file
   *  that was there before aren't this one's. */
  function textOf(email, note, body) {
    const r = q.get.get(who(email), String(note)),
      href = onlyFile(body ?? '')?.href;
    return r && href?.startsWith(`/desk/files/${r.file}/`) ? r.text : null;
  }
  return { get, put, textOf };
}
