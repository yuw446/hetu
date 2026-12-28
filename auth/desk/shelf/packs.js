// A pack from the shelf, opened on a desk by an address: /?pack=<its name>&release=<the SHA-256 of one of its files>, or without a release for the newest.
//
// The address says nothing of where the file is. This Hetu knows one shelf (S.shelf, from its own settings: src/shelf/packs.js), and the page's
// connect-src has no other address. This browser fetches the file, not the server. It has to be on the shelf's own list, and to have the
// hash it's asked for by. After that it's a stranger's file like any other: checked again, shown, and added only by a press (openInstall in boards/boardfile.js).
import { PACK, RELEASE } from '../shared/links.js';
import { sendUp } from '../boards/file-up.js';

const MAX_LIST = 200_000, // bytes
  MAX_PACK = 12_000_000, // as for a file somebody chooses (boards/file-up.js)
  PATIENCE = 30_000; // ms

const hex = (bytes) => [...new Uint8Array(bytes)].map((n) => n.toString(16).padStart(2, '0')).join('');

/** What's at an address of the shelf, as bytes, or null. They're counted as they come: what a server says of a file's length needn't be so. */
export async function bytesAt(address, most, { fetchImpl = fetch } = {}) {
  try {
    const r = await fetchImpl(address, {
      credentials: 'omit',
      redirect: 'error',
      referrerPolicy: 'no-referrer',
      cache: 'no-cache',
      signal: AbortSignal.timeout(PATIENCE),
    });
    if (!r.ok || !r.body) return null;
    const pieces = [],
      reader = r.body.getReader();
    let size = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > most) {
        reader.cancel().catch(() => {});
        return null;
      }
      pieces.push(value);
    }
    return new Uint8Array(await new Blob(pieces).arrayBuffer());
  } catch {
    return null;
  }
}

/** The shelf's list, of which only what has the right form counts: Map of a pack's name → its releases, the newest last. */
export function readList(text) {
  let said;
  try {
    said = JSON.parse(text);
  } catch {
    return null;
  }
  if (!Array.isArray(said?.packs)) return null;
  return new Map(
    said.packs
      .filter((x) => typeof x?.pack === 'string' && PACK.test(x.pack) && Array.isArray(x.releases))
      .map((x) => [
        x.pack,
        x.releases.filter(
          (r) => typeof r?.release === 'string' && RELEASE.test(r.release) && Number.isInteger(r.n) && r.n > 0,
        ),
      ]),
  );
}

/** How a shelf is called: its address without https:// or the slash at its end. */
export const nameOf = (shelf) => shelf.replace(/^https?:\/\//, '').replace(/\/$/, '');

/** Fetch a pack. Answers { bytes, from: { shelf, n, note } }, note being what to know about it, or { error }. */
export async function fetchPack(shelf, { pack, release }, { fetchImpl = fetch } = {}) {
  const at = nameOf(shelf),
    list = await bytesAt(`${shelf}list.json`, MAX_LIST, { fetchImpl }),
    packs = list && readList(new TextDecoder().decode(list));
  if (!packs) return { error: `The shelf at ${at} didn’t answer. Try again in a moment.` };
  const releases = packs.get(pack) || [],
    wanted = release ? releases.find((r) => r.release === release) : releases.at(-1),
    it = wanted || releases.at(-1);
  if (!it) return { error: `That pack isn’t on the shelf at ${at} any more.` };
  const bytes = await bytesAt(`${shelf}${pack}/${it.release.slice(0, 16)}.hetu.json`, MAX_PACK, { fetchImpl });
  if (!bytes) return { error: 'The pack didn’t arrive. Try again in a moment.' };
  if (hex(await crypto.subtle.digest('SHA-256', bytes)) !== it.release)
    return { error: 'What arrived isn’t the pack on the shelf’s list, so Hetu didn’t open it.' };
  return {
    bytes,
    from: {
      shelf: at,
      n: it.n,
      note: wanted ? '' : 'The release you came for isn’t on the shelf any more. This is the newest one.',
    },
  };
}

/** Fetch it and show it in the window that installs boards. */
export async function openPack({ S, flash, installBoard }, asked) {
  if (S.home) return flash('Packs go on your desk online.');
  if (S.profile === 'work') return flash('Packs go on your own desk. Open your personal profile first.');
  if (!S.shelf) return flash('This Hetu takes no packs from a shelf.');
  const slow = setTimeout(() => flash('Getting the pack…'), 700),
    got = await fetchPack(S.shelf, asked);
  clearTimeout(slow);
  if (got.error) return flash(got.error);
  const { id, error } = await sendUp(new Blob([got.bytes]).stream(), 'a pack');
  if (error) return flash(error);
  await installBoard(id, got.from);
}
