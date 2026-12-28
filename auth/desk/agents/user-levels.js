// What a board's users may do: the names of it all, for the window (board-users.js) and for the server that keeps to it (src/agents/board-users.js).
// Users are people and agents both. Every word that's shown of it is here, so a new name for a level is a change in this file alone.
export const USERS = 'Users',
  USERS_ABOUT =
    'What each user may do on this board. A level of their own counts before a group’s. It’s for doing, not for knowing: one agent can tell another what it read here.',
  GROUP = 'agents', // whose line counts for each agent without one of its own
  ALL = '*'; // in a board's place: every board that has no line of its own, and what is on no board
/** From the least to the most. 'as' is what counts where nothing was set for this board. */
export const RANK = ['no', 'ask', 'as', 'yes'];
export const least = (...all) => all.reduce((a, b) => (RANK.indexOf(b) < RANK.indexOf(a) ? b : a));

/** What there is to allow. word: its row's, and more: what a wide window adds to that. asks: whether a change can wait for a yes first. What can't is refused instead, never let through. */
export const MAY = {
  chats: {
    name: 'Write in chats',
    word: 'Chats',
    icon: 'chat',
    says: 'Messages on cards, and the mark that says who’s working.',
  },
  use: { name: 'Use cards', word: 'Use', more: ' cards', icon: 'play', says: 'Run cards you let agents use as tools.' },
  notes: { name: 'Write in notes', word: 'Notes', icon: 'note', says: 'The notes that are on this board.' },
  change: {
    name: 'Change cards and cords',
    word: 'Change',
    more: ' cards',
    icon: 'cord',
    says: 'Settings, code, looks, stacks and cords.',
    asks: true,
  },
  add: {
    name: 'Add cards',
    word: 'Add',
    more: ' cards',
    icon: 'plus',
    says: 'New ones, and ones you have.',
    asks: true,
  },
};
const all = (v, more = {}) => ({ ...Object.fromEntries(Object.keys(MAY).map((k) => [k, v])), ...more });
/** No level keeps an agent from seeing a board: that isn't held everywhere yet, so it isn't offered. */
export const LEVELS = {
  look: { name: 'Look', says: 'Sees the board and changes nothing.', may: all('no') },
  suggest: {
    name: 'Suggest',
    says: 'Writes in chats. Changes to cards wait for your Apply. Notes and using cards are off.',
    may: all('no', { chats: 'yes', change: 'ask', add: 'ask' }),
  },
  edit: { name: 'Edit', says: 'Changes the board without asking, except where it says Asks.', may: all('yes') },
};
/** Said of a kind of risk in the window, where its own sentence (risks.js) could promise too much. */
export const LEAD_SAYS = { personal: 'Uses your camera, mic or mail. A No hides nothing.' };
export const CUSTOM = 'Custom',
  UNSET = { name: 'Not set', says: 'Auto allow says whether changes ask you.' },
  ALL_BOARDS = 'All boards',
  ALL_UNSET = 'Nothing is set there yet, so Auto allow says whether changes ask you.';
/** Said where My agents gets its level. */
export const CHATS_TOO = 'AIs, and chats on any computer you pair, now or later';
/** What a Work chat's Auto allow says where the board has a level of its own. */
export const IN_CHAT = {
  no: 'Agents can’t change this board',
  ask: 'Changes to this board wait for you',
  yes: 'Changes to this board go in at once',
};
export const WHERE = 'as set behind its shield, under Users';
/** Why something from a Work chat waits there: by that level, or since it came before the level let such changes in. */
export const WAITS = {
  level: `${IN_CHAT.ask}, ${WHERE}.`,
  early: 'This came before you let agents change this board, so it still asks.',
};
/** The switch beside the levels: whether an AI may read what the owner typed in the board's own chat (src/agents/chat-readers.js). kind: as in FACES. */
export const READS = {
  name: 'Read the chat',
  word: 'Read the chat',
  icon: 'book',
  says: 'Only what you typed in this board’s chat, no answers or files.',
  who: (kind) =>
    kind === 'claude'
      ? 'Every thread of your Claude projects, and every other chat of that account, can then read what you wrote here.'
      : 'Everything that uses this connection can then read what you wrote here.',
};
export const SAID = { no: 'No', ask: 'Asks', yes: 'Yes' };

