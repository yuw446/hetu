// Boards that live on this computer alone, for someone without an account: the second kind of folder that index.js opens (--mine). Nothing here came
// from a Hetu or goes to one, so there's no copy to compare with, as in store.js. The person here is made up, once for each folder.
//
// A board saved as a file by someone who wasn't signed in (desk/boards/local.js) can be opened here. It counts as a stranger's, since nobody can tell whose
// file it is: it gets new ids, nothing in it is on or folded away, only kinds of cards that a visitor can make come along, and of the custom
// cards only Hetu's own, with the code this program carries and never code from the file. Its boards and cards are marked (desk.given), and so are copies of them.
import crypto from 'node:crypto';
import fs from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { addCopy, clean } from '../desk/boards/local.js';
import { MAX_BOARDS } from '../desk/boards/layout.js';
import { dressOf } from '../desk/cards/dress.js';
import { makeBoardFiles } from '../src/boards/boardfile.js';
import { makeDesk } from '../src/boards/desk.js';
import { OURS } from '../src/boards/ours.js';
import { idOf } from '../src/boards/shown.js';
import { Invalid } from '../../pieces/src/store.js';
import { makePatches } from '../src/cards/patches.js';
import { makeMade } from '../src/custom/made.js';

const MAX_FILE = 60 * 1024 * 1024, // as in desk/boards/local.js
  ME = 'me@this-computer.invalid',
  NAME = 'this computer';
/** The kinds a visitor's board can have (desk/cards/adding.js), besides Hetu's own custom cards. */
export const OPEN_KINDS = new Set(
  `note folder ai button camera screen media capture filter lights mic mouse slider wave range midi piano osc env tone scope spectrum volume pads sample`.split(
    ' ',
  ),
);
class No extends Error {}

/** Whose the notes and boards are. */
export const owner = () => ME;

/** The custom cards on the boards that visitors get, by the id a visitor's board knows them by: id → { name, about, code, … }. Made on a desk of nobody's, as in shown.js. */
async function ownCards() {
  const db = new DatabaseSync(':memory:'),
    who = 'nobody@localhost',
    all = new Map();
  try {
    const desk = makeDesk({ db }),
      made = makeMade({ db, desk }),
      files = makeBoardFiles({ db, desk, made, patches: makePatches({ db, desk }) });
    for (const x of OURS.filter((o) => o.start)) {
      const had = new Set(made.list(who).map((a) => a.id)),
        r = await files.ours(who, x.text);
      if (r.status !== 200) throw new Error(`${x.key}: ${r.error}`);
      for (const { id } of made.list(who).filter((a) => !had.has(a.id))) {
        const a = made.get(who, id),
          { name, about, code, hosts, ports } = a;
        all.set(idOf(x.key, name), {
          name,
          about,
          code,
          hosts,
          ports,
          dress: dressOf(a),
          howto: made.howto(who, id).text,
          howtoBy: 'you',
        });
      }
    }
  } finally {
    db.close();
  }
  return all;
}

/** Read a file the person chose, whole. */
function readFile(at) {
  let fd;
  try {
    fd = fs.openSync(at, fs.constants.O_RDONLY | (fs.constants.O_NONBLOCK || 0)); // a pipe would hold everything up
  } catch {
    throw new No('That file can’t be read.');
  }
  try {
    const s = fs.fstatSync(fd);
    if (!s.isFile()) throw new No('That isn’t a file.');
    if (s.size > MAX_FILE) throw new No('That file is too big to be a board saved from Hetu.');
    return JSON.parse(fs.readFileSync(fd, 'utf8'));
  } catch (e) {
    if (e instanceof No) throw e;
    throw new No('That isn’t a board saved from Hetu.');
  } finally {
    fs.closeSync(fd);
  }
}

