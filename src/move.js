// Moving cards from one of Fran's boards to another. The desk's service does the work (auth/src/custom/made-carry.js), reached
// like the board tools (boards.js).
export const MOVE_TOOLS = [
  {
    name: 'board_move_cards',
    annotations: {
      title: 'Move cards to another board',
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: false,
      openWorldHint: false,
    },
    description:
      "Move cards from one board to another, all of them or none. Each card stays the one it was: its id and with it its link, what's in it, its versions and chat, and the cords between the cards that go along. Cords to cards that stay are unplugged, and the answer lists them (unplugged), so move what works together in one call. A stack takes along what's in it. The cards stand as they were arranged, under what's on the other board; board_stack can group them there. Do it when Fran asks. Custom cards go at once. When there's a built-in card among them, a note too, Fran has to allow the move (access_ask), one yes for the whole call, and so for room when the other board has too little. Sensitive cards are only Fran's to move. For a new board, make it first with board_make. To undo it, move the cards back and plug the unplugged cords in again.",
    inputSchema: {
      type: 'object',
      properties: {
        board: {
          type: 'string',
          description: "The board they're on: its name or id. Left out: the board changed last",
        },
        cards: {
          type: 'array',
          minItems: 1,
          maxItems: 160,
          items: { type: 'string' },
          description: "The cards' ids, from board_get. A stack's id stands for all that's in it",
        },
        to: { type: 'string', description: 'The board to move them to: its name or id' },
      },
      required: ['cards', 'to'],
    },
  },
];
