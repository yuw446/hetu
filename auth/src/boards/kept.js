// Boards kept on a person's own computer, to open there without internet (../home). This is the server's side: which board is
// kept on which computer, and the copy of one that the Hetu client there fetches with its own token.
//
// Keeping a board is a choice the owner makes here, signed in, for one computer. The client's token opens the boards kept on
// that computer and no others. A copy is built from the lists below, and what isn't on them stays out: sign-ins, API keys,
// webhook addresses, past runs, usage, versions, what's being edited, and anything of a card that people's feedback has reached.
import crypto from 'node:crypto';
import { LAYOUT_VERSION } from '../../desk/boards/layout.js';
import { loads } from '../custom/bring.js';
import { makeBack } from './back.js';
import { running } from '../../desk/agents/board-ai.js';

export const FORMAT = 1;
const MAX_KEPT = 30,
  MAX_COPY = 16 << 20; // as in ../client/CONTRACT.md
const TOO_BIG = {
  status: 413,
  error: 'This board is too big to keep on a computer. What its custom cards load counts too.',
};

/** What goes along of each card, artifact and map: table → its columns. ../home/store.js writes the same ones. */
export const CARD_TABLES = {
  desk_ai: ['card', 'ask', 'answer', 'answered_at', 'way', 'who', 'updated_at'],
  desk_patches: ['card', 'doc', 'updated_at'],
  desk_made_cards: ['card', 'state', 'outs', 'problem', 'called', 'kind', 'updated_at'],
  desk_records: ['card', 'columns', 'rev', 'floor', 'gone_at', 'newest'],
  desk_record_rows: ['card', 'id', 'n', 'vals', 'rev', 'gone_at'],
};
export const MADE_TABLES = {
  desk_made: ['id', 'name', 'about', 'version', 'updated_at', 'dress', 'given'],
  desk_made_versions: ['id', 'n', 'code', 'ports', 'at', 'hosts', 'by', 'held'],
};
export const OTHER_TABLES = {
  desk_made_files: ['url', 'body', 'at'],
  desk_maps: ['id', 'board', 'source', 'at', 'map'],
  desk_given: ['id'],
  desk_private: ['card'],
};

/** clients: the paired computers (clients.js). told(computer): lets that computer know there's something to fetch.
 *  parts: what changes from there are brought in with (back.js): { ai, patches, made, records, copies }. */
