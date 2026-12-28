// What a user's line says of what a step may lead to (desk/agents/level-kinds.js), held against the step itself (step-kinds.js). board-users.js asks here, as a
// call begins and again as a board is saved, and the two places where a step isn't a call for a board: another app's tool, and a computer's.
//
// - It only refuses or asks. What it leaves alone is held by every other rule as before.
// - Each board that the step is about counts, with the strictest of them. A step about no board goes by the line for all boards.
// - A connected app's tool isn't weighed here: what it does is only known in the process that holds the sign-ins (app-apart.js), which gets the line along.
import { LEAD_KINDS, heldBy, strictestLeads } from '../../desk/agents/level-kinds.js';
import { ALL } from '../../desk/agents/user-levels.js';
import { onNoBoard, saysNo } from './step-kinds.js';

export const NOTHING = { is: '', kind: '' };
/** Tools of the other apps and of people that Hetu can keep for a yes: the graph sends what's put into them along (../../../src/trail.js). */
export const CAN_ASK = /^(invento_(delete|remove|share)_\w+|todo_delete_\w+|people_cut_off)$/;
/** These bring a question of their own each time, with who it's about (people/asked.js). */
const ASKS_ITSELF = ['people_invite', 'people_let_back_in'];

/** kindsOf: of step-kinds.js. leadsAt(email, conn, board): what counts for this one there, by kind. */
export function makeStepLeads({ kindsOf, leadsAt }) {
  /** { is: 'no', 'ask' or '', kind } for a step. boards: the ids it's about. */
  function held(e, conn, tool, args, boards) {
    if (tool === 'app_use') return NOTHING;
    const at = boards.length ? boards : onNoBoard(tool) || /^(invento|garden|erb|todo)_/.test(tool) ? [ALL] : [],
      leads = strictestLeads(...at.map((b) => leadsAt(e, conn, b)));
    return LEAD_KINDS.some((k) => leads[k]) ? heldBy(leads, kindsOf(e, tool, args)) : NOTHING;
  }
  /** A tool of another app, or one for people, before the graph makes the call: why not, or ''. ask(kind): puts the question, and answers what the agent hears, or '' once there's a yes. */
  function elsewhere(e, conn, tool, args, ask) {
    const { is, kind } = held(e, conn, tool, args ?? {}, []);
    if (is === 'no') return saysNo(kind);
    if (is !== 'ask' || ASKS_ITSELF.includes(tool)) return '';
    return (args && ask(kind)) ?? CANT_WAIT;
  }
  return { held, elsewhere };
}
export const CANT_WAIT =
  'Fran wants to be asked before this, and it can’t wait for a yes, so nothing was done. Say what you’d do, and go on without it.';
/** Whether an agent's use of this card brings a question to its owner anyway (uses.js), so that a second one would be one too many. The board that decides can't take that one's place. */
export async function asksItself({ uses, judge }, email, card) {
  if ((judge?.mode(email) ?? 'off') === 'decide') return false;
  const { cards = [] } = (await uses?.tool(email, 'card_tools', {})) ?? {};
  return cards.some((t) => t.card === card && t.waits_for_fran && t.works !== 'anywhere'); // reading rows works anywhere and asks nothing
}
