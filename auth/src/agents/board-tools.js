// Which of the MCP's tools a Work chat's agent may put in a suggestion for its board (board-offers.js), and how it's told of them.
//
// What an agent may do isn't decided here. The tools, their words and their arguments are the MCP's own (src/boards.js), which runs in another
// container, so mcp-tools.json holds a copy: `node auth/src/agents/copy-mcp-tools.js` writes it, and test/agents/board-offers.test.js fails when
// the two differ. The one thing kept here is which of them Hetu can tell the owner in its own words so far. Any other one can't be suggested yet (WORDED in board-lines.js).
import fs from 'node:fs';
import { WORDED } from './board-lines.js';

/** What the copy holds: the names of all the tools that change something, and of those worded here all that an agent is told. all: the MCP's tools. */
export function copyOf(all) {
  const changes = all.filter((t) => t.annotations?.readOnlyHint !== true);
  return {
    changes: changes.map((t) => t.name),
    tools: changes
      .filter((t) => WORDED.includes(t.name))
      .map(({ name, description, inputSchema }) => ({ name, description, inputSchema })),
  };
}

const { tools } = JSON.parse(fs.readFileSync(new URL('mcp-tools.json', import.meta.url), 'utf8'));
/** The names of the tools that a step may be. */
export const STEP_TOOLS = tools.map((t) => t.name);
/** What a chat's agent is told besides, where it may do more than one on the MCP (own-cards.js). */
const MORE = {
  board_remove_card:
    ' In a chat there’s no access_ask, but you can take off a built-in card that you added in that chat yourself, as long as Fran hasn’t changed it, run it, written in its chat or plugged anything into it since. If you added one twice or by mistake, suggest taking it off.',
};
/** Each of them as the agent is told: the MCP's own words. Hetu fills in the board, so that isn't among the arguments. */
export const STEPS_SAY = tools
  .map(({ name, description, inputSchema }) => {
    const { board, ...args } = inputSchema.properties;
    return `${name}: ${description}${MORE[name] || ''} Its arguments: ${JSON.stringify(args)}`;
  })
  .join('\n\n');
