// The rows in Records cards (desk/cards/records.js). A board holds only where the card sits; the rows are here, in auth.db, so
// they're in the nightly backup and in no board's versions.
//
// Two open pages can't lose each other's changes, because a page never sends what it has, only what it changed: this value in
// this row. Each change is made here by itself, one after another. A card has a count, rev, that goes up with every change,
// and each row has the count at which it last changed, so a page asks for what came after the one it knows.
import crypto from 'node:crypto';
import { makeLeftover } from './leftover.js';
import {
  COLUMN_ID,
  FIRST,
  MAX_ALL,
  MAX_COLUMNS,
  MAX_LOG,
  MAX_ROWS,
  MAX_VALUE,
  asJson,
  asTable,
  clean,
  cleanName,
  isRow,
  logOf,
  sameName,
} from '../../desk/cards/rows.js';

const CARD = /^[a-z0-9][a-z0-9-]{0,39}$/,
  MONTH = 30 * 24 * 3600 * 1000,
  HOUR = 3600 * 1000;
const MAX_CARDS = 100;
const MAX_COPIES = 3; // of a card's rows, each as big as a card can be (MAX_ALL)
const MAX_SEEN = 5000; // changes from cords a card remembers, so that none is made twice

export function makeRecords({ db, desk, now = Date.now }) {
  // A row or column that's deleted stays a month, gone_at says since when: for undo, and so that other pages hear of it.
  // floor: the count below which deleted rows are forgotten, so a page that knows less than that starts over.
  db.exec(`CREATE TABLE IF NOT EXISTS desk_records (email TEXT NOT NULL, card TEXT NOT NULL, columns TEXT NOT NULL, rev INTEGER NOT NULL,
      floor INTEGER NOT NULL DEFAULT 0, gone_at INTEGER, PRIMARY KEY (email, card));
    CREATE TABLE IF NOT EXISTS desk_record_rows (email TEXT NOT NULL, card TEXT NOT NULL, id TEXT NOT NULL, n INTEGER NOT NULL, vals TEXT NOT NULL,
      rev INTEGER NOT NULL, gone_at INTEGER, PRIMARY KEY (email, card, id));
    CREATE INDEX IF NOT EXISTS desk_record_rows_rev ON desk_record_rows (email, card, rev);
    CREATE TABLE IF NOT EXISTS desk_record_seen (email TEXT NOT NULL, card TEXT NOT NULL, n TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (email, card, n));
    CREATE TABLE IF NOT EXISTS desk_record_copies (email TEXT NOT NULL, card TEXT NOT NULL, id TEXT NOT NULL, at INTEGER NOT NULL, why TEXT NOT NULL, columns TEXT NOT NULL,
      rows TEXT NOT NULL, PRIMARY KEY (email, card, id));
    CREATE TABLE IF NOT EXISTS desk_record_marks (email TEXT NOT NULL, card TEXT NOT NULL, id TEXT NOT NULL, PRIMARY KEY (email, card, id));`);
  // Whether the card shows its newest rows on top.
  if (!db.prepare("SELECT 1 FROM pragma_table_info('desk_records') WHERE name = 'newest'").get())
    db.exec('ALTER TABLE desk_records ADD COLUMN newest INTEGER NOT NULL DEFAULT 0');
  const q = {
    order: db.prepare('UPDATE desk_records SET newest = ? WHERE email = ? AND card = ?'),
    set: db.prepare('SELECT * FROM desk_records WHERE email = ? AND card = ?'),
    sets: db.prepare('SELECT * FROM desk_records WHERE email = ?'),
    people: db.prepare('SELECT email FROM desk_records UNION SELECT email FROM desk_record_copies'),
    save: db.prepare(
      'INSERT INTO desk_records (email, card, columns, rev, floor) VALUES (?, ?, ?, ?, ?) ON CONFLICT(email, card) DO UPDATE SET columns = excluded.columns, rev = excluded.rev, floor = excluded.floor',
    ),
    gone: db.prepare('UPDATE desk_records SET gone_at = ? WHERE email = ? AND card = ?'),
    row: db.prepare('SELECT * FROM desk_record_rows WHERE email = ? AND card = ? AND id = ?'),
    live: db.prepare('SELECT * FROM desk_record_rows WHERE email = ? AND card = ? AND gone_at IS NULL ORDER BY n'),
    since: db.prepare('SELECT * FROM desk_record_rows WHERE email = ? AND card = ? AND rev > ? ORDER BY n'),
    sums: db.prepare(
      'SELECT COUNT(*) AS rows, COALESCE(SUM(LENGTH(vals)), 0) AS size FROM desk_record_rows WHERE email = ? AND card = ? AND gone_at IS NULL',
    ),
    last: db.prepare('SELECT COALESCE(MAX(n), 0) AS n FROM desk_record_rows WHERE email = ? AND card = ?'),
    put: db.prepare(
      'INSERT INTO desk_record_rows (email, card, id, n, vals, rev) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(email, card, id) DO UPDATE SET vals = excluded.vals, rev = excluded.rev, gone_at = NULL',
    ),
    drop: db.prepare('UPDATE desk_record_rows SET gone_at = ?, rev = ? WHERE email = ? AND card = ? AND id = ?'),
    forget: db.prepare('DELETE FROM desk_record_rows WHERE email = ? AND card = ? AND gone_at < ?'),
    seen: db.prepare('INSERT OR IGNORE INTO desk_record_seen (email, card, n, at) VALUES (?, ?, ?, ?)'),
    newest: db.prepare('SELECT COALESCE(MAX(at), 0) AS at FROM desk_record_seen WHERE email = ? AND card = ?'),
    mark: db.prepare('INSERT OR IGNORE INTO desk_record_marks (email, card, id) VALUES (?, ?, ?)'),
    marks: db.prepare('SELECT id FROM desk_record_marks WHERE email = ? AND card = ?'),
    addCopy: db.prepare(
      'INSERT INTO desk_record_copies (email, card, id, at, why, columns, rows) VALUES (?, ?, ?, ?, ?, ?, ?)',
    ),
    copies: db.prepare(
      'SELECT id, at, why, json_array_length(rows) AS n FROM desk_record_copies WHERE email = ? AND card = ? ORDER BY at DESC, rowid DESC',
    ),
    oneCopy: db.prepare('SELECT * FROM desk_record_copies WHERE email = ? AND card = ? AND id = ?'),
    lastCopy: db.prepare(
      'SELECT columns, rows FROM desk_record_copies WHERE email = ? AND card = ? ORDER BY at DESC, rowid DESC LIMIT 1',
    ),
    dropCopy: db.prepare('DELETE FROM desk_record_copies WHERE email = ? AND card = ? AND id = ?'),
    oldCopies: db.prepare('DELETE FROM desk_record_copies WHERE email = ? AND at < ?'),
    unsee: db.prepare('DELETE FROM desk_record_seen WHERE email = ? AND card = ? AND at <= ?'),
  };
  const TABLES = ['desk_records', 'desk_record_rows', 'desk_record_seen', 'desk_record_marks', 'desk_record_copies'];
  const wipe = TABLES.map((t) => db.prepare(`DELETE FROM ${t} WHERE email = ? AND card = ?`)),
    move = TABLES.map((t) => db.prepare(`UPDATE ${t} SET card = ? WHERE email = ? AND card = ?`));
  const who = (email) => String(email).toLowerCase(),
    bad = (error, status = 400) => ({ status, error });
  const live = (columns) => columns.filter((c) => !c.gone).map(({ id, name, kind }) => ({ id, name, kind }));
  /** Also those on a closed board, which keep their rows. */
  const onBoards = (e) => new Set(desk.all(e).flatMap((b) => b.layout.panes.map((p) => p.id)));
  /** All or nothing: a change that's half made would be worse than none. */
  function whole(fn) {
    db.exec('SAVEPOINT records');
    try {
      const r = fn();
      db.exec('RELEASE records');
      return r;
    } catch (err) {
      db.exec('ROLLBACK TO records; RELEASE records');
      throw err;
    }
  }

  const tidied = new Map();
  /** Now and then: forget cards that have been on no board for a month and aren't among a board's closed ones, and rows and columns deleted that long ago. */
  function tidy(e) {
    if (now() - (tidied.get(e) ?? -Infinity) < HOUR) return;
    tidied.set(e, now());
    const sets = q.sets.all(e),
      on = sets.length ? onBoards(e) : null,
      kept = sets.length ? desk.closed.ids(e) : null,
      old = now() - MONTH;
    q.oldCopies.run(e, old);
    for (const s of sets) {
      if (!on.has(s.card)) {
        if (!s.gone_at) q.gone.run(now(), e, s.card);
        else if (s.gone_at < old && !kept.has(s.card)) for (const w of wipe) w.run(e, s.card);
        continue;
      }
      if (s.gone_at) q.gone.run(null, e, s.card);
      whole(() => {
        const columns = JSON.parse(s.columns),
          kept = columns.filter((c) => !(c.gone < old)),
          lost = columns.filter((c) => !kept.includes(c));
        if (!q.forget.run(e, s.card, old).changes && !lost.length) return;
        if (lost.length)
          for (const r of q.since.all(e, s.card, -1))
            db.prepare('UPDATE desk_record_rows SET vals = ? WHERE email = ? AND card = ? AND id = ?').run(
              JSON.stringify(
                Object.fromEntries(Object.entries(JSON.parse(r.vals)).filter(([id]) => !lost.some((c) => c.id === id))),
              ),
              e,
              s.card,
              r.id,
            );
        q.save.run(e, s.card, JSON.stringify(kept), s.rev, s.rev);
      });
    }
  }

  /** The same for everyone, once a day: so it doesn't wait until their desk next asks for tables. */
  function tidyAll() {
    for (const { email } of q.people.all())
      try {
        tidy(email);
      } catch (err) {
        console.error('tables', String(err?.message || err));
      }
  }

  /** What a card holds: all of it, or what changed after a count the page knows. whole: it's all of it, so the page starts over. */
  function read(email, card, since = 0) {
    const e = who(email),
      s = q.set.get(e, String(card)),
      from = Math.trunc(Number(since)) || 0;
    if (!s) return { status: 200, rev: 0, whole: true, newest: false, columns: FIRST, rows: [], gone: [] };
    const all = from <= 0 || from < s.floor || from > s.rev,
      rows = all ? q.live.all(e, s.card) : q.since.all(e, s.card, from);
    return {
      status: 200,
      rev: s.rev,
      whole: all,
      newest: !!s.newest,
      columns: live(JSON.parse(s.columns)),
      rows: rows.filter((r) => !r.gone_at).map((r) => ({ id: r.id, n: r.n, vals: JSON.parse(r.vals) })),
      gone: rows.filter((r) => r.gone_at).map((r) => r.id),
    };
  }

  /**
   * Make changes. body: { since, changes, log }. A change is one of
   *   { put: rowId, vals: { columnId: value }, was: { columnId: value }, fresh: true }   fresh: a new row. was: what the page showed
   *     before. When it's something else here by now, someone changed it meanwhile, and the change isn't made.
   *   { drop: rowId }, { back: rowId }                                                   delete a row, and undo that
   *   { newest: true }                                                                   show the newest rows on top, or not
   *   { column: { id, name, kind } }, { column: { id, gone: true } }                     add, rename or bring back a column, or delete it
   * log is what came by a cord (logOf in rows.js). Answers what read() does, with no: the changes that weren't made, by their
   * place in the list ('log' for one of those), each with an error, and now, the value that's here, for one that was too late.
   * outside: whether text from outside Hetu may be in the log. Then its rows are marked, for good (uses.js).
   */
  function change(email, card, body, { outside = false } = {}) {
    const e = who(email),
      changes = body?.changes ?? [],
      sent = body?.log?.length ? logOf(JSON.stringify({ log: body.log })) : { log: [] };
    if (!CARD.test(card)) return bad('That isn’t a card.');
    if (!Array.isArray(changes) || changes.length > MAX_LOG) return bad(`${MAX_LOG} changes at once is the most.`);
    if (sent.problem) return bad(sent.problem);
    // On a sensitive card (locks.js), what comes by a cord still comes in. A page can't call a change that when there's no cord.
    const byHand =
        changes.length > 0 || !desk.list(e).some((b) => b.layout.cables.some((c) => c.to.split('.').at(-1) === card)),
      held = byHand && (changes.length || sent.log.length) ? desk.locks.card(e, card) : null;
    if (held) return held;
    tidy(e);
    const no = [],
      marking = sent.log.length > 0 && (outside || fromOutside(e, card));
    const full = whole(() => {
      const s = q.set.get(e, card);
      if (!s && q.sets.all(e).length >= MAX_CARDS) return bad(`${MAX_CARDS} Records cards is the most.`);
      const columns = s ? JSON.parse(s.columns) : structuredClone(FIRST),
        rev = (s?.rev || 0) + 1,
        sums = q.sums.get(e, card),
        bare = !sums.rows;
      let made = false,
        newest = !!s?.newest,
        n = q.last.get(e, card).n;
      const column = (id) => columns.find((c) => c.id === id && !c.gone);
      /** Whether so much still goes along a cord, where every row has its id and every column's name. */
      const fits = (size, rows, cols = columns.filter((c) => !c.gone)) =>
        size + rows * cols.reduce((sum, c) => sum + c.name.length + 9, 52) <= MAX_ALL;
      function put(id, vals, { was = {}, fresh = false, again = false } = {}) {
        const r = q.row.get(e, card, id);
        if (r?.gone_at) return { error: 'That row was deleted.' };
        if (r && again) return null; // sent twice, because the first answer got lost
        if (!r && !fresh) return { error: 'That row was deleted.' };
        const had = r ? JSON.parse(r.vals) : {},
          next = { ...had };
        for (const [cid, value] of Object.entries(vals)) {
          const c = column(cid),
            v = c && clean(value, c.kind),
            old = c && (Object.hasOwn(had, cid) ? had[cid] : clean(undefined, c.kind));
          if (!c) return { error: 'That column was deleted.' };
          if (v === null)
            return { error: `A value is one line of text, at most ${MAX_VALUE.toLocaleString('en')} characters.` };
          if (Object.hasOwn(was, cid) && clean(was[cid], c.kind) !== old && v !== old)
            return { error: 'Someone changed that meanwhile.', now: old };
          next[cid] = v;
        }
        const text = JSON.stringify(next),
          size = sums.size + text.length - (r ? r.vals.length : 0);
        if (r && text === r.vals) return null;
        if (!r && sums.rows >= MAX_ROWS)
          return { error: `This card is full: ${MAX_ROWS.toLocaleString('en')} rows is the most.` };
        if (size > sums.size && !fits(size, sums.rows + (r ? 0 : 1)))
          return { error: 'This card is full. Delete some rows, or start another.' };
        sums.size = size;
        if (!r) sums.rows++;
        q.put.run(e, card, id, r ? r.n : ++n, text, rev);
        made = true;
        return null;
      }
      function drop(id) {
        const r = q.row.get(e, card, id);
        if (r && !r.gone_at) {
          q.drop.run(now(), rev, e, card, id);
          sums.rows--;
          sums.size -= r.vals.length;
          made = true;
        }
        return null;
      }
      function back(id) {
        const r = q.row.get(e, card, id);
        if (!r) return { error: 'That row is gone for good.' };
        if (!r.gone_at) return null;
        if (sums.rows >= MAX_ROWS || !fits(sums.size + r.vals.length, sums.rows + 1))
          return { error: 'This card is full, so the row can’t come back.' };
        q.put.run(e, card, id, r.n, r.vals, rev);
        sums.rows++;
        sums.size += r.vals.length;
        made = true;
        return null;
      }
      function setColumn({ id, name, kind, gone }) {
        const had = columns.find((c) => c.id === id);
        if (gone === true) {
          if (had && !had.gone) {
            if (columns.find((c) => !c.gone) === had)
              return { error: 'The first column stays: it’s what a new row starts with.' };
            had.gone = now();
            made = true;
          }
          return null;
        }
        const text = name === undefined && had ? had.name : cleanName(name);
        if (!text) return { error: 'That can’t be a column’s name.' };
        if (columns.some((c) => c !== had && !c.gone && sameName(c.name, text)))
          return { error: `There’s a column called “${text}” already.` };
        if ((!had || had.gone) && columns.filter((c) => !c.gone).length >= MAX_COLUMNS)
          return { error: `${MAX_COLUMNS} columns is the most.` };
        if (!fits(sums.size, sums.rows, [...columns.filter((c) => c !== had && !c.gone), { name: text }]))
          return { error: 'This card is too full for that. Delete some rows first.' };
        if (had) {
          if (had.gone || had.name !== text) made = true;
          had.name = text;
          delete had.gone;
        } else {
          columns.push({ id, name: text, kind: kind === 'tick' ? 'tick' : 'text' });
          made = true;
        }
        return null;
      }
      /** A row as a card sends it, by its columns' names. A name that's new becomes a column. */
      function fromCord({ n: name, put: row, drop: gone }) {
        if (gone !== undefined) return drop(gone);
        const hash = crypto.createHash('sha256').update(name).digest('hex'),
          id = row.id ?? `r-${hash.slice(0, 20)}`,
          vals = {};
        for (const [key, value] of Object.entries(row)) {
          if (key === 'id') continue;
          let c = columns.find((x) => !x.gone && sameName(x.name, key.trim()));
          if (!c) {
            const cid = `f-${crypto.randomBytes(8).toString('hex')}`,
              no = setColumn({ id: cid, name: key, kind: typeof value === 'boolean' ? 'tick' : 'text' });
            if (no) return no;
            c = column(cid);
          }
          vals[c.id] = value;
        }
        const no = put(id, vals, { fresh: true });
        if (!no && marking) q.mark.run(e, card, id);
        return no;
      }
      for (const [i, c] of changes.entries()) {
        if (typeof c?.newest === 'boolean') {
          if (c.newest !== newest) made = true;
          newest = c.newest;
          continue;
        }
        const id = c?.put ?? c?.drop ?? c?.back,
          wrong = c?.column ? typeof c.column.id !== 'string' || !COLUMN_ID.test(c.column.id) : !isRow(id);
        const said = wrong
          ? { error: 'That isn’t a change.' }
          : c.column
            ? setColumn(c.column)
            : c.put
              ? put(id, c.vals ?? {}, { was: c.was ?? {}, fresh: c.fresh === true, again: c.fresh === true })
              : c.drop
                ? drop(id)
                : back(id);
        if (said) no.push({ i, ...said });
      }
      let at = sent.log.length ? q.newest.get(e, card).at : 0;
      for (const c of sent.log) {
        if (!q.seen.run(e, card, c.n, at + 1).changes) continue;
        at++;
        const said = fromCord(c);
        if (said) no.push({ i: 'log', ...said });
      }
      if (sent.log.length) q.unsee.run(e, card, at - MAX_SEEN);
      if (made) q.save.run(e, card, JSON.stringify(columns), rev, s?.floor || 0);
      if (made && newest !== !!s?.newest) q.order.run(newest ? 1 : 0, e, card);
      if (bare && sums.rows) desk.mark(e); // what it leads to holds rows from now on (private.js)
      return null;
    });
    if (marking && !full) onMarked(e);
    return full || { ...read(e, card, body?.since), no };
  }

  /** Each card's count, for a page to see whether one was changed elsewhere. */
  function stamps(email) {
    const e = who(email);
    tidy(e);
    return Object.fromEntries(q.sets.all(e).map((s) => [s.card, s.rev]));
  }

  /** Rows of tables that can't come back themselves, for a new card to take over (leftover.js). */
  const { closed, take } = makeLeftover({ q, wipe, move, desk, onBoards, live, whole, read, now });

  /** The same table in a new card (copies.js): its columns and rows, and which of those came from outside Hetu. */
  function copy(email, from, card) {
    const e = who(email),
      s = q.set.get(e, String(from));
    if (!s) return { status: 200 };
    if (!CARD.test(card) || q.set.get(e, card)) return bad('That card has rows of its own.', 409);
    if (q.sets.all(e).length >= MAX_CARDS) return bad(`${MAX_CARDS} Records cards is the most.`);
    const marks = new Set(q.marks.all(e, s.card).map((r) => r.id));
    whole(() => {
      q.save.run(e, card, JSON.stringify(JSON.parse(s.columns).filter((c) => !c.gone)), 1, 0);
      if (s.newest) q.order.run(1, e, card);
      for (const r of q.live.all(e, s.card)) {
        q.put.run(e, card, r.id, r.n, r.vals, 1);
        if (marks.has(r.id)) q.mark.run(e, card, r.id);
      }
    });
    return { status: 200 };
  }

  /** Keep a copy of a card's rows as they are now, before something could change them all (made.js). The last few stay, for a month. why: said beside it. */
  function snap(email, card, why) {
    const e = who(email),
      s = q.set.get(e, String(card)),
      rows = s ? q.live.all(e, s.card).map((r) => [r.id, r.n, r.vals]) : [];
    if (!rows.length) return;
    const columns = JSON.stringify(live(JSON.parse(s.columns))),
      text = JSON.stringify(rows),
      last = q.lastCopy.get(e, s.card);
    if (last?.columns === columns && last.rows === text) return;
    q.addCopy.run(e, s.card, crypto.randomBytes(6).toString('hex'), now(), String(why).slice(0, 120), columns, text);
    for (const x of q.copies.all(e, s.card).slice(MAX_COPIES)) q.dropCopy.run(e, s.card, x.id);
  }
  /** The copies of a card's rows: [{ id, at, why, n }], n: how many rows. */
  function copies(email, card) {
    const e = who(email);
    tidy(e);
    return { status: 200, copies: q.copies.all(e, String(card)).map((x) => ({ ...x })) };
  }
  /** Put a copy back: the card holds those rows and columns again and no others. How it was until now is kept as a copy too. */
  function putBack(email, card, id) {
    const e = who(email),
      s = q.set.get(e, String(card)),
      had = s && q.oneCopy.get(e, s.card, String(id));
    if (!had) return bad('That copy is gone.', 404);
    whole(() => {
      const rev = s.rev + 1,
        columns = JSON.parse(had.columns),
        rows = JSON.parse(had.rows),
        stay = new Set(rows.map(([x]) => x));
      snap(e, s.card, 'Before rows were put back');
      for (const r of q.live.all(e, s.card)) if (!stay.has(r.id)) q.drop.run(now(), rev, e, s.card, r.id);
      for (const [x, n, vals] of rows) q.put.run(e, s.card, x, n, vals, rev);
      const others = JSON.parse(s.columns)
        .filter((c) => !columns.some((x) => x.id === c.id))
        .map((c) => ({ ...c, gone: c.gone || now() }));
      q.save.run(e, s.card, JSON.stringify([...columns, ...others]), rev, s.floor);
      desk.mark(e);
    });
    return read(e, card);
  }

  /** What a card gives out by its cords, for a chain here on the server (ai.js). */
  function textOf(email, card, outlet) {
    const { columns, rows } = read(email, card);
    return outlet === 'rows' ? asJson(columns, rows) : asTable(columns, rows);
  }

  /** The rows that may hold text from outside Hetu: they came by a cord or an agent while such text could reach the card. */
  const marked = (email, card) => new Set(q.marks.all(who(email), String(card)).map((r) => r.id));
  let fromOutside = () => false,
    onMarked = () => {};
  /** fn(email, card): whether text from outside can reach a card now (uses.js). then(email): rows were marked. */
  const watchOutside = (fn, then) => {
    fromOutside = fn;
    onMarked = then;
  };
  const count = (email, card) => q.sums.get(who(email), String(card)).rows;

  desk.countRows(count);
  return {
    tidyAll,
    read,
    change,
    marked,
    watchOutside,
    count,
    stamps,
    closed,
    take,
    copy,
    snap,
    copies,
    putBack,
    textOf,
  };
}
