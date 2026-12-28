// What an agent says of its own work. card_working: which card it's at, for the ring round that (auth/src/agents/working.js).
// board_working: what it has to do on a board, for the bar that Fran follows there (auth/src/agents/doing.js, auth/desk/agents/doing-bar.js).
const RW = { readOnlyHint: false, destructiveHint: false, openWorldHint: false };
export const WORKING_TOOLS = [
  {
    name: 'card_working',
    annotations: { title: 'Mark a card as being worked on', ...RW },
    description:
      "Show Fran which card you're working on: the open desk draws a ring round it with a few words on what you're changing, and the card goes on working as it was. Hetu does this by itself for a custom card whose code you read for a change, test or update, so call it only for another card, like a semantic card whose prompt you're rewriting, to say something else on it, or with done: true when you stop without a change. It goes away with your artifact_update or board_set_card, or after ten minutes; call again if you need longer. Fran can clear it. It gives you no permission. One agent at a time changes a custom card's code: while you're marked there others wait, and if another is, you're told your place in line.",
    inputSchema: {
      type: 'object',
      properties: {
        card: { type: 'string', description: "The card's id, from board_get" },
        doing: { type: 'string', description: 'What you\'re changing, like "adding a chart". Up to 60 characters' },
        done: { type: 'boolean', description: 'true: you stopped working on it, or no longer wait for your turn' },
      },
      required: ['card'],
    },
  },
  {
    name: 'board_working',
    annotations: { title: 'Say what you have to do', ...RW },
    description:
      'Show Fran your task list on the open board: a small bar there says what each agent has to do, what it is at and what is done. Send it before you change a board in more than one step, and again, whole, whenever a task begins or is done: the last one counts. 3 to 7 tasks in plain words that Fran would use, like "Make the card for the water", with one of them doing at a time. An empty list takes it away. It is only shown: it starts nothing, gives you no permission, and other agents are not told of it. All chats of your AI app share one list for each board.',
    inputSchema: {
      type: 'object',
      properties: {
        board: { type: 'string', description: "The board's name or id" },
        tasks: {
          type: 'array',
          maxItems: 12,
          description: 'All of them, in order, those that are done too',
          items: {
            type: 'object',
            properties: {
              task: { type: 'string', description: 'What it is, up to 60 characters' },
              state: { type: 'string', enum: ['todo', 'doing', 'done'], description: 'Left out: todo' },
              card: {
                type: 'string',
                description: "The id of the card it's about, if there is one: Fran can go to it",
              },
            },
            required: ['task'],
          },
        },
      },
      required: ['board', 'tasks'],
    },
  },
];
