// Who hears what becomes of new code that goes in with an Apply (board-codes.js), from a board's chat or from an AI on the MCP (change-sets.js): the same as when it's used on its card.

/** All as in server.js; any of them may be missing. */
export function hearCode({ undoing, story, agent, jobs, boardGate }) {
  const hears = {
    used: undoing?.used,
    what: (email, id, offer) => ((x) => (x?.offer === offer ? x.what : ''))(story?.list(email)[id]?.next),
    wentBack: story?.wentBack,
    undone: agent?.undone,
    left: (email, id) => [story, jobs].forEach((x) => x?.left(email, id)),
  };
  agent?.offers?.codes.hears(hears);
  boardGate?.codes.hears(hears);
  if (boardGate) agent?.offers?.together.knowsToo(boardGate.forCards);
}
