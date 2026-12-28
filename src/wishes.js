// Wishes that Fran left on a board, for Fran's agents: reading them, taking one and saying it's done. The desk's service does the work
// (auth/src/agents/wishes.js), reached like the board tools (boards.js). Agents don't write, change or delete a wish: that stays with Fran.
// pending_messages was wish_list at first, and still answers to that (mcp.js).
const RO = { readOnlyHint: true, openWorldHint: false },
  RW = { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false };
const WISH = { type: 'string', description: 'Its id, from pending_messages, like "wish-0123456789ab"' };
export const WISH_TOOLS = [
  {
    name: 'pending_messages',
    annotations: { title: 'See the messages and wishes waiting on the boards', ...RO },
    description:
      'Pending messages: what Fran left on the boards for you. That is an idea for a card or a change (a wish), or a message in a card\'s chat, like a question or "Explain this card". Each is on the cord, the card or the empty place it\'s about, with Fran\'s words ("fran_wrote") and whether it\'s waiting, taken or done. Use it when Fran asks for pending messages, or to look at the wishes or messages, to explain the card they marked, or to check Hetu, and when Hetu says that something waits. You may answer a question whenever you find it. Make or change something only when Fran asks you to; otherwise mention it. board_get explains the ids.',
    inputSchema: {
      type: 'object',
      properties: {
        board: { type: 'string', description: "Only this board's: its name or id. Left out: every board's" },
      },
    },
  },
  {
    name: 'wish_take',
    annotations: { title: 'Take a wish', ...RW },
    description:
      'Take a wish before you work on it, so that Fran sees who is on it and no other agent starts on it too. Its tag on the board then has your name. The answer says how to go on, and brings the pictures and texts that came with it (attached). It gives you no permission: whatever asks Fran first still does. If the wish leaves something open that would change what you make, ask Fran. With back: true you give it back, when you stop.',
    inputSchema: {
      type: 'object',
      properties: {
        wish: WISH,
        back: { type: 'boolean', description: 'true: give it back, unfinished' },
        file: {
          type: 'string',
          description: 'For a wish you already have: only this file of it, by its id in attached',
        },
      },
      required: ['wish'],
    },
  },
  {
    name: 'wish_done',
    annotations: { title: 'Say a wish is done', ...RW },
    description:
      'Say that a wish you took is done, once the card is on the board, plugged in and tested. Fran then keeps it or takes it out, so call it only when it does what the wish says, and give the wish back otherwise. A wish on a card has a chat: put what you told Fran in answer.',
    inputSchema: {
      type: 'object',
      properties: {
        wish: WISH,
        card: {
          type: 'string',
          description:
            'The id of the card you put on the board for it. Left out: you changed a card that was there, or only answered',
        },
        answer: {
          type: 'string',
          description:
            "For a wish on a card: your answer to Fran, or what you changed and why, kept in the card's chat. Plain, short Markdown, up to 4,000 characters. [[card:ID]] shows a card's name as a button that leads to it",
        },
      },
      required: ['wish'],
    },
  },
];

/** What an agent means to make, when Fran's steps for a wish ask for a plan (auth/src/agents/process.js). */
export const PLAN_TOOLS = [
  {
    name: 'wish_plan',
    annotations: { title: 'Plan the cards for a wish', ...RW },
    description:
      'Say which cards a wish you took will take, before you write any code. Only when wish_take gave you steps with a plan among them. Fran sees the plan on the desk; it asks for nothing and allows nothing. Send it again when the plan changes: the last one counts.',
    inputSchema: {
      type: 'object',
      properties: {
        wish: WISH,
        cards: {
          type: 'array',
          minItems: 1,
          maxItems: 12,
          items: {
            type: 'object',
            properties: {
              name: { type: 'string', description: 'What the card is called, a few words, up to 60 characters' },
              how: {
                type: 'string',
                enum: ['new', 'change', 'use'],
                description:
                  'new: you write it. change: a card that is there. use: a card that is there or a built-in one, as it is',
              },
              id: {
                type: 'string',
                description: 'For change, and for use if it has one: the card’s id or its artifact’s',
              },
            },
            required: ['name', 'how'],
          },
        },
      },
      required: ['wish', 'cards'],
    },
  },
];
