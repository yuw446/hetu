// Which sockets of a custom card have no cord, said to the agent that changed them, so that it thinks of the cords too and doesn't leave them to the owner.

/** The names of a card's new sockets that nothing is plugged into. was, is: its ports, as { in, out }. */
export function looseOf(was, is, id, cables) {
  const fresh = (side, mine, socket) =>
    is[side]
      .filter((x) => !was[side].some((y) => y.name === x.name))
      .filter((x) => !cables.some((c) => c[mine] === id && c[socket] === x.name))
      .map((x) => x.name);
  return [...fresh('in', 'to', 'in'), ...fresh('out', 'from', 'out')];
}

/** What a change to an artifact did on the boards. on: its cards there, as [{ board, pane }]. gone: the cords that came out. */
export function onBoards(had, next, on, gone) {
  const loose = on.flatMap(({ board, pane }) => {
    const sockets = looseOf(had.ports, next.ports, pane.id, board.layout.cables);
    return sockets.length ? [{ card: pane.id, sockets }] : [];
  });
  return {
    cards: on.map((x) => ({ board: x.board.name, card: x.pane.id })),
    ...(gone.length ? { unplugged: gone } : {}),
    ...(loose.length
      ? {
          no_cord_in: loose,
          about_cords:
            'If what Fran asked for needs cords in these sockets, plug them in with board_cords. Don’t tell Fran how to.',
        }
      : {}),
  };
}
