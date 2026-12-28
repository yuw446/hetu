// Taking one custom card's code back to an older version, with the cords that came out since: for undoing a whole job (../agents/undoing.js).
// The older version comes back as a new one, so this can be undone as well.
import { controlAt, portsOf, plugged, refusal, KEY_IN } from '../../desk/cords/patch.js';
import { Trouble } from './bring.js';
import { shapeOf, differs } from '../../desk/custom/fits.js';
import { statedIn } from '../../desk/custom/schema.js';

export function makeUndo(made) {
  const {
    db,
    desk,
    now,
    q,
    who,
    most,
    get,
    change,
    editing,
    heldAs,
    unfit,
    crowded,
    reaches,
    copyRows,
    bring,
    bad,
    No,
    HELD,
    older,
    placed,
    kindBy,
  } = made;
  // The cords that came out as a version changed the sockets: before that version, they were in.
  db.exec(`CREATE TABLE IF NOT EXISTS desk_made_cords (email TEXT NOT NULL, id TEXT NOT NULL, n INTEGER NOT NULL, board TEXT NOT NULL, cords TEXT NOT NULL, at INTEGER NOT NULL,
      PRIMARY KEY (email, id, n, board));`);
  const c = {
    put: db.prepare(
      'INSERT OR REPLACE INTO desk_made_cords (email, id, n, board, cords, at) VALUES (?, ?, ?, ?, ?, ?)',
    ),
    old: db.prepare('DELETE FROM desk_made_cords WHERE email = ? AND id = ? AND n <= ?'),
    since: db.prepare('SELECT * FROM desk_made_cords WHERE email = ? AND id = ? AND n > ? ORDER BY n DESC'),
  };
  /** Version n took these cords out of a board. */
  function out(e, id, n, board, cords) {
    c.old.run(e, id, n - most(e));
    if (cords.length) c.put.run(e, id, n, board, JSON.stringify(cords), now());
  }
  /** Plug in again what came out after version n, where it still fits and nothing has taken its place. Answers how many are in, and how many aren't. */
  function plugBack(e, id, n) {
    let back = 0,
      left = 0;
    for (const row of c.since.all(e, id, n)) {
      const cords = JSON.parse(row.cords);
      let put = 0;
      const r = desk.change(
        e,
        row.board,
        (layout) => {
          for (const cord of cords) {
            // A key needs a yes of its own, and which controls have a cord is kept elsewhere.
            if (cord.in === KEY_IN || controlAt(cord.in) || refusal(layout, cord)) continue;
            const inn = portsOf(layout.panes.find((p) => p.id === cord.to)).in.find((p) => p.name === cord.in);
            if (inn?.single && layout.cables.some((x) => x.to === cord.to && x.in === cord.in)) continue;
            layout.cables = plugged(layout, cord);
            put++;
          }
        },
        { code: true, asked: true },
      );
      if (r.status !== 200) put = 0;
      back += put;
      left += cords.length - put;
    }
    return { back, left };
  }
  /** Code since version n converted what its cards saved (hetu.convert): give each what it had before that, and keep what it has now as an older save. Answers how many got theirs. */
  function dataBack(e, a, n) {
    const since = Array.from({ length: a.version + 1 - n }, (_, i) => n + 1 + i); // the one that's being made too
    if (!since.some((v) => statedIn(q.version.get(e, a.id, v)?.code)?.converts)) return 0;
    let count = 0;
    for (const { pane } of placed(e, a.id)) {
      const r = q.card.get(e, pane.id),
        was = older.lastBefore(e, pane.id, a.id, since);
      if (!r || !was) continue;
      const d = differs(was.shape, shapeOf(JSON.parse(r.state)));
      if (!d.kinds.length && !d.gone.length && !d.more.length) continue;
      const { state } = older.one(e, pane.id, was.n);
      if (older.before(e, pane.id, r.state, { made: a.id, code: a.version, at: r.updated_at }) === null)
        throw new No('There’s no room to keep what a card has now, so going back would lose it.');
      q.saveCard.run(e, pane.id, state, r.outs, '', r.called, now());
      q.kinded.run(kindBy(e, a.id, was.code), e, pane.id);
      q.turned.run(e, pane.id);
      count++;
    }
    return count;
  }
  /** { a, old } when it can go back to version n, or { no }. seen: the version the person saw it on: if there's a newer one by now, nothing is done. */
  function look(e, id, n, seen) {
    const a = get(e, String(id)),
      old = a && Number.isSafeInteger(n) ? get(e, a.id, n) : null,
      no = a && desk.locks.made(e, a.id);
    if (!a) return { no: bad('This card isn’t there any more.', 404) };
    if (no) return { no };
    if (a.version !== seen) return { no: bad('It was changed again just now. Look at it first.', 409) };
    if (!old) return { no: bad('The version from before isn’t kept any more.', 409) };
    if (heldAs(e, a, old, old.code)) return { no: bad(HELD(), 409) };
    const d = editing(e, a);
    if (d && (d.open || d.code !== d.base_code || d.more !== '{}'))
      return {
        no: bad('Its code is open in the editor, or has changes there that aren’t saved. Finish those first.', 409),
      };
    const full =
      unfit(e, old) || crowded(e, old.code.length - (q.oldSize.get(e, a.id, a.version + 1 - most(e)).n || 0));
    return full ? { no: full } : { a, old };
  }
  /** Get what that version loads, which takes a while. Answers why it can't go back, or null. */
  async function readyBack(email, id, n, seen) {
    const { no, old } = look(who(email), id, n, seen);
    if (no) return no;
    try {
      await bring.prepare(old.code);
      return null;
    } catch (err) {
      if (!(err instanceof Trouble)) throw err;
      return bad(err.message);
    }
  }
  /** Back to version n, once it's ready. It waits for nothing. data: with what its cards had, where newer code converted it. */
  function backNow(email, id, n, seen, { data = false } = {}) {
    const e = who(email),
      { no, a, old } = look(e, id, n, seen);
    if (no) return no;
    db.exec('SAVEPOINT undoing');
    try {
      for (const y of reaches(e, a.id)?.rows.keys() || [])
        copyRows(e, y, `Before version ${a.version + 1} of ${a.name}`);
      // The person's by the press, but whoever had a hand in the older version still did (as in goBack, made-saves.js).
      const v = q.version.get(e, a.id, n),
        hands = [
          ...JSON.parse(v.helped),
          ...(v.wrote_conn ? [v.wrote_conn] : []),
          ...(v.by === 'you' ? [] : [v.conn || '']),
        ];
      change(e, a, { name: a.name, about: a.about, code: old.code, ports: old.ports, hosts: old.hosts }, 'you');
      q.helped.run(JSON.stringify([...new Set(hands)]), e, a.id, a.version + 1);
      const cords = plugBack(e, a.id, n),
        saves = data ? dataBack(e, a, n) : 0;
      db.exec('RELEASE undoing');
      return { status: 200, version: a.version + 1, cords, ...(saves ? { data: saves } : {}) };
    } catch (err) {
      db.exec('ROLLBACK TO undoing; RELEASE undoing');
      if (err instanceof No) return bad(err.message, 409);
      throw err;
    }
  }
  /** Both in one: looked at again in between, as getting it takes a while. */
  const backTo = async (...of) => (await readyBack(...of)) || backNow(...of);
  return { out, back: { backTo, readyBack, backNow } };
}
