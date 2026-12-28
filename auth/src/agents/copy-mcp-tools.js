// Write mcp-tools.json anew from the MCP's own tools: node auth/src/agents/copy-mcp-tools.js. Run it when a tool in src/boards.js changed.
import fs from 'node:fs';

const at = new URL('mcp-tools.json', import.meta.url);
if (!fs.existsSync(at)) fs.writeFileSync(at, '{"changes":[],"tools":[]}'); // board-tools.js reads it as it loads
const { copyOf } = await import('./board-tools.js'),
  { BOARD_TOOLS } = await import('../../../src/boards.js');
fs.writeFileSync(at, `${JSON.stringify(copyOf(BOARD_TOOLS), null, 2)}\n`);
