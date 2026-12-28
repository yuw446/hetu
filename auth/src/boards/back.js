// Changes that were made in the copy of a board on a computer (../../home), on their way back to Hetu.
//
// A computer never changes a board. It hands in a set of changes with its own token, for a board that is kept on it, and that set waits here. The owner,
// signed in on the desk, sees what it would do and presses Bring in, or Leave out. Only then is it joined with the board as it is now (joining-back.js),
// all of it or nothing, by the same doors a change on the desk goes through: so limits and sensitive cards count, and the board as it was is a version.
//
// - No tool of an agent's lists, reads or presses this.
// - Nothing starts. A trigger from there is off, runs from there are only past runs, and no code, key, address or yes comes along (back-read.js).
// - A card there can't name what isn't in a copy on that computer: another board, a custom card or a closed card from elsewhere. It would be in the next copy.
// - The next copy says what became of the set (told), so that the computer goes on from there and nothing comes twice.
import crypto from 'node:crypto';
import { promisify } from 'node:util';
import { gunzip } from 'node:zlib';
import { TOP, mostOf } from '../../desk/boards/grow-rules.js';
import { nearSpot } from '../../desk/boards/space.js';
import { MAX_WHOLE, makeBases, pack, unpacked, within } from './back-base.js';
import { makePlan, shown } from './back-plan.js';
import { readBack, shallow } from './back-read.js';
import { makeContent } from './content.js';

export const MAX_PACKED = 4 << 20;
const MAX_WAITING = 20 << 20, // of one person, packed
  AT_ONCE = 200, // changes to a table
  WAITS = 30 * 86400_000, // how long a set waits
  OFTEN = { ms: 600_000, most: 30 }; // sets from one computer
const unpack = promisify(gunzip);
const bad = (error, status = 400) => ({ status, error });

