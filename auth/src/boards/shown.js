// The boards that come with Hetu and are marked start (ours.js), for people who haven't signed in: desk/boards/given.js puts them on their open board.
//
// They're made once from their files, on a desk of nobody's that is thrown away, and then sent as they are to everyone: a script with the
// boards and what's known of their cards, and each card's sealed page. Packs from the shelf come with them, marked asked (src/shelf/packs.js). So nobody's own board or card can be asked for here, and a request costs no work.
import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { copied } from '../../desk/boards/nest.js';
import { headersOf, makeMade } from '../custom/made.js';
import { makePatches } from '../cards/patches.js';
import { zip } from '../system/web.js';
import { makeBoardFiles } from './boardfile.js';
import { makeDesk } from './desk.js';
import { OURS } from './ours.js';

export const SHOWN = '/desk/open/';
const NOBODY = 'nobody@localhost';
const KEPT = 'public, max-age=31536000, immutable'; // each address has the hash of what's at it
const HEAVY = /\bwebgl2?\b|\bwebgpu\b|\bTHREE\b/; // as desk/custom/made.js has it, which reads the code; a visitor's desk isn't sent it
const hash = (...parts) => crypto.hash('sha256', parts.join('\n')).slice(0, 12);
/** A card's id for visitors: the same each time Hetu starts, and in its next version, since their boards keep it. It goes by the card's name in the file. */
export const idOf = (key, name) => `v${hash(key, name)}`;

/** Answers { script, files }: script, the address of the one with the boards. files: path → { search, headers, body }, search being the rest of its address, and the body gzipped. */
export async function makeShown({ ours = OURS.filter((x) => x.start) } = {}) {
  const db = new DatabaseSync(':memory:'),
    desk = makeDesk({ db }),
    made = makeMade({ db, desk }),
    files = makeBoardFiles({ db, desk, made, patches: makePatches({ db, desk }) }),
    out = new Map(),
    boards = [],
    cards = [];
  const put = async (path, search, headers, text) =>
    out.set(path, { search, headers: { ...headers, 'Cache-Control': KEPT }, body: await zip(text, { level: 9 }) });
  try {
    for (const x of ours) {
      const had = new Set(made.list(NOBODY).map((a) => a.id)),
        r = await files.ours(NOBODY, x.text);
      if (r.status !== 200) throw new Error(`${x.key}: ${r.error}`);
      const board = desk.look(NOBODY).find((b) => b.id === r.board),
        // Its cards get the same ids each time too, so the script's address changes only when a board does.
        { layout, ids: panes } = copied(
          board.layout,
          (id) =>
            `p-${hash(
              x.key,
              board.layout.panes.findIndex((p) => p.id === id),
            )}`,
        ),
        ids = new Map();
      const came = made.list(NOBODY).filter((a) => !had.has(a.id));
      for (const about of came.sort((a, b) => (a.name < b.name ? -1 : 1))) {
        const { code, by, hosts, untried, updatedAt, ...a } = made.get(NOBODY, about.id),
          id = idOf(x.key, a.name),
          page = await made.page(NOBODY, about.id, a.version),
          edition = hash(page);
        if (hosts.length) throw new Error(`${x.key}: ${a.name} asks a site, which a visitor’s card can’t`);
        if (cards.some((c) => c.id === id)) throw new Error(`${x.key}: two cards are called ${a.name}`);
        ids.set(about.id, id);
        cards.push({
          ...a,
          id,
          version: 1,
          edition,
          hosts,
          heavy: HEAVY.test(code),
          words: made.howto(NOBODY, about.id).text,
        });
        await put(`${SHOWN}${id}/1`, `?${edition}`, headersOf(page), page);
      }
      const saved = {};
      for (const [was, id] of panes) {
        const p = layout.panes.find((q) => q.id === id);
        if (p.app !== 'made') continue;
        if (!ids.has(p.made)) throw new Error(`${x.key}: a card of another board`);
        const { state } = made.card(NOBODY, was);
        if (state !== null) saved[id] = state;
        p.made = ids.get(p.made);
      }
      boards.push({
        key: x.key,
        name: x.name,
        about: x.about,
        icon: x.icon,
        ...(x.asked ? { asked: true } : {}),
        layout,
        saved,
      });
    }
  } finally {
    db.close();
  }
  const text = `export const boards = ${JSON.stringify(boards)};\nexport const cards = ${JSON.stringify(cards)};\n`,
    script = `${SHOWN}boards-${hash(text)}.js`;
  await put(
    script,
    '',
    { 'Content-Type': 'text/javascript; charset=utf-8', 'X-Content-Type-Options': 'nosniff' },
    text,
  );
  return { script, files: out };
}
