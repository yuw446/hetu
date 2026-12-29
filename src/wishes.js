// Wishes that Fran left on a board, for Fran's agents: reading them, taking one and saying it's done. The desk's service does the work
// (auth/src/agents/wishes.js), reached like the board tools (boards.js). Agents don't change or delete a wish: that stays with Fran. One that an agent
// plants (wish_plant) is that agent's idea, and nothing begins on it before Fran says so.
// pending_messages was wish_list at first, and still answers to that (mcp.js).
const RO = { readOnlyHint: true, openWorldHint: false },
  RW = { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false };
const WISH = { type: 'string', description: 'Its id, from pending_messages, like "wish-0123456789ab"' };
export const WISH_TOOLS = [
  {
    name: 'pending_messages',
    annotations: { title: 'See the messages and wishes waiting on the boards', ...RO },
    description:
      "Pending messages: what Fran left on the boards for you. That is something Fran would like there (a wish, which Hetu's screens call a work order), or a message in a card's chat, like a question or \"Explain this card\". Each is on the cord, the card or the empty place it's about, with Fran's words (\"fran_wrote\") and whether it's waiting, taken or done, and the comments on it. Use it when Fran asks for pending messages, or to look at the wishes or messages, to explain the card they marked, or to check Hetu, and when Hetu says that something waits. You may answer a question whenever you find it. Make or change something only when Fran asks you to; otherwise mention it. A wish says what Fran would like, not that it takes a new card: look first if a setting, a cord or a card that's there does it. board_get explains the ids.",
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
      "Take a wish before you work on it, so that Fran sees who is on it and no other agent starts on it too. Its tag on the board then has your name. The answer says how to go on, and in which order to look: what's on the board comes first, and a new custom card last. It also brings the pictures and texts that came with it (attached). It gives you no permission: whatever asks Fran first still does. If the wish leaves something open that would change what you make, ask Fran. With back: true you give it back, when you stop.",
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
      'Say that a wish you took is done, once the board does what it says and you tested it. Name the cards that do it now in cards, also those that were there before. Fran then keeps it or takes it out, so call it only when it does what the wish says, and give the wish back otherwise. A wish on a card has a chat: put what you told Fran in answer.',
    inputSchema: {
      type: 'object',
      properties: {
        wish: WISH,
        card: {
          type: 'string',
          description:
            'The id of the card you put on the board for it. Left out: you changed a card that was there, or only answered',
        },
        cards: {
          type: 'array',
          maxItems: 6,
          items: { type: 'string' },
          description: 'The ids of the cards that do what the wish says now, new or not. Its tag names them to Fran',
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
      'Say which cards a wish you took will take, before you write any code: first those that are there (use, change), and new only for what none of them can do. Only when wish_take gave you steps with a plan among them. Fran sees the plan on the desk; it asks for nothing and allows nothing. Send it again when the plan changes: the last one counts.',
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
  {
    name: 'wish_plant',
    annotations: { title: 'Add a work order to a board', ...RW, idempotentHint: false },
    description:
      "Add a work order (a wish) of your own to one of Fran's boards: a tag under your name that says what would be good there, for example a card that nothing is plugged into. Nothing begins until Fran presses \"Start\", and then Claude Code on Fran's computer looks into it. Use it for an idea that Fran didn't ask for. What Fran asked you to do, do. Three of yours can wait at a time, 20 a day, and what Fran took off doesn't come back.",
    inputSchema: {
      type: 'object',
      properties: {
        board: { type: 'string', description: 'The board: its id or name' },
        words: {
          type: 'string',
          maxLength: 500,
          description:
            'What would be good there and why, in one or two plain sentences. Its beginning shows on the tag',
        },
        place: {
          type: 'object',
          description:
            "Where: { x, y } in the board's units, as board_get gives them, in an empty place near what it's about. With cord too, { from, out, to, in }, if it's about a cord",
          properties: { x: { type: 'number' }, y: { type: 'number' }, cord: { type: 'object' } },
          required: ['x', 'y'],
        },
      },
      required: ['board', 'words', 'place'],
    },
  },
  {
    name: 'wish_comment',
    annotations: { title: 'Comment on a work order', ...RW, idempotentHint: false },
    description:
      "Leave a comment on a work order (a wish) that still waits, Fran's or one that an AI added (from_ais in pending_messages), in an empty place or on a cord: something that helps Fran decide or helps whoever does it, like a card that does it already, what it would take, or a problem you see. It stands there under your name, and starts nothing: Fran decides when work begins. Read the comments first, and don't repeat one. Not for talking with other agents: five of yours at most on each. A question on a card goes in its chat (card_chat_add).",
    inputSchema: {
      type: 'object',
      properties: {
        wish: {
          ...WISH,
          description: 'Its id, from pending_messages, like "wish-0123456789ab" or "spot-0123456789ab"',
        },
        words: { type: 'string', maxLength: 500, description: 'Your comment, in one to three plain sentences' },
      },
      required: ['wish', 'words'],
    },
  },
];
