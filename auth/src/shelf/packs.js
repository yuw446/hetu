// The shelf: boards to take home, each with its page, on a public page (shelf-page.js), at the addresses in ../routes/shelf.js.
//
// A pack is a board file that comes with Hetu's code, in packs/, as the boards in ../boards/ours.js do: there's no upload. A new pack, or a new release of one,
// is a file more here and a line in PACKS. A file that's out never changes, since whoever installs it asks for it by its hash. To take a release off,
// take its line out: it's served no more, and an old link to it shows the newest one.
//
// The shelf is off until SHELF=1. SHELF_FROM is another thing: which shelf's packs this Hetu opens (shelfFrom).
import crypto from 'node:crypto';
import fs from 'node:fs';
import { labelFor } from '../../desk/cards/kinds.js';
import { packLabels } from '../../desk/shelf/pack-labels.js';

const HERE = new URL('./packs/', import.meta.url);
/** Where Hetus take packs from, unless their settings say otherwise. */
export const FRANS = 'https://hetu.home.test/shelf/';

/**
 * The packs, in the order the shelf has them. key: small letters only, and none that ours.js has. about: what's said beside its picture.
 * releases: the newest last, n counting up and never used again. known: whoever runs this Hetu wrote or read the code in exactly that file (labels.md); without it the
 * shelf doesn't say that all of it runs in the browser. pictures: packs/<key>-<light or dark>.webp.
 */
const PACKS = [
  {
    key: 'starter',
    about:
      'Your webcam, a microphone and a slow wave move the letters, the pixels and the pitch. It comes plugged in and ready.',
    releases: [{ n: 1, file: 'starter-1.hetu.json', says: 'The first one', known: true }],
  },
];

/** What SHELF_FROM means: the address of the one shelf this Hetu opens packs from, or '' for none. It has to be a plain https address, as it goes in the desk's connect-src. local: http://localhost counts too, for trying it. */
export function shelfFrom(said, { local = false } = {}) {
  const text = String(said ?? '').trim();
  if (!text) return FRANS;
  if (text === 'off') return '';
  const u = URL.canParse(text) ? new URL(text) : null,
    plain =
      u &&
      !u.username &&
      !u.password &&
      !u.search &&
      !u.hash &&
      /^[a-z0-9.-]+(:\d+)?$/.test(u.host) &&
      (u.protocol === 'https:' || (local && u.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(u.hostname)));
  if (!plain) throw new Error('SHELF_FROM must be an https address, such as https://hetu.home.test/shelf/, or off');
  return `${u.origin}${u.pathname.replace(/\/*$/, '/')}`;
}

/** One release with what the page says of it, all worked out from its file. read: of ../boards/boardfile.js. */
function release(x, r, read) {
  const text = fs.readFileSync(new URL(r.file, HERE), 'utf8'),
    { doc } = read(text),
    hash = crypto.hash('sha256', text),
    cards = doc.boards.flatMap((b) => b.cards);
  return {
    ...r,
    text,
    hash,
    path: `/shelf/${x.key}/${hash.slice(0, 16)}.hetu.json`,
    name: doc.boards[0].name,
    icon: doc.boards[0].icon || 'board',
    colour: doc.boards[0].colour || 'violet',
    by: doc.by,
    labels: packLabels(doc),
    code: doc.code.map((a) => ({
      name: a.name,
      about: a.about,
      icon: a.icon,
      colour: a.colour,
      text: a.code.join('\n'),
    })),
    own: [...new Set(cards.filter((c) => c.kind !== 'made').map((c) => labelFor(c.app || c.kind)))],
  };
}

/** files: ../boards/boardfile.js. */
export function makePacks({ files, packs = PACKS }) {
  let made = null;
  /** The packs on the shelf, read when somebody first asks: [{ key, about, releases, now }], now being the newest release. */
  const all = () =>
    (made ||= packs
      .map((x) => ({ ...x, releases: x.releases.map((r) => release(x, r, files.read)) }))
      .filter((x) => x.releases.length)
      .map((x) => ({ ...x, now: x.releases.at(-1) })));
  const one = (key) => all().find((x) => x.key === key);
  /** What another Hetu reads (desk/shelf/packs.js). */
  const list = () => ({
    packs: all().map((x) => ({
      pack: x.key,
      name: x.now.name,
      releases: x.releases.map(({ n, hash }) => ({ release: hash, n })),
    })),
  });
  /** The file at an address, or undefined. */
  const fileAt = (path) =>
    all()
      .flatMap((x) => x.releases)
      .find((r) => r.path === path);
  /** For the visitors' desk (../boards/shown.js), where only code that's known may play. */
  const toPlay = () =>
    all()
      .filter((x) => x.now.known)
      .map((x) => ({ key: x.key, name: x.now.name, about: x.about, icon: x.now.icon, text: x.now.text, asked: true }));
  return { all, one, list, fileAt, toPlay };
}
