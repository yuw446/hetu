// A file on its way to this Hetu, gzipped and in pieces, since nginx lets 64 KB through at once (piece in src/boards/boardfile.js): a board's, a package's, or a pack's from the shelf.

const PIECE = 48 * 1024,
  PIECES = 40;

/** Send up a file of what it should be. body: a stream. Answers { id }, or { error }. */
export async function sendUp(body, what = 'a board') {
  const gz = await new Response(body.pipeThrough(new CompressionStream('gzip'))).blob(),
    of = Math.ceil(gz.size / PIECE);
  if (of > PIECES) return { error: `That file is too big to be ${what}.` };
  const id = [...crypto.getRandomValues(new Uint8Array(16))].map((n) => n.toString(16).padStart(2, '0')).join('');
  for (let i = 0; i < of; i++) {
    const r = await fetch(`/desk/api/files/${id}?piece=${i}&of=${of}`, {
      method: 'PUT',
      body: gz.slice(i * PIECE, (i + 1) * PIECE),
    }).catch(() => null);
    if (r?.ok) continue;
    const said = r && (await r.json().catch(() => null))?.error;
    if (r?.status === 413) return { error: `That file is too big to be ${what}.` };
    return { error: said || (r ? 'That didn’t work. Try again in a moment.' : 'You seem to be offline.') };
  }
  return { id };
}

/** Ask for a file, what it should be, and send it up. Answers { id }, { error }, or null when none was chosen. */
export function choose(what = 'a board') {
  return new Promise((done) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.json,application/json';
    input.addEventListener('cancel', () => done(null));
    input.addEventListener('change', async () => {
      const file = input.files[0];
      if (!file) return done(null);
      if (file.size > 12_000_000) return done({ error: `That file is too big to be ${what}.` });
      done(await sendUp(file.stream(), what));
    });
    input.click();
  });
}