/** What a line allows, each of MAY with no, ask or yes. line: { level } or { may }, or null. What a custom one doesn't name is no: it was made before that was there. */
export function mayOf(line) {
  if (!line) return all('as');
  if (Object.hasOwn(LEVELS, line.level ?? '')) return { ...LEVELS[line.level].may };
  return Object.fromEntries(
    Object.entries(MAY).map(([k, m]) => {
      const v = line.may?.[k];
      return [k, v === 'yes' || (v === 'ask' && m.asks) ? v : 'no'];
    }),
  );
}
/** The level that allows just this, or ''. */
export const levelOf = (may) =>
  Object.keys(LEVELS).find((l) => Object.keys(MAY).every((k) => LEVELS[l].may[k] === may[k])) || '';
// ---------- people ----------
/** What people may be allowed on a board that's shared live to work on together (src/agents/board-people.js). A yes or a no each: nothing of theirs waits for an Apply yet. */
export const MAY_PEOPLE = {
  use: { name: 'Use controls', word: 'Controls', icon: 'play', says: 'Sliders, buttons and what’s on the cards.' },
  notes: { name: 'Write in notes', word: 'Notes', icon: 'note', says: 'The notes you share with them.' },
  change: {
    name: 'Change cards and cords',
    word: 'Change',
    more: ' cards',
    icon: 'cord',
    says: 'Move and size cards, and plug cords.',
  },
  add: { name: 'Add cards', word: 'Add', more: ' cards', icon: 'plus', says: 'New ones, such as notes and sliders.' },
};
const allPeople = (v) => Object.fromEntries(Object.keys(MAY_PEOPLE).map((k) => [k, v]));
export const LEVELS_PEOPLE = {
  look: { name: 'Look', says: 'Sees what you share and changes nothing.', may: allPeople('no') },
  edit: { name: 'Edit', says: 'Works on the board with you.', may: allPeople('yes') },
};
/** Whose line counts for each person without one of their own. An own line is 'p:' and their address. */
export const PEOPLE = 'people',
  VISITORS = 'visitors',
  PERSON = 'p:';
export const GROUPS_PEOPLE = {
  [PEOPLE]: { name: 'People I invited', icon: 'persons', says: 'With a Hetu account' },
  [VISITORS]: { name: 'Visitors', icon: 'enter', says: 'Anyone else you let in' },
};
/** What a person's own AI may do here. Only set for one person at a time, and never more than Suggest. */
export const RANK_AI = ['no', 'look', 'suggest'],
  THEIR_AI = {
    name: 'Their AI',
    word: 'Their AI',
    icon: 'wireless',
    says: 'An AI they connect themselves. What it suggests waits for you.',
    said: { no: 'No', look: 'Looks', suggest: 'Suggests' },
    on: false, // not shown until an AI of theirs can reach a board
  };
/** What a person's line allows, each of MAY_PEOPLE with no or yes. */
export const mayOfPeople = (line) =>
  Object.hasOwn(LEVELS_PEOPLE, line?.level ?? '')
    ? { ...LEVELS_PEOPLE[line.level].may }
    : Object.fromEntries(Object.keys(MAY_PEOPLE).map((k) => [k, line?.may?.[k] === 'yes' ? 'yes' : 'no']));
export const levelOfPeople = (may) =>
  Object.keys(LEVELS_PEOPLE).find((l) => Object.keys(MAY_PEOPLE).every((k) => LEVELS_PEOPLE[l].may[k] === may[k])) ||
  '';

/** The icon of each kind of connected AI. */
export const FACES = { claude: 'spark', code: 'terminal', other: 'chat' };
