// Every tool that Hetu's MCP gives an agent, from where each is written: [{ name, looks }].
import fs from 'node:fs';
import { ANSWER_TOOLS } from '../../../src/answers.js';
import { BOARD_TOOLS } from '../../../src/boards.js';
import { OWN_TOOLS } from '../../../src/mcp.js';
import { PEOPLE_TOOLS } from '../../../src/people.js';

export function names() {
  const known = [...BOARD_TOOLS, ...PEOPLE_TOOLS, ...ANSWER_TOOLS].map((t) => ({
      name: t.name,
      looks: t.annotations?.readOnlyHint === true,
    })),
    graph = OWN_TOOLS()
      .filter((name) => !known.some((t) => t.name === name))
      .map((name) => ({ name, looks: true })), // the graph's own only read it
    // The notes' service has packages of its own, which aren't here, so its tools are read from its text.
    text = fs.readFileSync(new URL('../../../pieces/src/tools.js', import.meta.url), 'utf8'),
    notes = [...text.matchAll(/^ {8}name: '(\w+)',\n {8}annotations: \{(.*)\},$/gm)].map(([, name, how]) => ({
      name: `pieces_${name}`,
      looks: /\.\.\.RO\b/.test(how),
    }));
  if (notes.length !== text.match(/^ {8}name: '/gm).length) throw new Error('a tool for notes is written another way');
  return [...known, ...graph, ...notes];
}
