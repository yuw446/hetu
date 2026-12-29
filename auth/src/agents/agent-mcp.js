// What a run's requests look like (MCP, a single message in JSON), apart from what its tools do (agent.js): the greeting, the list of tools, and which call it is.
import { result } from './agent-edits.js';
import { TOOLS } from './agent-words.js';
import { isSpace } from '../people/profiles.js';
import { WORK_TOOLS, notInWork } from './work-agent.js';

const PROTOCOL = '2025-06-18',
  TOOLS_OF_CARD = ['card_read', 'card_suggest', 'card_test'];

/** { answer } when there's nothing more to do, null in it for a message that wants none, or else the call: { ok, name, a }, with ok(x) for what goes back. up: called for each request that wants an answer. space: whose card it is. In Work the tools are fewer. */
export function asked(msg, up, space) {
  const work = isSpace(space);
  const no = (code, message, id = null) => ({ answer: { jsonrpc: '2.0', id, error: { code, message } } });
  if (!msg || typeof msg !== 'object' || Array.isArray(msg) || msg.jsonrpc !== '2.0' || typeof msg.method !== 'string')
    return no(-32600, 'Invalid request');
  if (msg.id === undefined || msg.id === null) return { answer: null };
  const ok = (x) => ({ jsonrpc: '2.0', id: msg.id, result: x });
  up();
  if (msg.method === 'initialize')
    return {
      answer: ok({
        protocolVersion: PROTOCOL,
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: 'hetu-card', title: 'One card in Hetu', version: '1.0.0' },
      }),
    };
  if (msg.method === 'ping') return { answer: ok({}) };
  if (msg.method === 'tools/list') return { answer: ok({ tools: work ? WORK_TOOLS : TOOLS }) };
  if (msg.method !== 'tools/call') return no(-32601, 'There’s no such method here.', msg.id);
  const name = msg.params?.name,
    a = msg.params?.arguments ?? {};
  if (!TOOLS_OF_CARD.includes(name) || typeof a !== 'object' || Array.isArray(a))
    return no(-32602, 'There’s no tool by that name.', msg.id);
  const problem = work && notInWork(name, a);
  return problem ? { answer: ok(result({ problem }, true)) } : { ok, name, a };
}
