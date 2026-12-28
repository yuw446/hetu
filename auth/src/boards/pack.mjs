// Makes the file of a board that comes with Hetu from that board on a test copy, as "Export" does:
//   node src/boards/pack.mjs <the copy's auth.db> <email> "<name of the board>" > src/boards/<key>.hetu.json
// With --saved at the end, what its custom cards saved goes along too: whoever gets the board starts with those settings. Look at them first.
import { DatabaseSync } from 'node:sqlite';
import { makeDesk } from './desk.js';
import { makeMade } from '../custom/made.js';
import { makePatches } from '../cards/patches.js';
import { makeBoardFiles } from './boardfile.js';

const [file, email, name, more] = process.argv.slice(2),
  db = new DatabaseSync(file),
  desk = makeDesk({ db }),
  made = makeMade({ db, desk });
const files = makeBoardFiles({ db, desk, made, patches: makePatches({ db, desk }) }),
  board = desk.list(email).find((b) => b.name === name);
if (!board) throw new Error(`There’s no board called ${name}.`);
const seen = files.look(email, board.id),
  r =
    seen.status === 200
      ? files.make(email, board.id, {
          stamp: seen.stamp,
          by: 'Hetu',
          saved: more === '--saved' ? Object.fromEntries(Object.entries(seen.saves).map(([c, s]) => [c, s.stamp])) : {},
        })
      : seen;
if (r.status !== 200) throw new Error(r.error);
if (seen.skipped.length)
  throw new Error(`These cards can’t go in a file: ${seen.skipped.map((x) => x.kind).join(', ')}`);
process.stdout.write(r.file);