/** desk, made, ai: Hetu's own (src/). notes: notes.js. Answers what store.js answers, and take(path). */
export function makeMine({ db, desk, made, ai, notes, now = Date.now }) {
  db.exec(`CREATE TABLE IF NOT EXISTS home_mine (one INTEGER PRIMARY KEY CHECK (one = 1), computer TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS home_files (card TEXT PRIMARY KEY, at INTEGER NOT NULL)`);
  db.prepare('INSERT OR IGNORE INTO home_mine (one, computer) VALUES (1, ?)').run(
    `pc-${crypto.randomBytes(4).toString('hex')}`,
  );
  const { computer } = db.prepare('SELECT computer FROM home_mine').get(),
    q = {
      file: db.prepare('INSERT OR REPLACE INTO home_files (card, at) VALUES (?, ?)'),
      came: db.prepare('SELECT at FROM home_files WHERE card = ?'),
      answer: db.prepare('UPDATE desk_ai SET answer = ?, answered_at = ?, who = ? WHERE email = ? AND card = ?'),
    };
  let cards = null, // Hetu's own, read once
    trouble = [];

  /** Bring in the boards of a file. Answers { board: the id of the first } or { error }. */
  let turn = Promise.resolve();
  const take = (at) => (turn = turn.then(() => bring(at)));
  async function bring(at) {
    const added = [];
    try {
      const doc = readFile(at);
      if (doc?.format === 'hetu-board')
        throw new No(
          'That board was exported from someone’s Hetu, and may have code of theirs. Open it in a Hetu you’re signed in to.',
        );
      if (!doc?.hetu || !clean(doc).boards.length) throw new No('That isn’t a board saved from Hetu.');
      const had = desk.list(ME),
        here = { boards: had, notes: [], cards: {}, made: {} },
        { boards, notes: itsNotes, cards: asks, made: kept } = addCopy(here, doc),
        news = boards.slice(had.length);
      if (boards.length > MAX_BOARDS) throw new No(`${MAX_BOARDS} boards is the most. Delete some first.`);
      // Of the custom cards only Hetu's own, by their ids for visitors.
      const wanted = new Set(news.flatMap((b) => b.layout.panes.filter((p) => p.app === 'made').map((p) => p.made))),
        ids = new Map();
      if (wanted.size) cards ??= await ownCards();
      for (const id of wanted) {
        const a = cards.get(id),
          r = a && (await made.bringBack(ME, '', a));
        if (r && r.status !== 200) throw new No(`“${a.name}” can’t be added. ${r.error}`);
        if (r) ids.set(id, r.made.id);
      }
      const noted = new Map();
      for (const n of itsNotes)
        if (!n.binned) {
          noted.set(n.id, notes.add(n));
          added.push(noted.get(n.id));
        }
      let left = 0;
      const stays = (p) => (p.app === 'made' ? ids.has(p.made) : OPEN_KINDS.has(p.app));
      const done = (r) => {
        if (r.status !== 200) throw new No(r.error || 'That board can’t be saved here.');
      };
      db.exec('SAVEPOINT file');
      try {
        for (const b of news) {
          const panes = b.layout.panes.filter(stays).map(({ on: _, ...p }) => ({
              ...p,
              ...(p.app === 'made' ? { made: ids.get(p.made) } : {}),
              ...(noted.has(p.piece) ? { piece: noted.get(p.piece) } : {}),
            })),
            there = new Set(panes.map((p) => p.id));
          left += b.layout.panes.length - panes.length;
          for (const p of panes) if (asks[p.id]) done(ai.save(ME, p.id, { ask: asks[p.id].ask }, { quiet: true }));
          done(
            desk.put(ME, b.id, {
              name: b.name,
              position: b.position,
              layout: {
                ...b.layout,
                panes,
                cables: b.layout.cables.filter((c) => there.has(c.from) && there.has(c.to)),
              },
            }),
          );
          for (const p of panes) {
            q.file.run(p.id, now());
            const { answer, answeredAt, by } = asks[p.id] || {};
            if (answer) q.answer.run(answer, Math.min(answeredAt || 1, now()), by || '', ME, p.id);
            if (p.app === 'made' && kept[p.id]?.state != null)
              done(made.keep(ME, p.id, { state: JSON.stringify(kept[p.id].state) }));
          }
          desk.markGiven(ME, [b.id, ...there]);
        }
        db.exec('RELEASE file');
      } catch (e) {
        db.exec('ROLLBACK TO file; RELEASE file');
        throw e;
      }
      trouble = left
        ? [
            `${left === 1 ? 'One card' : `${left} cards`} of the file you opened can’t work here, so ${left === 1 ? 'it was' : 'they were'} left out.`,
          ]
        : [];
      return { board: news[0].id };
    } catch (e) {
      notes.drop(added);
      if (e instanceof No || e instanceof Invalid) return { error: e.message };
      console.error('file:', String(e?.message || e));
      return { error: 'That file couldn’t be opened here.' };
    }
  }
  /** Whether a card came in a file and hasn't answered here yet, so that its prompt shows first. */
  const unread = (card, answeredAt) => {
    const r = q.came.get(card);
    return !!r && !((answeredAt || 0) > r.at);
  };

  return {
    owner: () => ({ email: ME, computer, name: NAME }),
    empty: () => false,
    look() {},
    end() {},
    again: () => ({ status: 404, error: 'This board is only on this computer.' }),
    /** For the desk, as in store.js. mine: these boards are nowhere else, so they can be made and deleted here. how: after the computer's name in its menu. */
    state: () => ({ mine: true, computer: NAME, how: ', without an account', boards: {}, trouble }),
    take,
    unread,
  };
}
