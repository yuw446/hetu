// What was changed on the board from a Work chat (board-offers.js), kept with that chat, and taking it back.
//
// - The newest stands at the end of the chat for a day, or until the owner puts it away. From then on it's a line in the conversation, after the answer
//   that made it (desk/agents/board-did.js), and so are all before it.
// - Undo is there for a day, while the board is still as that left it, wherever it stands. Afterwards only what it did is kept.
// - They go with the chat: when it's emptied, and a month after it's gone. No agent reads them.
const DAY = 86_400_000,
  KEPT = 30 * DAY, // without a chat it belongs to
  EACH = 30, // for one chat
  LONG = 4000; // characters: texts in the lines go after a day when there's more
const SINCE = { status: 409, error: 'The board was changed since. Its versions are in the board’s settings.' };

/** desk, talks, trail: as in server.js. moves: made-moves.js. code: board-codes.js. told(email): something changed for an open page. */
export function makeBoardDone({ db, desk, talks, trail, conn, moves, code, No, told, now }) {
  // said: when it was suggested, which was before the answer that tells of it. did: { lines, left, was, is, auto, gave, codes }, with the board's versions before and after it.
  db.exec(`CREATE TABLE IF NOT EXISTS desk_board_done (email TEXT NOT NULL, id TEXT NOT NULL, card TEXT NOT NULL, board TEXT NOT NULL, said INTEGER NOT NULL,
      at INTEGER NOT NULL, did TEXT NOT NULL, away INTEGER NOT NULL DEFAULT 0, undone INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (email, id))`);
  // Until December 2026 only the last one of a chat was kept, beside what waits.
  db.exec(`INSERT OR IGNORE INTO desk_board_done (email, id, card, board, said, at, did)
      SELECT email, id, card, board, at, at, did FROM desk_board_offers WHERE state = 'applied' AND did != '';
    UPDATE desk_board_offers SET did = '' WHERE did != ''`);
  const q = {
    put: db.prepare('INSERT INTO desk_board_done (email, id, card, board, said, at, did) VALUES (?, ?, ?, ?, ?, ?, ?)'),
    byId: db.prepare('SELECT * FROM desk_board_done WHERE email = ? AND id = ?'),
    all: db.prepare('SELECT * FROM desk_board_done WHERE email = ? ORDER BY at DESC, rowid DESC'),
    away: db.prepare('UPDATE desk_board_done SET away = 1 WHERE email = ? AND id = ?'),
    undone: db.prepare('UPDATE desk_board_done SET undone = 1, did = ? WHERE email = ? AND id = ?'),
    over: db.prepare(`DELETE FROM desk_board_done WHERE email = ? AND card = ? AND id NOT IN
      (SELECT id FROM desk_board_done WHERE email = ? AND card = ? ORDER BY at DESC, rowid DESC LIMIT ${EACH})`),
    clear: db.prepare('DELETE FROM desk_board_done WHERE email = ? AND card = ? AND id != ?'),
    old: db.prepare('SELECT DISTINCT email, card FROM desk_board_done WHERE at < ?'),
    drop: db.prepare('DELETE FROM desk_board_done WHERE email = ? AND card = ? AND at < ?'),
    past: db.prepare('SELECT email, id, did FROM desk_board_done WHERE at < ?'),
    slim: db.prepare('UPDATE desk_board_done SET did = ? WHERE email = ? AND id = ?'),
  };
  const versionOf = (e, board) => desk.history.newest(e, board);
  /** What's told of one once it can't be taken back: no values, and no long texts. */
  const slim = ({ lines, left, auto }) =>
    JSON.stringify({
      lines: JSON.stringify(lines).length > LONG ? lines.map(({ said: _, ...l }) => l) : lines,
      ...(left?.length ? { left } : {}),
      ...(auto ? { auto } : {}),
    });

  /** r: the suggestion, as it waited. */
  function put(e, r, did) {
    q.put.run(e, r.id, r.card, r.board, r.at, now(), JSON.stringify(did));
    q.over.run(e, r.card, e, r.card);
  }
  /** Those of every chat, the newest first: { id, card, done, lines, said, at, auto, undo, undone, away }. undo: whether the board is still as that left it. away: it stands in the conversation, and not at the end. */
  function list(e) {
    const newer = new Set(); // chats that had one already
    return q.all.all(e).flatMap((r) => {
      const at = talks.at(e, r.card),
        { lines, left, auto, is, codes } = JSON.parse(r.did),
        recent = r.at > now() - DAY,
        away = !!r.away || !!r.undone || !recent || newer.has(r.card);
      newer.add(r.card);
      if (!at || at.b.id !== r.board) return [];
      return [
        {
          ...{ id: r.id, card: r.card, done: true, lines, said: r.said, at: r.at },
          ...(left ? { left } : {}),
          ...(auto ? { auto: true } : {}),
          undo: recent && !r.undone && versionOf(e, r.board) === is && code.asLeft(e, codes),
          ...(r.undone ? { undone: true } : {}),
          ...(away ? { away: true } : {}),
        },
      ];
    });
  }
  /** Take one back: at once, or after a while when it used code, since what the older code loads is got first. */
  function undo(e, id) {
    const r = q.byId.get(e, id),
      did = r && !r.undone && r.at > now() - DAY && JSON.parse(r.did);
    if (!did || versionOf(e, r.board) !== did.is || !code.asLeft(e, did.codes)) return SINCE;
    if (!did.codes?.length) return undoNow(e, r, did);
    return code.readyBack(e, did.codes).then((no) => {
      if (no) return { status: 409, error: no };
      const same = q.byId.get(e, id);
      return same && !same.undone && versionOf(e, r.board) === did.is ? undoNow(e, r, did) : SINCE;
    });
  }
  function undoNow(e, r, did) {
    let then = () => {};
    try {
      desk.asOne(e, () => {
        const gave = did.gave?.length ? moves.undo(e, did.gave) : { status: 200 };
        if (gave.changed)
          throw new No(
            'A setting that moved was changed since. The card’s own content version history has what it was.',
          );
        if (gave.status !== 200) throw new No(gave.error);
        if (did.codes?.length) then = code.back(e, did.codes);
        const back = versionOf(e, r.board) === did.was ? gave : desk.goBack(e, r.board, did.was);
        // With the older code its new sockets went, and the cords at them, which may be all there was.
        if (back.status !== 200 && !(back.same && did.codes?.length))
          throw Object.assign(new No(back.error), { status: back.status });
        q.undone.run(slim(did), e, r.id);
      });
    } catch (err) {
      if (!(err instanceof No)) throw err;
      return { status: err.status || 409, error: err.message };
    }
    trail.tell({ do: 'board-undone', who: e, conn, card: r.card, board: r.board, id: r.id });
    then();
    told(e);
    return { status: 200 };
  }
  /** The owner put it away: it goes to its place in the conversation. */
  function away(e, id) {
    q.away.run(e, id);
    told(e);
    return { status: 200 };
  }
  /** The chat was emptied. What still stands at its end stays there, for its Undo. */
  const cleared = (e, card) => q.clear.run(e, card, list(e).find((x) => x.card === card && !x.away)?.id ?? '');
  function tidy() {
    const was = now() - KEPT;
    for (const r of q.old.all(was)) if (!talks.withChats(r.email).has(r.card)) q.drop.run(r.email, r.card, was);
    for (const r of q.past.all(now() - DAY)) {
      const less = slim(JSON.parse(r.did));
      if (less !== r.did) q.slim.run(less, r.email, r.id);
    }
  }
  return { put, list, undo, away, cleared, tidy };
}
