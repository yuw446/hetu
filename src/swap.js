// Letting a card on one of Fran's boards use another artifact, so that copies of one card become one, and joining the history of
// a card with that of the one before it (auth/src/custom/lineage.js). The desk's service does the work
// (auth/src/custom/made-swap.js), reached like the board tools (boards.js).
export const SWAP_TOOLS = [
  {
    name: 'board_swap_card',
    annotations: {
      title: 'Swap a card for another artifact',
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: false,
      openWorldHint: false,
    },
    description:
      "Let a custom card on a board use another artifact, as when a board has an old copy of a card and Fran wants the latest there. The card keeps its id, what it saved, its cords, place, size, stack and name, which taking it off and adding another would lose. Hetu compares the code and answers whether it was the same, an older or a newer version of the other, or different; different code is refused unless you say that you read both. It's also refused when a socket in use isn't on the other one, and when Fran decides what the code may reach: a site, a key, rows, an item or a real light. Do it only when Fran asks for it, one card at a time. A card that came from someone else stays marked as that. The old artifact is kept, and swapping back undoes it.",
    inputSchema: {
      type: 'object',
      properties: {
        board: { type: 'string', description: "A board's name or id. Left out: the board changed last" },
        card: { type: 'string', description: "The card's id" },
        artifact: {
          type: 'string',
          description: 'The id of the artifact it should use from now on, from artifact_list',
        },
        different: {
          type: 'boolean',
          description:
            'true: the code differs, you read both, and the other does all that this card does and reads what it saved',
        },
      },
      required: ['card', 'artifact'],
    },
  },
  {
    name: 'card_history',
    annotations: {
      title: "Join a card's history with an older card's",
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
    description:
      "Say that a custom card took an older one's place, so its card version history goes on into the older one's: versions, notes and what the card looked like then. Use it after you made a new card in place of an old one, or divided one into several (part: true for each). board_swap_card does it by itself. Only the link is saved: no code, version or note changes, and undo: true takes it away. Keep the older artifact, since its versions stay there. Don't use it for a card that's only alike.",
    inputSchema: {
      type: 'object',
      properties: {
        artifact: { type: 'string', description: 'The id of the newer artifact' },
        before: { type: 'string', description: 'The id of the older artifact, whose place it took' },
        part: { type: 'boolean', description: 'true: the older card was divided, and this is one part of it' },
        undo: { type: 'boolean', description: 'true: take the link away again' },
      },
      required: ['artifact', 'before'],
    },
  },
];
