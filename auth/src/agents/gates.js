// What Hetu refuses an agent that has a wish, by the Step cards whose switch Fran turned on (process.js keeps the switches and the jobs). A step
// whose switch is off refuses nothing.
//
// - It holds an agent to the steps; it doesn't guard anything. An agent that takes no wish isn't held to them, a plan is its own word, and "tested"
//   is what the open page said. So a call that passes here is allowed nothing by it: whatever asks Fran first still does.
// - Whether code was tested goes by the exact code (tryout.js), never by what was noted of the job. After a restart it's untested again.
// - Only code that an agent saved since it took the wish has to be tested before it's put on a board. Fran's own cards and older ones don't.
// - A board that waits for Fran (board_send) isn't held up: Fran looks at it first.
// - All chats of one account are one connection, so a wish in one holds the others too. A refusal names its wish, and says to leave another chat's alone.
// - Every refusal says what to do instead, and there's always something: wish_done and wish_take with back: true are never refused.
import { unfenced } from '../custom/bring.js';
import { TRIES } from '../../desk/agents/step-rules.js';

const ON_BOARD =
  'Test this very code with artifact_test first, and fix what it finds. If it says not_tested because no desk is open, leave the card off the board (artifact_make with place: false) and tell Fran that it waits for a test.';
export const SAYS = {
  unplanned: 'Fran wants a plan before any code. Send it with wish_plan, then go on.',
  outside:
    'That card isn’t in your plan, or all the new ones in it are made. If the wish does need it, send the whole plan again with wish_plan, then go on.',
  tries: `Your last ${TRIES} tests failed, and Fran wants you to stop there. Tell Fran what’s wrong and what you tried. Fran can let you go on, on the board How agents work.`,
  untested: `Nothing goes on Fran’s boards untested. ${ON_BOARD}`,
};
/** All chats of one account are one connection, so the one that's refused may not be the one that took the wish. */
export const whose = (wishes) =>
  `This is for the wish ${wishes.join(' and ')}. If you didn’t take it in this chat, another chat of the same account did: send no plan for it, don’t give it back, and tell Fran that another chat’s wish is in the way.`;
const codeIn = (a) => (typeof a.code === 'string' ? unfenced(a.code) : null);

/** art(email, id, version): a custom card with its code, or null. writer(email, id): { conn, at } of its newest code, conn being '' when Fran wrote it.
 *  tested(email, code): 'yes', 'with problems' or 'no'. cardsOf(email, id): its cards. */
export function makeGates({ art, writer, tested, cardsOf }) {
  const passed = (e, code) => tested(e, code) === 'yes';
  /** An agent's code since this job began, and not tested as it is now. */
  const unready = (j, id) => {
    const key = String(id ?? '').trim(),
      w = key && writer(j.email, key);
    return !!w && !!w.conn && w.at >= j.at && !passed(j.email, art(j.email, key).code);
  };
  const writes = (tool, a) =>
    tool === 'artifact_make' ||
    (tool === 'artifact_update' && (a.code !== undefined || a.restore_version !== undefined));
  const untested = {
    artifact_make: (j, a) => a.place !== false && codeIn(a) !== null && !passed(j.email, codeIn(a)),
    artifact_update(j, a) {
      if (!writes('artifact_update', a)) return false;
      const id = String(a.artifact ?? '').trim();
      if (!cardsOf(j.email, id).length) return false;
      const code = codeIn(a) ?? art(j.email, id, a.restore_version)?.code;
      return code !== undefined && !passed(j.email, code);
    },
    board_add_card: (j, a) => unready(j, a.artifact),
    board_swap_card: (j, a) => unready(j, a.artifact),
    board_make: (j, a) => Array.isArray(a.cards) && a.cards.some((c) => unready(j, c?.artifact)),
  };
  /** Why this call goes against a step of that job, whether or not its switch is on: the names of STOPS. planned(j, tool, a): whether its card is in the plan. */
  return function against(j, tool, a, planned) {
    const found = [];
    if (writes(tool, a)) {
      if (!j.plan.length) found.push('unplanned');
      else if (!planned(j, tool, a)) found.push('outside');
    }
    if (tool === 'artifact_test' && a.test === undefined && (j.notes.fails || 0) >= TRIES) found.push('tries');
    if (Object.hasOwn(untested, tool) && untested[tool](j, a)) found.push('untested');
    return found;
  };
}