export function makeKept({ db, desk, clients, ...parts }) {
  db.exec(
    'CREATE TABLE IF NOT EXISTS desk_kept (email TEXT NOT NULL, computer TEXT NOT NULL, board TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (email, computer, board))',
  );
  const q = {
    of: db.prepare('SELECT board FROM desk_kept WHERE email = ? AND computer = ? ORDER BY at, board'),
    all: db.prepare('SELECT computer, board FROM desk_kept WHERE email = ? ORDER BY at, board'),
    add: db.prepare('INSERT OR IGNORE INTO desk_kept (email, computer, board, at) VALUES (?, ?, ?, ?)'),
    drop: db.prepare('DELETE FROM desk_kept WHERE email = ? AND computer = ? AND board = ?'),
  };
  const who = (email) => String(email).toLowerCase(),
    has = db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?");
  const rows = (table, columns, where, ...args) =>
    has.get(table)
      ? db
          .prepare(`SELECT ${columns.join(', ')} FROM ${table} WHERE ${where}`)
          .all(...args)
          .map((r) => ({ ...r }))
      : [];

  /** The computers that can keep boards, and which each keeps: [{ id, name, boards }]. */
  function computers(email) {
    const e = who(email),
      kept = q.all.all(e),
      there = new Set(desk.list(e).map((b) => b.id));
    return clients
      .computers(e)
      .filter((c) => c.keeps)
      .map((c) => ({
        id: c.id,
        name: c.name,
        boards: kept.filter((k) => k.computer === c.id && there.has(k.board)).map((k) => k.board),
      }));
  }
  /** Keep a board on a computer, or stop. */
  function set(email, computer, board, on) {
    const e = who(email),
      c = computers(e).find((x) => x.id === computer);
    if (!c) return { status: 404, error: 'That computer can’t keep boards. Its Hetu client may need updating.' };
    if (on && !desk.list(e).some((b) => b.id === board)) return { status: 404, error: 'There’s no board by that id.' };
    if (on && c.boards.length >= MAX_KEPT) return { status: 400, error: `A computer can keep ${MAX_KEPT} boards.` };
    if (on && sum(e, c, board).size > MAX_COPY) return { ...TOO_BIG, status: 400 };
    if (on) q.add.run(e, computer, board, Date.now());
    else {
      q.drop.run(e, computer, board);
      back?.tidy(e);
    }
    clients.told(computer);
    return { status: 200, keepers: computers(e) };
  }

  const others = (b) =>
    b.layout.panes.filter((p) => ['chain', 'folder'].includes(p.app) && p.board).map((p) => p.board);
  /** The ids of all boards in the copies on a computer. */
  function reach(e, computer) {
    const all = new Map(desk.look(e).map((b) => [b.id, b])),
      ids = new Set(q.of.all(e, computer).map((r) => r.board));
    for (const id of ids) for (const x of all.has(id) ? others(all.get(id)) : []) ids.add(x); // a Set takes in what's added on the way
    return [...ids].filter((id) => all.has(id));
  }
  const back = parts.ai
    ? makeBack({
        db,
        desk,
        clients,
        reach,
        keeps: (e) => q.all.all(e).filter((k) => desk.look(e).some((b) => b.id === k.board)),
        ...parts,
      })
    : null;

  /** A board as its computer keeps it, with the boards its Chain cards run and those on it as cards, or null. What custom cards load can be megabytes, so without
   *  `whole` that's only named, with its size: { url, at, n }. */
  function copy(e, computer, id, whole = false) {
    const all = desk.list(e).map(running),
      boards = [],
      hidden = desk.privateCards(e);
    const take = (x) => {
      const b = all.find((y) => y.id === x);
      if (!b || boards.includes(b)) return;
      boards.push(b);
      for (const x of others(b)) take(x);
    };
    take(id);
    if (!boards.length) return null;
    const panes = boards.flatMap((b) => b.layout.panes),
      cards = [...new Set(panes.map((p) => p.id))],
      tables = {};
    for (const [t, columns] of Object.entries(CARD_TABLES))
      tables[t] = cards.filter((c) => !hidden.has(c)).flatMap((c) => rows(t, columns, 'email = ? AND card = ?', e, c));
    // What a card is asked is the person's own, whatever has reached the card since.
    tables.desk_ai.push(
      ...cards
        .filter((c) => hidden.has(c))
        .flatMap((c) => rows('desk_ai', ['card', 'ask', 'updated_at'], 'email = ? AND card = ?', e, c)),
    );
    const made = [...new Set(panes.map((p) => p.made).filter(Boolean))];
    tables.desk_made = made.flatMap((m) => rows('desk_made', MADE_TABLES.desk_made, 'email = ? AND id = ?', e, m));
    tables.desk_made_versions = tables.desk_made.flatMap((m) =>
      rows('desk_made_versions', MADE_TABLES.desk_made_versions, 'email = ? AND id = ? AND n = ?', e, m.id, m.version),
    );
    const urls = new Set(
      tables.desk_made_versions.filter((v) => !v.held).flatMap((v) => loads(v.code).map((x) => x.url)),
    );
    tables.desk_made_files = [...urls].flatMap((u) =>
      rows(
        'desk_made_files',
        whole ? OTHER_TABLES.desk_made_files : ['url', 'at', 'LENGTH(CAST(body AS BLOB)) AS n'],
        'url = ?',
        u,
      ),
    );
    tables.desk_maps = [...new Set(panes.map((p) => p.part?.split('-')[0]).filter(Boolean))].flatMap((m) =>
      rows('desk_maps', OTHER_TABLES.desk_maps, 'email = ? AND id = ?', e, m),
    );
    tables.desk_given = [...boards.map((b) => b.id), ...cards].flatMap((x) =>
      rows('desk_given', ['id'], 'email = ? AND id = ?', e, x),
    );
    tables.desk_private = cards.filter((c) => hidden.has(c)).map((card) => ({ card }));
    const became = back?.told(e, computer.id, id);
    return {
      format: FORMAT,
      desk: LAYOUT_VERSION,
      email: e,
      computer: { id: computer.id, name: computer.name },
      board: id,
      boards: boards.map(({ id: x, name, position, version, layout }) => ({ id: x, name, position, version, layout })),
      ...(became ? { back: became } : {}), // what became of the changes that computer handed in last
      tables,
    };
  }
  /** What stands for a copy, and changes when anything in it does, and about how many bytes it is. Cheap: it never reads what cards load. */
  function sum(e, computer, id) {
    const doc = copy(e, computer, id);
    if (!doc) return null;
    const text = JSON.stringify(doc);
    return {
      stamp: crypto.hash('sha256', text).slice(0, 32),
      size: Buffer.byteLength(text) + doc.tables.desk_made_files.reduce((n, f) => n + f.n, 0),
    };
  }
  /** For a computer's own token: a copy as text, or { status, error } when it's too big, or null when there's none for it. */
  function fetchOne(row, id) {
    const e = who(row.email),
      s = q.of.all(e, row.id).some((k) => k.board === id) ? sum(e, row, id) : null;
    if (!s) return null;
    if (s.size > MAX_COPY) return TOO_BIG;
    const doc = copy(e, row, id, true),
      text = JSON.stringify(doc);
    if (Buffer.byteLength(text) > MAX_COPY) return TOO_BIG;
    back?.gave(e, row.id, id, text, doc); // changes made there are told by it
    return { text };
  }
  /** What a computer keeps: [{ id, stamp }]. Each asks every minute, so the answer stays until something in the database changes. A board
   *  that has grown too big is still listed: its computer keeps the copy it has. */
  const lists = new Map(),
    changes = db.prepare('SELECT total_changes() AS n');
  function list(row) {
    const { n } = changes.get(),
      had = lists.get(row.id);
    if (had?.n === n) return had.boards;
    const boards = q.of
      .all(who(row.email), row.id)
      .map(({ board }) => ({ id: board, stamp: sum(who(row.email), row, board)?.stamp }))
      .filter((b) => b.stamp);
    lists.set(row.id, { n, boards });
    return boards;
  }

  /** Changes made on a computer, for a board kept there (back.js). */
  const take = async (row, board, packed) =>
    back
      ? back.take(
          row,
          board,
          packed,
          q.of.all(who(row.email), row.id).some((k) => k.board === board),
        )
      : { status: 404, error: 'Hetu takes no changes back here.' };
  return { computers, set, list, fetchOne, take, back };
}
