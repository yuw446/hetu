// Wishes of someone who isn't this Hetu's owner, for their own AI (own.js). They're kept and held as everyone's are (wishes.js), by the
// person they're from, so no AI but their own hears of one. What differs is here:
// - One is left on a cord or in an empty place. A wish on a card is a message in that card's chat (talks.js), which only an owner has.
// - Their AI adds only the kinds of card in own-gate.js, so it's told to give back a wish that needs another.
// - "Make it now" isn't here: it starts Claude Code on a computer, and that's for an owner.
const looks = (title) => ({ title, readOnlyHint: true, openWorldHint: false }),
  changes = (title) => ({ title, readOnlyHint: false, destructiveHint: false, openWorldHint: false });
const text = (description) => ({ type: 'string', description });

export const OWN_WISHES = [
  {
    name: 'pending_messages',
    annotations: looks('Look at the wishes'),
    description:
      'What the person wishes for on their boards: each is left on a cord or in an empty place, with their words (person_wrote) and whether it’s waiting, taken or done. Use it when they ask you to look at their wishes, or when board_get says that some wait. Make something only when they ask you to; otherwise mention it.',
    inputSchema: {
      type: 'object',
      properties: { board: text('Only this board’s: its name or id. Left out: every board’s') },
    },
  },
  {
    name: 'wish_take',
    annotations: changes('Take a wish'),
    description:
      'Take a wish before you begin on it, so that its tag on the board says you’re on it. Three at a time. With back: true you give back one that you can’t do.',
    inputSchema: {
      type: 'object',
      properties: {
        wish: text('Its id, from pending_messages'),
        back: { type: 'boolean', description: 'true: give it back, so that it waits again' },
      },
      required: ['wish'],
    },
  },
  {
    name: 'wish_done',
    annotations: changes('Say a wish is done'),
    description:
      'Say that a wish you took is done. The person then looks at it on the board, and keeps it or takes it out.',
    inputSchema: {
      type: 'object',
      properties: {
        wish: text('Its id'),
        card: text('The id of the card you made for it, if you added one since you took it'),
      },
      required: ['wish'],
    },
  },
];
const NAMES = new Set(OWN_WISHES.map((t) => t.name));
export const isWish = (name) => NAMES.has(name);

const CANT =
  'If none of the kinds of card you can add does it, give the wish back with wish_take and back: true, and tell the person what it would need.';
const NEXT = {
  pending_messages:
    'Take one with wish_take before you begin, and only when the person asks you to. Otherwise mention it.',
  cord: `Look at the board with board_get. If it wants a card in this cord, add one with a fitting inlet and outlet, plug it in between with board_cords, and unplug the old cord. Then call wish_done with the new card’s id. ${CANT}`,
  place: `Look at the board with board_get, add the card, plug it into what it goes with, and call wish_done with its id. ${CANT}`,
  wish_done: 'Its tag on the board now says it’s ready. Tell the person what you made, and what you couldn’t.',
};
const STANDS = { 'done, Fran hasn’t looked yet': 'done, the person hasn’t looked yet' };
/** One wish as wishes.js gives it, in words for anyone's AI. */
const forTheirs = ({ fran_wrote, stands, next, ...w }) => ({
  ...w,
  ...(fran_wrote === undefined ? {} : { person_wrote: fran_wrote }),
  stands: STANDS[stands] ?? stands,
});

/** One of the tools above, as this person: { status, … } or { status, message }. */
export function useWish(wishes, email, conn, name, args) {
  const { status, ...r } = wishes.tool(email, name, args, conn);
  if (status !== 200) return { status, message: r.message };
  wishes.wasRead(email, name, r, conn);
  if (name === 'pending_messages')
    return { status, wishes: r.wishes.map(forTheirs), ...(r.next ? { next: NEXT.pending_messages } : {}) };
  const next = name === 'wish_done' ? NEXT.wish_done : r.where && (r.where.cord ? NEXT.cord : NEXT.place);
  return { status, ...forTheirs(r), ...(next ? { next } : {}) };
}

/** What the desk of someone who isn't an owner may send about a wish: only the parts named here. Answers { body }, or { error }. */
export function plainWish(method, sent) {
  const b = sent && typeof sent === 'object' ? sent : {};
  if (method !== 'POST') return { body: { id: b.id, text: b.text, state: b.state } };
  if (b.place?.card !== undefined) return { error: 'A wish goes on a cord or in an empty place.' };
  return { body: { board: b.board, text: b.text, place: { x: b.place?.x, y: b.place?.y, cord: b.place?.cord } } };
}
