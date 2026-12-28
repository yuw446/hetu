// Hetu's own code for Claude Code in a Work chat (card_read with hetu_code), for a fault that isn't in a card.
//
// Not after the chat read what's from a stranger or from outside Hetu: that can tell it what to do, and what it suggests can carry the code to a card that sends.

/** code(email, ask): forChats in code-reading.js, or null. board: agent-board.js. No: an error whose words the agent gets. */
export const makeHetuCode = ({ code, board, No }) =>
  async function hetuCode(r, ask) {
    if (!code) throw new No('Hetu’s code can’t be read here.');
    if (board.saw(r) || r.strange)
      throw new No(
        'Hetu’s code isn’t given to a chat that read something from outside this board: a card or file from someone else, what a site sent, or another board. So nothing was read. Go on without it. If you need it, tell Fran to ask for it in another chat that hasn’t.',
      );
    const { find, file, from_line, lines, in: below } = ask && typeof ask === 'object' ? ask : {},
      { problem, ...got } = await code(r.email, { find, file, from_line, lines, in: below });
    if (problem) throw new No(problem);
    return got;
  };
