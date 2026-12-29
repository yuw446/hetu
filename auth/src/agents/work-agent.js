// Claude Code in the chat of a card in Work (agent.js). What it can do there is a list of its own, by argument: something new for Personal's isn't in it
// until someone has looked at what it tells and put it here. Work's things are kept under Work's space, so the tools below only ever find those.
//
// Not there: the whole board as something to change, other boards, websites, Hetu's code, feedback, plans and jobs for several cards, notes, and files.
import { chatOf } from '../../desk/agents/board-talk.js';
import { isSpace } from '../people/profiles.js';
import { SYSTEM, TOOLS, systemFor } from './agent-words.js';

export const IN_WORK = {
  card_read: ['from_line', 'docs', 'card', 'values', 'board'],
  card_test: [
    'edits',
    'code',
    'inlets',
    'outlets',
    'hosts',
    'with',
    'cords',
    'steps',
    'saved',
    'replies',
    'picture',
    'width',
    'height',
    'test',
  ],
  card_suggest: [
    'edits',
    'code',
    'name',
    'about',
    'changes',
    'kind',
    'so_far',
    'why',
    'inlets',
    'outlets',
    'hosts',
    'move_to',
    'found',
    'note',
    'offer',
  ],
};

const SAYS = {
  card_read:
    'The card you’re working on: what it is, how it’s used, what’s plugged into it, its card version history (story), and for a custom card its code, sockets, sites and last problem. Long code comes in parts: from_line gives the next one. If a change of yours still waits, its code is given, so that you go on from there. It also lists the cards connected to this one (connected). card: ID reads one of those, the same way. docs: "start" gives a page of Hetu’s docs on making cards, docs: "" the list of them, and other words the parts that have them. values: true gives what the cords of this card carry now, or with card those of that one. board: true gives all the cards of the board and the cords between them, to look at.',
  card_suggest:
    'Put a change to this custom card in front of Fran, who uses it or leaves it. Nothing changes until then. Another one takes its place. Read the code with card_read first. changes is needed, and it and why go into the card version history if Fran uses it. Or, when the fault is in a connected card, move the work there with only move_to and found. Or, when something is left that you could do, offer it with only offer.',
};

/** The tools as they're listed for a run in Work. */
export const WORK_TOOLS = TOOLS.map((tool) => ({
  ...tool,
  ...(SAYS[tool.name] ? { description: SAYS[tool.name] } : {}),
  inputSchema: {
    ...tool.inputSchema,
    properties: Object.fromEntries(
      Object.entries(tool.inputSchema.properties).filter(([k]) => IN_WORK[tool.name].includes(k)),
    ),
  },
}));

/** What's asked for that isn't there in Work, in words for the agent, or ''. */
export function notInWork(name, a) {
  const odd = Object.keys(a).filter((k) => !IN_WORK[name]?.includes(k));
  return odd.length ? `${odd.join(', ')}: that isn’t there in Work. Go on with what this tool lists.` : '';
}

/** Lines of SYSTEM, by how they begin, that tell of what isn't there. */
export const LEFT = [
  '- Say so before you build if the cards',
  '- new_card in the data',
  '- If Fran asks for a change to the board',
  '- Cords are part of the task',
  '- Before you answer, look once more around',
  '- websites in the data',
  '- named_elsewhere in the data',
  '- A note’s text:',
  '- Other cards without code:',
  '- If Fran asks for what no code',
];
const PLAN = / Work can only move to a connected card\..*$/;
export const WORK_SYSTEM = `${SYSTEM.split('\n')
  .filter((line) => !LEFT.some((x) => line.startsWith(x)))
  .map((line) =>
    line.startsWith('- If the fault is in another card')
      ? line.replace(PLAN, ' Work can only move to a connected card.')
      : line,
  )
  .join('\n')}

This board is in Fran’s profile for work. You can look at the board and change the code of its custom cards. You can’t change the board itself, its cords, settings or notes: say in your answer what Fran would plug in or set, and where. Notes are closed to you.`;

/** agent-words.js's systemFor, for whoever's card it is. */
export const systemOf = (space, board, began) => (isSpace(space) ? WORK_SYSTEM : systemFor(board, began));

/** Whose cards have a chat that Claude Code on a computer of theirs answers: an owner's in Personal, and those in their Work. */
export const chatsFor = (auth) => (space) => auth.isOwner(space) || !!auth.profiles?.makes(space);

/** What the owner can press for a chat in Work. The rest belongs to what isn't there. */
const PRESSES = ['stop', 'again', 'fresh', 'no-note', 'pick', 'day'];
/** A press or a message for a chat that isn't there in Work: { status, error }, or null. */
export function refusedInWork(desk, space, b) {
  if (!isSpace(space)) return null;
  const no = (error) => ({ status: 409, error });
  if (typeof b?.do === 'string' && !PRESSES.includes(b.do)) return no('That isn’t there in Work yet.');
  if (b?.card !== undefined && desk.look(space).some((x) => chatOf(x.id) === b.card))
    return no('A board has no chat in Work yet. Write in the chat of one of its cards.');
  if (Array.isArray(b?.files) && b.files.length) return no('Files can’t be sent in Work’s chats yet.');
  return null;
}