/** reach(email, computer): the ids of all boards in the copies on that computer. keeps(email): which board is kept on which, [{ computer, board }]. The rest are the desk's own parts; without them (in tests) nothing can be brought in. */
export function makeBack({ db, desk, clients, reach, keeps, ai, patches, made, records, copies, now = Date.now }) {
  // sum: of the set, unpacked. doc: the set that waits, packed, as it came. last: how the board was there with the one brought in last, since a later one begins at that or where that one did. froms: the copies the last set began from, which stay (back-base.js). said: { sum, how }, what became of the last.
  db.exec(`CREATE TABLE IF NOT EXISTS desk_back (email TEXT NOT NULL, computer TEXT NOT NULL, board TEXT NOT NULL, sum TEXT NOT NULL, at INTEGER NOT NULL,
      doc BLOB, last BLOB, said TEXT NOT NULL DEFAULT '', froms TEXT NOT NULL DEFAULT '[]', PRIMARY KEY (email, computer, board))`);
  const bases = makeBases({ db, now });
  const q = {
    get: db.prepare('SELECT * FROM desk_back WHERE email = ? AND computer = ? AND board = ?'),
    waiting: db.prepare(
      'SELECT computer, board, sum, at FROM desk_back WHERE email = ? AND doc IS NOT NULL ORDER BY at',
    ),
    room: db.prepare(
      'SELECT COALESCE(SUM(octet_length(doc)), 0) AS n FROM desk_back WHERE email = ? AND NOT (computer = ? AND board = ?)',
    ),
    put: db.prepare(`INSERT INTO desk_back (email, computer, board, sum, at, doc, froms) VALUES (?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT (email, computer, board) DO UPDATE SET sum = excluded.sum, at = excluded.at, doc = excluded.doc, froms = excluded.froms`),
    done: db.prepare(
      'UPDATE desk_back SET doc = NULL, last = ?, said = ? WHERE email = ? AND computer = ? AND board = ?',
    ),
    drop: db.prepare('UPDATE desk_back SET doc = NULL WHERE email = ? AND computer = ? AND board = ?'),
    rows: db.prepare('SELECT computer, board, at, doc IS NOT NULL AS waits FROM desk_back WHERE email = ?'),
    froms: db.prepare('SELECT froms FROM desk_back WHERE email = ? AND computer = ?'),
    forget: db.prepare('DELETE FROM desk_back WHERE email = ? AND computer = ? AND board = ?'),
    given: db.prepare('SELECT DISTINCT computer, board FROM desk_given_copies WHERE email = ?'),
    run: db.prepare(`INSERT INTO desk_ai_runs (email, card, at, ended, why, ask, came_in, answer, problem, said, who, tokens_in, tokens_out, counts)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0)`),
    answer:
      db.prepare(`INSERT INTO desk_ai (email, card, answer, answered_at, who, updated_at) VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT (email, card) DO UPDATE SET answer = excluded.answer, answered_at = excluded.answered_at, who = excluded.who, problem = '', updated_at = excluded.updated_at`),
  };
  const who = (email) => String(email).toLowerCase(),
    contentOf = makeContent(db),
    lastOf = (row) => (row.last && within(row.last, MAX_WHOLE)) || { is: null, size: 0 }; // is: { sum, froms, state }, from back-base.js
  const planOf = makePlan({ db, desk, reach, contentOf, bases });

  // ---------- from the computer ----------
  let reading = 0;
  const sent = new Map(); // computer → when its last ones came
  /** A set, packed. mayKeep: whether that board is kept on that computer. */
  async function take(row, board, packed, mayKeep) {
    const e = who(row.email);
    if (!mayKeep) return bad('That board isn’t kept on this computer.', 404);
    if (reading) return bad('One at a time.', 429); // it's held in memory whole
    const lately = (sent.get(row.id) || []).filter((at) => now() - at < OFTEN.ms);
    if (lately.length >= OFTEN.most) return bad('That’s often. Try again in a few minutes.', 429);
    sent.set(row.id, [...lately, now()]);
    if (q.room.get(e, row.id, board).n + packed.length > MAX_WAITING)
      return bad('Too many changes wait on Hetu already. Bring some in first.', 429);
    reading++;
    let set, sum;
    try {
      const text = await unpack(packed, { maxOutputLength: MAX_WHOLE }),
        had = q.get.get(e, row.id, board);
      sum = crypto.hash('sha256', text); // of the file as it is there, so that computer knows it too
      if (had?.sum === sum && (had.doc || had.said.includes(sum))) return { status: 200 }; // sent twice
      set = shallow(text)
        ? readBack(JSON.parse(text), board, now())
        : { problem: 'That’s too much to take in at once.' };
    } catch (err) {
      return err.code === 'ERR_BUFFER_TOO_LARGE'
        ? bad('That’s too much to take in at once.', 413)
        : bad('That can’t be read as changes to a board.');
    } finally {
      reading--;
    }
    if (set.problem) return bad(set.problem);
    q.put.run(e, row.id, board, sum, now(), packed, JSON.stringify([...new Set(Object.values(set.froms))]));
    return { status: 200, changed: true };
  }
  /** The changes were dropped there. */
  function dropped(row, board) {
    return { status: 200, changed: q.drop.run(who(row.email), row.id, board).changes > 0 };
  }
  /** What became of the last one, for the copy of the board: { sum, how: 'in' | 'out' }, or null. */
  const told = (email, computer, board) => JSON.parse(q.get.get(who(email), computer, board)?.said || 'null');

  // ---------- on the desk ----------
  const tidied = new Map();
  /** The sets that wait: [{ computer, name, board, at, sum }]. */
  function waiting(email) {
    const e = who(email);
    let rows = q.waiting.all(e);
    if (rows.length && now() - (tidied.get(e) || 0) > 60_000) {
      tidied.set(e, now());
      tidy(e);
      rows = q.waiting.all(e);
    }
    if (!rows.length) return [];
    const names = new Map(clients.computers(e).map((c) => [c.id, c.name])),
      there = new Set(desk.look(e).map((b) => b.id));
    return rows
      .filter((r) => names.has(r.computer) && there.has(r.board))
      .map((r) => ({
        computer: r.computer,
        name: names.get(r.computer),
        board: r.board,
        at: r.at,
        sum: r.sum.slice(0, 16),
      }));
  }
  /** What a computer handed in goes with the computer, when it stops keeping that board, and with the board; and a set goes when it has waited too long. */
  function tidy(e) {
    const there = new Set(clients.computers(e).map((c) => c.id)),
      kept = new Set(keeps(e).map((k) => `${k.computer} ${k.board}`)),
      stays = (r) => there.has(r.computer) && kept.has(`${r.computer} ${r.board}`);
    for (const r of q.rows.all(e))
      if (!stays(r)) q.forget.run(e, r.computer, r.board);
      else if (r.waits && now() - r.at > WAITS) q.drop.run(e, r.computer, r.board);
    for (const r of q.given.all(e)) if (!stays(r)) bases.forget(e, r.computer, r.board);
  }
  /** A copy went out to a computer (kept.js). text: as it was sent. */
  function gave(e, computer, board, text, copy) {
    const pinned = new Set(q.froms.all(e, computer).flatMap((r) => JSON.parse(r.froms)));
    bases.gave(e, computer, board, text, copy, pinned);
  }
  /** What bringing it in would do now (back-plan.js), or null when nothing waits. */
  function plan(e, computer, id) {
    const row = q.get.get(e, computer, id);
    if (!row?.doc || !clients.computers(e).some((c) => c.id === computer)) return null;
    const last = lastOf(row);
    return {
      row,
      ...planOf(e, computer, readBack(unpacked(row.doc), id, row.at), last.is, MAX_WHOLE - last.size),
    };
  }

  const GONE = () => bad('Those changes aren’t waiting any more.', 404);
  function look(email, computer, board) {
    const p = plan(who(email), computer, board);
    return p ? { status: 200, ...shown(p) } : GONE();
  }

  /** What a card holds, written by the doors the desk's own changes go through. Answers what's wrong, or ''. */
  function write(e, card, { ask, patch, state }) {
    const no = desk.locks.card(e, card);
    if (no) return no;
    if (ask !== undefined) {
      const r = ai.save(e, card, { ask });
      if (r.error) return r;
    }
    if (patch) {
      const r = patches.put(e, card, JSON.parse(patch));
      if (r.error) return r;
    }
    if (state !== undefined) {
      const had = contentOf(e, card).state !== 'null',
        value = JSON.parse(state);
      const r = !had && value === null ? null : made.replace(e, card, value);
      if (r?.error) return bad(r.error);
    }
    return null;
  }
  /** Rows, a few at a time. Answers how many of them there was no room for, or that were gone. */
  function fill(e, card, changes) {
    const left = new Set();
    for (let i = 0; i < changes.length; i += AT_ONCE) {
      const part = changes.slice(i, i + AT_ONCE),
        r = records.change(e, card, { changes: part });
      if (r.error) throw new No(r);
      const nots = new Map(r.no.map((x) => [x.i, x]));
      for (const [k, c] of part.entries()) {
        const id = c.put || c.drop || c.back || c.column?.id || 'order';
        if (nots.has(k)) left.add(id);
        else left.delete(id); // a row that couldn't come back was made anew
      }
    }
    return left.size;
  }
  class No extends Error {
    constructor(answer) {
      super(answer.error);
      this.answer = answer;
    }
  }
  const sure = (r) => {
    if (r?.error || (r?.status && r.status !== 200))
      throw new No({
        status: r.status || 400,
        error: r.error || 'The board changed meanwhile. Look again.',
        ...(r.locked ? { locked: r.locked } : {}),
      });
    return r;
  };

  /** Bring it in. mark: of what the person was shown. before(board, layout): asked first for each board, and may throw. */
  function bring(email, computer, id, mark, before = () => {}) {
    const e = who(email),
      p = plan(e, computer, id);
    if (!p) return GONE();
    const is = shown(p);
    if (is.mark !== mark) return { ...bad('Something changed since. Look again.', 409), ...is };
    db.exec('SAVEPOINT back');
    try {
      // First of all, so that nothing private is here for a moment without being closed.
      desk.flowed(e, p.flows, p.held);
      const lost = [];
      for (const j of p.joins) {
        before(j.board.id, j.layout);
        const { layout } = j,
          extra = [];
        desk.history.fix(e, j.board.id); // as it was, to go back to
        for (const x of j.beside) {
          const c = sure(copies.copy(e, { board: j.board.id, cards: [x.card] })),
            [pane] = c.panes;
          extra.push({ ...x, to: pane.id });
          const all = layout.panes,
            it = all.find((y) => y.id === x.card),
            spot = nearSpot(all, it.x + it.w / 2, it.y + it.h / 2, pane.w, pane.h);
          layout.panes = [...all, { ...pane, ...spot, ...(it.folder ? { folder: it.folder } : {}) }];
          layout.deck = [...layout.deck, pane.id];
        }
        if (layout.panes.length > TOP)
          throw new No(bad(`“${j.board.name}” would have more than ${TOP} cards. Close some first.`));
        layout.most = Math.max(mostOf(j.board.layout), mostOf(layout));
        sure(desk.put(e, j.board.id, { name: j.name, position: j.board.position, version: j.board.version, layout }));
        for (const x of j.puts) sure(write(e, x.card, x));
        for (const x of extra) sure(write(e, x.to, x));
        for (const t of j.tables) {
          const n = fill(e, t.card, t.changes);
          if (n) lost.push({ kind: 'rows-left', card: { id: t.card }, n });
        }
      }
      for (const b of p.others) {
        before(b.board.id, b.layout);
        desk.history.fix(e, b.board.id);
        const { name, position, version } = b.board;
        sure(desk.put(e, b.board.id, { name, position, version, layout: b.layout }));
      }
      desk.filmed.came(e, p.flows);
      for (const r of p.runs) {
        q.run.run(
          e,
          r.card,
          r.at,
          r.ended,
          'away', // whatever started it there: here that's what there is to know
          r.ask,
          r.came_in,
          r.answer,
          r.problem,
          r.said,
          r.who,
          r.tokens_in,
          r.tokens_out,
        );
      }
      for (const a of p.answers) q.answer.run(e, a.card.id, a.now, a.ended, a.who, now());
      q.done.run(
        pack({ sum: p.row.sum, froms: p.froms, state: p.state }),
        JSON.stringify({ sum: p.row.sum, how: 'in' }),
        e,
        computer,
        id,
      );
      db.exec('RELEASE back');
      clients.told(computer);
      const cards = new Set(is.boards.flatMap((b) => b.what.map((x) => x.card?.id).filter(Boolean)));
      return {
        status: 200,
        ...is,
        notes: [...is.notes, ...lost],
        sum: p.row.sum,
        cards: cards.size,
        ran: p.runs.length,
      };
    } catch (err) {
      db.exec('ROLLBACK TO back; RELEASE back');
      if (err instanceof No) return err.answer;
      throw err;
    }
  }
  function leave(email, computer, id, mark) {
    const e = who(email),
      row = q.get.get(e, computer, id);
    if (!row?.doc) return GONE();
    if (row.sum.slice(0, 16) !== mark) return bad('Newer changes came in since. Look again.', 409);
    q.done.run(row.last, JSON.stringify({ sum: row.sum, how: 'out' }), e, computer, id);
    clients.told(computer);
    return { status: 200 };
  }
  return { take, dropped, told, waiting, look, bring, leave, tidy, gave };
}
