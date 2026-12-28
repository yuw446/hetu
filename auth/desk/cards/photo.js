// A photo of theirs on its way to the server: made smaller here, which also leaves out where it was taken, and sent in pieces, since nginx lets 64 KB through at once.
const PIECE = 48 * 1024;

/** A new id, as the server takes them: 32 hex digits. */
export const photoId = () =>
  [...crypto.getRandomValues(new Uint8Array(16))].map((n) => n.toString(16).padStart(2, '0')).join('');

/** The picture in a file as a JPEG, at most long pixels along its longer side and most bytes large. Null when it can't be read as a picture. */
export async function shrink(file, long, most) {
  try {
    const all = await createImageBitmap(file),
      k = Math.min(1, long / Math.max(all.width, all.height)),
      c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(all.width * k));
    c.height = Math.max(1, Math.round(all.height * k));
    const g = c.getContext('2d');
    g.fillStyle = '#fff';
    g.fillRect(0, 0, c.width, c.height);
    g.drawImage(all, 0, 0, c.width, c.height);
    all.close();
    let blob = null;
    for (const q of [0.85, 0.7, 0.5]) {
      blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', q));
      if (!blob || blob.size <= most) break;
    }
    return blob;
  } catch {
    return null;
  }
}
export const unread = (file) => `${file.name || 'That file'} can’t be read as a picture. Try a JPEG or a PNG.`;

/** Send it: put(piece, from) sends one and answers { ok, code, error }. A piece that doesn't get through is sent again a few times. Answers what went wrong, or ''. */
export async function sendPieces(blob, put) {
  for (let from = 0; from < blob.size; from += PIECE)
    for (let n = 0; ; n++) {
      const r = await put(blob.slice(from, from + PIECE), from);
      if (r.ok) break;
      if (n >= 3 || (r.code && r.code !== 429 && r.code < 500)) return r.error;
      await new Promise((next) => setTimeout(next, 700 * (n + 1)));
    }
  return '';
}
