// The chat of a card on Fran's desk, for Fran's agents: reading it and adding to it. The desk's service does the work (auth/src/agents/talks.js),
// reached like the board tools (boards.js). What Fran writes in one is a wish (wishes.js). Agents only add: taking a message off stays with Fran.
const RO = { readOnlyHint: true, openWorldHint: false },
  RW = { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false };
const ID = { type: 'string', description: "The card's id, from board_get or board_selected" };
export const TALK_TOOLS = [
  {
    name: 'card_chat',
    annotations: { title: "Read a card's chat", ...RO },
    description:
      "The chat of one card on Fran's desk, its last 20 messages: what Fran wrote there, and what AIs answered or changed. With it comes the card version history as story, if it has one: what changed in its versions and why. Read it before you go on with a card that others worked on. What waits for an answer, on every card, is in pending_messages. A message may have pictures or files, named in attached: call this again with file to see one. To go through what was said lately, leave card out and give since: you get which cards' chats have something new, without the words. A board's own chat is only in it where Fran lets you read what they typed there.",
    inputSchema: {
      type: 'object',
      properties: {
        card: ID,
        file: {
          type: 'string',
          description:
            'The id of a file in this chat, from attached: you get that picture or its text instead of the messages',
        },
        since: {
          type: 'string',
          description:
            'Only without card: a time, like 2026-12-27T13:00:00Z. The answer has the cards whose chats got messages after it, the newest first',
        },
        board: {
          type: 'string',
          description:
            "Only with since, and without card: the id of a board that since listed with board_chat. You get what Fran typed in that board's own chat after that time",
        },
      },
    },
  },
  {
    name: 'card_chat_add',
    annotations: { title: "Add to a card's chat", ...RW },
    description:
      "Keep an exchange with Fran about a card in that card's chat on the desk. Hetu sees nothing of the chat you're in, so what you don't add isn't there. Call it when Fran and you talked about one card or worked on it: once for each question or change, after you've told Fran. A message that Fran left on the card is a wish: answer that with wish_done instead. Put in answer what you told Fran, or what you changed and why, and in asked what Fran asked, as near to their words as you can. Leave out what isn't about the card, and anything private that Fran told you. Only Fran can take it off again. A chat holds 100 messages.",
    inputSchema: {
      type: 'object',
      properties: {
        card: ID,
        asked: { type: 'string', description: 'What Fran asked in your chat, up to 500 characters' },
        answer: {
          type: 'string',
          description:
            "Your answer, or what you changed: plain, short Markdown, up to 4,000 characters. [[card:ID]] shows a card's name as a button that leads to it",
        },
      },
      required: ['card', 'answer'],
    },
  },
];
