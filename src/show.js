// Bringing Fran to something on the desk: a tour that an agent leads, and a question to come and look. The work is in auth/src/boards/tour.js and looks.js.
const RW = { readOnlyHint: false, destructiveHint: false, openWorldHint: false };

export const SHOW_TOOLS = [
  {
    name: 'board_show',
    annotations: { title: 'Guide the view of the desk', ...RW },
    description:
      "Move the view of Fran's open desk to a board or to some of its cards, while Fran watches: to point at what you just made, or to walk through a board step by step. It only moves the view: it presses, runs and changes nothing, except that a card in a closed stack has it opened. The first call asks Fran on the desk (say what it's about) and answers with a tour id; pass that in every later call. Nothing moves until Fran presses Allow, and Fran can take over at any moment. Each call answers once the view has arrived, or says why it hasn't: read its \"next\" and follow it. Use it when Fran asks to be shown or to watch, or after offering; not for every small change. Go one thing at a time, with a short caption, and finish with end: true.",
    inputSchema: {
      type: 'object',
      properties: {
        tour: { type: 'string', description: 'The id the first call answered with. Left out: ask for a new tour' },
        about: {
          type: 'string',
          description:
            'For a new tour: what you want to show, in a few words, like "The haiku contest". Up to 60 characters',
        },
        board: {
          type: 'string',
          description: "A board's name or id. Left out: the board the cards are on, or the one changed last",
        },
        cards: {
          type: 'array',
          maxItems: 12,
          items: { type: 'string' },
          description: 'The ids of the cards to look at, from board_get. Left out: the whole board',
        },
        joined: { type: 'boolean', description: 'true: also fit in the cards that these are plugged into' },
        caption: {
          type: 'string',
          description: 'What Fran reads while looking: a sentence or two, up to 200 characters',
        },
        end: { type: 'boolean', description: 'true: the tour is over (with tour, and nothing else)' },
      },
    },
  },
  {
    name: 'view_ask',
    annotations: { title: 'Ask to come and look', ...RW },
    description:
      'Ask Fran to come and look at one place on the desk, whenever there’s time: a board, some of its cards, or a part of a board. A question waits on the desk for a day, also while it’s closed, with your name, the place and your why. Nothing moves until Fran presses Go, which brings Fran there; one more press leads back. It answers at once, so go on with your work: call again with only ask to hear whether Fran went. Use it when something is ready to be seen or needs Fran’s eyes, or when Fran asks to be taken somewhere. Not for every small change, and never twice for one thing: Fran can say not now, and then you leave it. To walk Fran through several things while you talk, use board_show. In the chat, give the link in the answer too.',
    inputSchema: {
      type: 'object',
      properties: {
        why: {
          type: 'string',
          description: 'What there is to see, in a few words, like "The new chart is ready". Up to 120 characters',
        },
        board: {
          type: 'string',
          description: "A board's name or id. Left out: the board the cards are on, or the one changed last",
        },
        cards: {
          type: 'array',
          maxItems: 12,
          items: { type: 'string' },
          description: 'The ids of the cards to look at, from board_get. Left out: the whole board, or shows',
        },
        shows: {
          type: 'object',
          description:
            'In place of cards: the part of the board to bring into view, in the same coordinates as "shows" in board_view and "at" in board_get. It’s fitted into the window, so its size sets the zoom',
          properties: {
            x: { type: 'number' },
            y: { type: 'number' },
            width: { type: 'number' },
            height: { type: 'number' },
          },
          required: ['x', 'y', 'width', 'height'],
        },
        ask: { type: 'string', description: 'The id a call answered with, alone: how that question stands' },
        take_back: { type: 'boolean', description: 'true, with ask: you no longer need Fran to look' },
      },
    },
  },
];
