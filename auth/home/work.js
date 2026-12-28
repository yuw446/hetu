// What a person did in the copies of boards here, for Hetu to take back (../src/boards/back.js). This writes it as a file for each kept board,
// <folder>/back/<board>.json, and the Hetu client sends that when there's internet. Nothing changes on Hetu before a yes there.
//
// was: a board as it was taken in, with what its cards held. What differs from that is the person's own work, and only that goes in the file, as it is now, with the copy it began from.
// Not their work: where they looked last, a trigger that's on (each side runs its own), a card's answers, and what a custom card saved with no press in it.
// Answers go along as past runs.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { LAYOUT_VERSION } from '../desk/boards/layout.js';
import { EMPTY, alike, makeContent, plainLayout } from '../src/boards/content.js';
import { flowsOf } from '../src/cards/private.js';
import { copiedOn } from '../src/boards/locks.js';

const SETTLE = 10_000, // how long a change is left alone before it's written, so that it isn't sent at every key
  MOST = 4 << 20, // of a file, as Hetu takes them (../src/boards/back-base.js)
  RUNS = 500,
  FLOWS = 5000, // ways from card to card, as Hetu takes them
  LONG = 400_000,
  SENT = 5;
const hash = (text) => crypto.hash('sha256', text);

export function makeWork({ db, desk, folder, owner, copies, now = Date.now }) {
  // since: when `was` began to count. origin: the copy it's from, or the set that Hetu brought in, by its sum: Hetu has its own of either. home_sent: the last sets that were written for a copy. base: what it counted from, now: how the boards were, ran: the last run in it.
  for (const c of [
    "was TEXT NOT NULL DEFAULT ''",
    'since INTEGER NOT NULL DEFAULT 0',
    "origin TEXT NOT NULL DEFAULT ''",
  ])
    if (!db.prepare("SELECT 1 FROM pragma_table_info('home_boards') WHERE name = ?").get(c.split(' ')[0]))
      db.exec(`ALTER TABLE home_boards ADD COLUMN ${c}`);
  db.exec(`CREATE TABLE IF NOT EXISTS home_sent (n INTEGER PRIMARY KEY, copy TEXT NOT NULL, sum TEXT NOT NULL, base TEXT NOT NULL, now TEXT NOT NULL, ran INTEGER NOT NULL, flows INTEGER NOT NULL, how TEXT NOT NULL DEFAULT '');
    CREATE TABLE IF NOT EXISTS home_flows (n INTEGER PRIMARY KEY AUTOINCREMENT, a TEXT NOT NULL, b TEXT NOT NULL, UNIQUE (a, b));
    CREATE TABLE IF NOT EXISTS home_ran (copy TEXT PRIMARY KEY, id INTEGER NOT NULL);`);
  const q = {
    was: db.prepare('SELECT was, since, origin FROM home_boards WHERE id = ?'),
    begin: db.prepare('UPDATE home_boards SET was = ?, since = ?, origin = ? WHERE id = ?'),
    board: db.prepare('SELECT name, layout FROM desk_boards WHERE email = ? AND id = ?'),
    pressed: db.prepare("SELECT 1 FROM desk_made_data WHERE email = ? AND card = ? AND by = 'you' AND at >= ? LIMIT 1"),
    runs: db.prepare('SELECT * FROM desk_ai_runs WHERE email = ? AND id > ? ORDER BY id'),
    ran: db.prepare('SELECT id FROM home_ran WHERE copy = ?'),
    setRan: db.prepare('INSERT OR REPLACE INTO home_ran (copy, id) VALUES (?, ?)'),
    sent: db.prepare('SELECT * FROM home_sent WHERE copy = ? AND sum = ?'),
    last: db.prepare('SELECT * FROM home_sent WHERE copy = ? ORDER BY n DESC LIMIT 1'),
    send: db.prepare('INSERT INTO home_sent (copy, sum, base, now, ran, flows) VALUES (?, ?, ?, ?, ?, ?)'),
    how: db.prepare('UPDATE home_sent SET how = ? WHERE n = ?'),
    trim: db.prepare(
      'DELETE FROM home_sent WHERE copy = ?1 AND n NOT IN (SELECT n FROM home_sent WHERE copy = ?1 ORDER BY n DESC LIMIT ?2)',
    ),
    forget: db.prepare('DELETE FROM home_sent WHERE copy = ?'),
    flows: db.prepare('SELECT n, a, b FROM home_flows ORDER BY n'),
    flow: db.prepare('INSERT OR IGNORE INTO home_flows (a, b) VALUES (?, ?)'),
    pastFlows: db.prepare('DELETE FROM home_flows WHERE n <= ?'),
    held: db.prepare('SELECT card FROM desk_private_rows WHERE email = ? AND held > 0 ORDER BY card'),
    changes: db.prepare('SELECT total_changes() AS n'),
  };
  // What could get from card to card, noted at each save and kept when a cord is pulled again. The copy doesn't know which cards are private on Hetu, so Hetu closes by
  // these what such a card's words may have got to (../src/boards/spread.js). They stay until Hetu has them, also when a newer copy comes in.
  const note = (boards) => {
    for (const [a, b] of flowsOf(boards)) q.flow.run(a, b);
  };
  const noteNow = () => owner() && note(desk.look(owner().email));
  desk.onChange(noteNow, 'acts');
  noteNow();
  const contentOf = makeContent(db),
    dir = path.join(folder, 'back'),
    fileOf = (copy) => path.join(dir, `${copy}.json`);

  /** A board as it is here: { name, layout, cards }. was: a custom card's save counts only if there was a press in it since. */
  function present(id, was = null, since = 0) {
    const e = owner()?.email,
      b = e && q.board.get(e, id);
    if (!b) return null;
    const layout = plainLayout(JSON.parse(b.layout)),
      cards = {};
    for (const p of layout.panes) {
      const c = contentOf(e, p.id),
        old = was?.cards[p.id];
      cards[p.id] = old && c.state !== old.state && !q.pressed.get(e, p.id, since) ? { ...c, state: old.state } : c;
    }
    return { name: b.name, layout, cards };
  }
  /** What a board is by now, but for what the desk writes into it by itself. */
  const bare = (b) =>
    JSON.stringify({
      ...b,
      layout: {
        ...plainLayout(b.layout),
        panes: plainLayout(b.layout).panes.map((p) =>
          Object.fromEntries(
            Object.entries(p)
              .filter(([k]) => !copiedOn(p.app, k))
              .sort(([a], [c]) => (a < c ? -1 : 1)),
          ),
        ),
      },
    });

  let at = -1,
    known = new Map();
  /** { was, now, changed } of a board, or null when it isn't known what it was. The same until something here changes. */
  function look(id) {
    const { n } = q.changes.get();
    if (n !== at) {
      at = n;
      known = new Map();
    }
    if (!known.has(id)) {
      const r = q.was.get(id),
        was = r?.was ? JSON.parse(r.was) : null,
        is = was && present(id, was, r.since);
      known.set(id, is ? { was, now: is, changed: bare(was) !== bare(is) } : null);
    }
    return known.get(id);
  }
  /** Changes count from here on: from what the board is now, or from `was`. origin: the sum of the copy that is. */
  function begin(id, origin, was = null) {
    q.begin.run(JSON.stringify(was || present(id)), was ? 0 : now(), origin, id);
  }
  const knows = (id) => !!q.was.get(id)?.was;
  const changed = (id) => knows(id) && !!look(id)?.changed;
  const boardsOf = (copy) => JSON.parse(copies().find((c) => c.id === copy)?.boards || '[]');
  const baseOf = (ids) => hash(JSON.stringify(ids.map((id) => [id, q.was.get(id)?.was || ''])));

  /** The set of changes of one copy: { text, now, base, ran }, or null when there are none. */
  function setOf(copy) {
    const e = owner()?.email,
      ids = boardsOf(copy).filter(knows),
      boards = [],
      cards = {},
      on = new Set();
    for (const id of ids) {
      const b = look(id);
      if (!b) continue;
      for (const p of b.now.layout.panes) on.add(p.id);
      if (!b.changed) continue;
      const { was, now: is } = b,
        its = new Set([...was.layout.panes, ...is.layout.panes].map((p) => p.id));
      boards.push({ id, name: is.name, layout: is.layout });
      for (const card of its) {
        const [w, n] = [was.cards[card] || null, is.cards[card] || null];
        if (w && n && alike(w, n)) continue;
        if (!w && alike(n, EMPTY)) continue;
        if (n) cards[card] = n;
      }
    }
    // Runs since the last that Hetu has, up to one that's still going.
    let ran = q.ran.get(copy)?.id || 0;
    const runs = [];
    for (const r of e ? q.runs.all(e, ran) : []) {
      if (r.ended === null) break;
      ran = r.id;
      if (on.has(r.card)) runs.push(r);
    }
    if (!boards.length && !runs.length) return null;
    const base = baseOf(ids),
      doc = {
        format: 1,
        desk: LAYOUT_VERSION,
        board: copy,
        froms: Object.fromEntries(ids.map((id) => [id, q.was.get(id).origin])),
        boards,
        cards,
        runs: runs
          .slice(-RUNS)
          .filter((r) => r.ask.length + r.came_in.length + r.answer.length + r.said.length < LONG)
          .map(({ card, at: began, ended, why, ask, came_in, answer, problem, said, who, tokens_in, tokens_out }) => {
            return { card, at: began, ended, why, ask, came_in, answer, problem, said, who, tokens_in, tokens_out };
          }),
      };
    const flows = q.flows.all();
    doc.flows = flows.map((f) => [f.a, f.b]);
    doc.held = q.held
      .all(e)
      .map((r) => r.card)
      .filter((id) => on.has(id));
    let text = JSON.stringify(doc);
    if (Buffer.byteLength(text) > MOST) text = JSON.stringify({ ...doc, runs: [] });
    return {
      text,
      base,
      ran,
      flows: flows.at(-1)?.n || 0,
      many: flows.length > FLOWS,
      now: Object.fromEntries(ids.map((id) => [id, look(id)?.now])),
    };
  }

  const settling = new Map(), // copy → { sum, since }
    big = new Set();
  let done = -1;
  /** Write what changed, once it has settled. last: this program is about to end, so now. */
  function write(last = false) {
    const { n } = q.changes.get();
    if (n === done && !settling.size) return;
    for (const { id: copy } of copies()) {
      const set = setOf(copy),
        sum = set && hash(set.text),
        file = fileOf(copy);
      big.delete(copy);
      if (!set || q.last.get(copy)?.sum === sum) {
        settling.delete(copy);
        if (!set) fs.rmSync(file, { force: true });
        else if (!fs.existsSync(file)) save(file, set.text);
        continue;
      }
      if (settling.get(copy)?.sum !== sum) settling.set(copy, { sum, since: now() });
      if (!last && now() - settling.get(copy).since < SETTLE) continue;
      settling.delete(copy);
      if (set.many || Buffer.byteLength(set.text) > MOST) {
        big.add(copy);
        continue;
      }
      save(file, set.text);
      q.send.run(copy, sum, set.base, JSON.stringify(set.now), set.ran, set.flows);
      q.trim.run(copy, SENT);
    }
    done = q.changes.get().n;
  }
  /** Whole or not at all: the client may read it at any time. */
  function save(file, text) {
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    const half = `${file}.${process.pid}`;
    fs.writeFileSync(half, text, { mode: 0o600 });
    fs.renameSync(half, file);
  }

  /** Hetu says what became of a set: 'in', so changes count from it on, or 'out'. */
  function became(copy, { sum, how } = {}) {
    const r = q.sent.get(copy, String(sum));
    if (!r || r.how === how || !['in', 'out'].includes(how)) return;
    q.how.run(how, r.n);
    if (how === 'out') return;
    q.pastFlows.run(r.flows);
    noteNow();
    q.setRan.run(copy, Math.max(r.ran, q.ran.get(copy)?.id || 0));
    // Unless a newer copy was taken in since: that is what counts then.
    if (baseOf(boardsOf(copy).filter(knows)) === r.base)
      for (const [id, was] of Object.entries(JSON.parse(r.now)))
        if (was) q.begin.run(JSON.stringify(was), now(), sum, id);
  }
  /** The changes that are here were left out on Hetu. */
  const leftOut = (copy) => {
    const r = q.last.get(copy);
    return r?.how === 'out' && fs.existsSync(fileOf(copy));
  };
  /** A copy was taken in over what was changed, or isn't kept any more. */
  function drop(copy) {
    q.forget.run(copy);
    settling.delete(copy);
    fs.rmSync(fileOf(copy), { force: true });
  }
  const trouble = () => (big.size ? ['Too much was changed here to send it back to Hetu at once.'] : []);
  return { note, begin, knows, changed, write, became, leftOut, drop, trouble };
}
