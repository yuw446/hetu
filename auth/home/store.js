// The boards kept on this computer. The Hetu client fetches each as a file (src/boards/kept.js makes it) into <folder>/boards; this takes
// them into the database here, and notices when a board was changed here, so that a newer copy never writes over it.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { LAYOUT_VERSION, ID } from '../desk/boards/layout.js';
import { contentFrom, plainLayout } from '../src/boards/content.js';
import { CARD_TABLES, MADE_TABLES, OTHER_TABLES, FORMAT } from '../src/boards/kept.js';
import { makeWork } from './work.js';

const COMPUTER = /^pc-[a-f0-9]{8}$/,
  hash = (text) => crypto.hash('sha256', text);
const SHARED = new Set(['desk_made_files']); // not one person's
const known = { ...CARD_TABLES, ...MADE_TABLES, ...OTHER_TABLES };

/** desk: the boards (src/boards/desk.js). folder: where the client puts the files. */
export function makeStore({ db, desk, folder, now = Date.now }) {
  // seen: not used any more (work.js). main: 1 when it's kept itself, and 0 when it came
  // along because a kept board runs it.
  db.exec(`CREATE TABLE IF NOT EXISTS home_boards (id TEXT PRIMARY KEY, seen TEXT NOT NULL, at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS home_copies (id TEXT PRIMARY KEY, stamp TEXT NOT NULL, at INTEGER NOT NULL, boards TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS home_owner (one INTEGER PRIMARY KEY CHECK (one = 1), email TEXT NOT NULL, computer TEXT NOT NULL, name TEXT NOT NULL);`);
  const q = {
    board: db.prepare('SELECT * FROM home_boards WHERE id = ?'),
    boards: db.prepare('SELECT * FROM home_boards'),
    saveBoard: db.prepare(
      "INSERT INTO home_boards (id, seen, at) VALUES (?, '', ?) ON CONFLICT (id) DO UPDATE SET at = excluded.at",
    ),
    dropBoard: db.prepare('DELETE FROM home_boards WHERE id = ?'),
    copy: db.prepare('SELECT * FROM home_copies WHERE id = ?'),
    copies: db.prepare('SELECT * FROM home_copies'),
    saveCopy: db.prepare('INSERT OR REPLACE INTO home_copies (id, stamp, at, boards) VALUES (?, ?, ?, ?)'),
    dropCopy: db.prepare('DELETE FROM home_copies WHERE id = ?'),
    owner: db.prepare('SELECT * FROM home_owner'),
    own: db.prepare('INSERT OR REPLACE INTO home_owner (one, email, computer, name) VALUES (1, ?, ?, ?)'),
    layout: db.prepare('SELECT name, layout FROM desk_boards WHERE email = ? AND id = ?'),
    gone: db.prepare('DELETE FROM desk_boards WHERE email = ? AND id = ?'),
    any: db.prepare('SELECT COUNT(*) AS n FROM desk_boards'),
  };
  const owner = () => q.owner.get() || null;
  const whole = (fn) => {
    db.exec('SAVEPOINT taking');
    try {
      const r = fn();
      db.exec('RELEASE taking');
      return r;
    } catch (e) {
      db.exec('ROLLBACK TO taking; RELEASE taking');
      throw e;
    }
  };

  // What was changed here, and handing it back (work.js). Set first, since a copy taken in is what changes count from.
  const work = makeWork({ db, desk, folder, now, owner, copies: () => q.copies.all() });
  const changed = (id) => work.changed(id);

  function put(table, email, row) {
    const columns = known[table].filter((c) => row[c] !== undefined),
      all = SHARED.has(table) ? columns : ['email', ...columns];
    db.prepare(`INSERT OR REPLACE INTO ${table} (${all.join(', ')}) VALUES (${all.map(() => '?').join(', ')})`).run(
      ...(SHARED.has(table) ? [] : [email]),
      ...columns.map((c) => row[c]),
    );
  }

  /** What's wrong with a file, in words, or nothing. */
  function wrong(d, id) {
    if (d?.format !== FORMAT || d.desk > LAYOUT_VERSION)
      return 'Hetu has a newer kind of board. Update the Hetu client to open it here.';
    const fine =
      d.board === id &&
      typeof d.email === 'string' &&
      d.email &&
      COMPUTER.test(d.computer?.id) &&
      Array.isArray(d.boards) &&
      d.boards.some((b) => b.id === id) &&
      d.boards.every((b) => ID.test(String(b?.id)) && b.layout && typeof b.layout === 'object') &&
      d.tables &&
      Object.entries(d.tables).every(
        ([t, rows]) =>
          Object.hasOwn(known, t) &&
          Array.isArray(rows) &&
          rows.every(
            (r) =>
              r &&
              typeof r === 'object' &&
              Object.values(r).every((v) => v === null || ['string', 'number'].includes(typeof v)),
          ),
      );
    return fine ? '' : 'That copy can’t be read.';
  }

  /** Take a copy in, in place of the one here. */
  function takeIn(d, stamp) {
    const email = d.email.toLowerCase(),
      t = d.tables,
      cards = new Set();
    whole(() => {
      q.own.run(email, d.computer.id, String(d.computer.name).slice(0, 40));
      for (const b of d.boards) {
        const old = q.layout.get(email, b.id);
        for (const p of [
          ...(old ? JSON.parse(old.layout).panes : []),
          ...(Array.isArray(b.layout.panes) ? b.layout.panes : []),
        ])
          cards.add(String(p?.id));
      }
      // An answer given here stays when it's newer than Hetu's.
      const mine = new Map(
        [...cards].map((c) => [
          c,
          db.prepare('SELECT answer, answered_at, way, who FROM desk_ai WHERE email = ? AND card = ?').get(email, c),
        ]),
      );
      for (const table of Object.keys(CARD_TABLES))
        for (const c of cards) db.prepare(`DELETE FROM ${table} WHERE email = ? AND card = ?`).run(email, c);
      for (const m of t.desk_made || [])
        for (const [table, key] of [
          ['desk_made', 'id'],
          ['desk_made_versions', 'id'],
        ])
          db.prepare(`DELETE FROM ${table} WHERE email = ? AND ${key} = ?`).run(email, m.id);
      for (const [table, rows] of Object.entries(t))
        for (const r of rows) {
          const had = table === 'desk_ai' && mine.get(r.card);
          put(table, email, had && (had.answered_at || 0) > (r.answered_at || 0) ? { ...r, ...had } : r);
        }
      for (const b of d.boards) {
        const have = db.prepare('SELECT version, layout FROM desk_boards WHERE email = ? AND id = ?').get(email, b.id),
          on = new Set(have && JSON.parse(have.layout).panes.flatMap((p) => (p.on ? [p.id] : [])));
        const layout = {
          ...b.layout,
          panes: (Array.isArray(b.layout.panes) ? b.layout.panes : []).map(({ on: _, ...p }) =>
            on.has(p.id) ? { ...p, on: true } : p,
          ),
        }; // Hetu runs its own triggers: here they start off, and one that was turned on here stays on
        const r = desk.put(email, b.id, { name: b.name, position: b.position, layout, version: have?.version }, '');
        if (r.status !== 200) throw new Error(r.error || `the board answered ${r.status}`);
        q.saveBoard.run(b.id, now());
        work.begin(b.id, stamp);
      }
      q.saveCopy.run(d.board, stamp, now(), JSON.stringify(d.boards.map((b) => b.id)));
    });
  }

  // From before changes went back: what a board was like when it was taken in is found again, in its file or in the board itself if that hasn't changed.
  for (const c of q.copies.all())
    for (const id of JSON.parse(c.boards)) {
      if (work.knows(id)) continue;
      let d = null;
      try {
        const text = fs.readFileSync(path.join(folder, 'boards', `${c.id}.json`), 'utf8');
        if (hash(text) === c.stamp) d = JSON.parse(text);
      } catch {} // no longer there
      const b = d?.boards.find((x) => x.id === id);
      if (b) work.note(d.boards);
      if (b)
        work.begin(id, c.stamp, {
          name: b.name,
          layout: plainLayout(b.layout),
          cards: Object.fromEntries(b.layout.panes.map((p) => [p.id, contentFrom(d.tables, p.id)])),
        });
    }

  const newer = new Map(),
    trouble = new Map(); // a kept board → the stamp of a copy that waits; or why its copy wasn't taken
  const files = () => {
    try {
      return fs.readdirSync(path.join(folder, 'boards')).filter((f) => /^[a-z0-9][a-z0-9-]{0,39}\.json$/.test(f));
    } catch {
      return [];
    }
  };
  const times = new Map();
  /** Look at the files, and take in what's new. force: a kept board to take in even though it was changed here. last: this program is about to end. */
  function look(force = '', last = false) {
    const there = files().map((f) => f.slice(0, -5));
    for (const id of there) {
      try {
        const at = path.join(folder, 'boards', `${id}.json`),
          { mtimeMs, size } = fs.statSync(at),
          time = `${mtimeMs} ${size}`;
        if (times.get(id) === time && !newer.has(id) && force !== id) continue;
        const text = fs.readFileSync(at, 'utf8'),
          stamp = hash(text),
          have = q.copy.get(id);
        times.set(id, time);
        if (have?.stamp === stamp && force !== id) {
          newer.delete(id);
          trouble.delete(id);
          continue;
        }
        const d = JSON.parse(text),
          no = wrong(d, id);
        if (no) {
          trouble.set(id, no);
          continue;
        }
        if (owner() && owner().email !== d.email.toLowerCase()) {
          trouble.set(id, 'That copy belongs to someone else.');
          continue;
        }
        if (d.back) work.became(id, d.back);
        if (force !== id && d.boards.some((b) => changed(b.id))) {
          newer.set(id, stamp);
          continue;
        }
        takeIn(d, stamp);
        if (force === id) work.drop(id);
        newer.delete(id);
        trouble.delete(id);
      } catch (e) {
        trouble.set(id, 'That copy can’t be read.');
        console.error(`${id}:`, String(e?.message || e));
      }
    }
    // No longer kept: it goes, unless there's work in it that is nowhere else.
    for (const c of q.copies.all())
      if (!there.includes(c.id)) {
        const others = new Set(
            q.copies
              .all()
              .filter((x) => x.id !== c.id)
              .flatMap((x) => JSON.parse(x.boards)),
          ),
          its = JSON.parse(c.boards),
          e = owner().email;
        if (its.some((b) => changed(b))) continue;
        whole(() => {
          for (const b of its)
            if (!others.has(b)) {
              q.gone.run(e, b);
              q.dropBoard.run(b);
            }
          q.dropCopy.run(c.id);
        });
        work.drop(c.id);
        newer.delete(c.id);
        trouble.delete(c.id);
        times.delete(c.id);
      }
    work.write(last);
  }

  /** For the desk: { computer, boards: { id: { at, changed, newer, left } }, trouble: [text] }. A board made here isn't in it.
   *  newer: Hetu's board has changed too. left: it isn't kept any more, and only stays for the changes in it. */
  function state() {
    const o = owner(),
      there = new Set(files().map((f) => f.slice(0, -5))),
      out = {};
    for (const c of q.copies.all())
      for (const id of JSON.parse(c.boards)) {
        const b = q.board.get(id);
        if (b && !(out[id] && id !== c.id))
          out[id] = {
            copy: c.id,
            at: b.at,
            changed: changed(id),
            ...(work.leftOut(c.id) ? { out: true } : {}),
            newer: newer.has(c.id),
            left: !there.has(c.id),
          };
      }
    return { computer: o?.name || '', boards: out, trouble: [...new Set([...trouble.values(), ...work.trouble()])] };
  }
  /** Put Hetu's board in place of the one here, changes and all. */
  function again(id) {
    const c = q.copies.all().find((x) => JSON.parse(x.boards).includes(id));
    if (!c || !files().includes(`${c.id}.json`))
      return { status: 404, error: 'Hetu’s copy of this board isn’t on this computer.' };
    look(c.id);
    return trouble.has(c.id) ? { status: 400, error: trouble.get(c.id) } : { status: 200 };
  }
  return { look, state, again, owner, empty: () => !q.any.get().n, end: () => look('', true) };
}
