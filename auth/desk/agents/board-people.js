// People in the board's Users tab (board-users.js), and the choice of one person's level for where a board is shared live (friends/). The server says
// what counts (src/agents/board-people.js): this only shows it. The words are in user-levels.js.
import { api } from '../shared/api.js';
import {
  CUSTOM,
  GROUPS_PEOPLE,
  LEVELS_PEOPLE,
  MAY_PEOPLE,
  PEOPLE,
  PERSON,
  THEIR_AI,
  VISITORS,
  levelOfPeople,
} from './user-levels.js';

const FOOT =
  'Only while the board is shared with them. They can’t close your cards either, and a card that reads a note they wrote in waits until you press it.';
const levelName = (may) => LEVELS_PEOPLE[levelOfPeople(may)]?.name || CUSTOM;

/** What the tab needs of the people of a board: { groups, persons }. is: as the server says it, or undefined where boards can't be shared live. */
export function peopleOf(is) {
  if (!is) return { groups: [], persons: [] };
  const user = (x) => {
    const group = GROUPS_PEOPLE[x.who],
      visitors = x.who === VISITORS,
      from = x.who === PEOPLE || !x.account ? VISITORS : PEOPLE, // whose level it is without a line of its own
      same = {
        name: GROUPS_PEOPLE[from].name,
        says: `The same as ${GROUPS_PEOPLE[from].name} have here${x.line ? '.' : `: ${levelName(x.may)}.`}`,
      },
      all = [...(visitors ? [] : [[null, same]]), ...Object.entries(LEVELS_PEOPLE)];
    return {
      ...x,
      has: x.may,
      now: x.may,
      name: group?.name || x.who.slice(PERSON.length),
      icon: group?.icon || 'person',
      kinds: MAY_PEOPLE,
      all,
      is: x.line ? x.line.level || CUSTOM : visitors ? 'look' : null,
      shows: levelName(x.may),
      under: group?.says || (x.line ? 'Their own level' : 'Invited by you'),
      more: '',
      notes: group || x.account ? [] : ['They have no account here, so this level ends with the show.'],
      foot: FOOT,
      ai: THEIR_AI.on && x.account && !group ? x.ai : '',
    };
  };
  return { groups: is.groups.map(user), persons: is.persons.map(user) };
}

/** One person's level on a board, from now on: { people } as the server gives it after, or { error }. */
export async function setLevel({ board, address, level }) {
  try {
    const r = await api('/desk/api/ais/users', {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ board, who: PERSON + address.trim().toLowerCase(), level }),
      }),
      got = await r.json();
    return r.ok ? { people: got.people } : { error: got.error || 'That didn’t work. Try again.' };
  } catch {
    return { error: 'Hetu’s server can’t be reached. Try again.' };
  }
}
/**
 * The choice of one person's level, for a row that names them. It counts at once, and more than now brings the check that it's you.
 * people: { groups, persons } as the server gave it, or null while it isn't known. told(people): what it gave after a change. wrong(text): what went wrong.
 */
export function levelPicker({ el, board, address, people, told = () => {}, wrong = () => {} }) {
  const who = PERSON + address.trim().toLowerCase(),
    mine = people?.persons.find((x) => x.who === who),
    may = (mine || people?.groups.find((x) => x.who === VISITORS))?.may,
    now = may ? levelOfPeople(may) || CUSTOM : '',
    pick = el(
      'select',
      {
        class: 'u-pick',
        'aria-label': `What ${address} may do`,
        disabled: now ? null : true,
        async onchange() {
          const level = pick.value;
          pick.disabled = true;
          const { people: is, error } = await setLevel({ board, address, level });
          if (is) return told(is);
          wrong(error);
          pick.value = now;
          pick.disabled = false;
        },
      },
      Object.entries(LEVELS_PEOPLE).map(([k, l]) =>
        el('option', { value: k, selected: k === now ? true : null }, l.name),
      ),
      // What was set one by one behind the board's shield is only shown here.
      now === CUSTOM ? el('option', { value: CUSTOM, selected: true, disabled: true }, CUSTOM) : null,
    );
  return pick;
}
