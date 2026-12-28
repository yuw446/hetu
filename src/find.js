// Finding a card that's there before making another: the tools card_find and artifact_list, and what artifact_make takes for a card that's new all the
// same. The desk's service does the work (auth/src/custom/find.js), reached like the board tools (boards.js).
const RO = { readOnlyHint: true, openWorldHint: false };
export const FIND_TOOLS = [
  {
    name: 'card_find',
    annotations: { title: 'Find a card by what it does', ...RO },
    description:
      "Find cards that do something already, by what you mean and not by their exact names, in English or Chinese: the custom cards made for Fran's desk, those in Fran's library and Hetu's own kinds. Call it before you make a card or plan several, with one phrase for each job, like \"make video look like an old television\". Each phrase gives up to 8 cards, closest first, with what each does, its inlets and outlets and the boards it's on; the last ones can be far off, so read what they do. Then use the first of these that does it: a card as it is, the same card set up differently, a few cards joined by cords, and only then a new one. An artifact or a kind goes on a board with board_add_card; one in the library is added by Fran.",
    inputSchema: {
      type: 'object',
      properties: {
        needs: {
          type: 'array',
          maxItems: 8,
          items: { type: 'string', maxLength: 200 },
          description: 'What you need, one job in each phrase',
        },
        takes: { type: 'string', description: 'Only cards with an inlet of this type, like "video"' },
        gives: { type: 'string', description: 'Only cards with an outlet of this type, like "number"' },
      },
      required: ['needs'],
    },
  },
  {
    name: 'artifact_list',
    annotations: { title: 'List artifacts', ...RO },
    description:
      "Every custom artifact made for Fran's desk: what it does, its ports, and the boards it's on. The list is long: to see whether a card for something exists, card_find is quicker.",
    inputSchema: { type: 'object', properties: {} },
  },
];
/** For artifact_make, once an agent has seen the cards that are close. */
export const FRESH = {
  not_these: {
    type: 'array',
    items: { type: 'string' },
    description:
      'The ids of the close cards you looked at, from card_find or from an answer that made nothing yet. Empty when Fran asked for this very card or brought its code',
  },
  why_new: {
    type: 'string',
    description:
      'With not_these: one line, up to 200 characters, on what those cards don’t do. Fran reads it in the card version history',
  },
};
