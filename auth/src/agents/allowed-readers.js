// The rows of "What's allowed" (allowed.js) for the AIs that may read a board's own chat (chat-readers.js). quoted: how a name stands in a row.
export const readerRows = (quoted) => ({
  rows({ boardGate, desk }, e) {
    const given = boardGate?.users.readers.given(e) ?? [],
      names = given.length ? new Map(desk.list(e).map((b) => [b.id, b.name])) : null;
    return given.map(({ board, conn, at }) => ({
      id: `${board} ${conn}`,
      is: at,
      conn,
      at,
      what: `Reads what you write in the chat of the board ${quoted(names.get(board))}`,
      says: 'Not what an AI wrote there, and no files.',
    }));
  },
  end({ boardGate }, e, r) {
    const at = r.id.lastIndexOf(' ');
    return boardGate.users.readers.set(e, { board: r.id.slice(0, at), conn: r.id.slice(at + 1), on: false });
  },
});
