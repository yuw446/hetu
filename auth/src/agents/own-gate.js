// For an AI on its person's own boards (own.js): "Ask before AIs change my boards" holds for it as for the AIs on Hetu's MCP (board-gate.js).
//
// What it hears of its suggestions is worded for the owner there. own.js rewords an answer by the names of its parts, and these are the ones that are Hetu's own words.
import { webKind } from '../../desk/cards/source-rules.js';
import { calledOf } from '../custom/made.js';

/** The kinds of card an AI may put on a board or change here: no apps, notes, files, custom code or clips, and one address, a Web page card's. Its person allows that, and the words of a Web search card. */
export const KINDS = [
  'webcam',
  'screen',
  'media',
  'filter',
  'capture',
  'mic',
  'mouse',
  'slider',
  'wave',
  'midi',
  'semantic',
  'picture',
  'style',
  'loop',
  'ask',
  'switch',
  'button',
  'timer',
  'look_for',
  'listen',
  'chain',
  'in',
  'out',
  'usage',
  'web_page',
  'web_search',
];

/** Why a call is refused for the kind of card it's about, or ''. layout: the board it's for, as it is when that's done. */
export function closedKind(tool, args, layout) {
  const cards = tool === 'board_make' ? (args.cards ?? []) : tool === 'board_add_card' ? [args] : [];
  if (cards.some((c) => !KINDS.includes(c?.kind))) return `cards each have a kind, one of: ${KINDS.join(', ')}.`;
  const p = tool === 'board_set_card' && layout?.panes.find((x) => x.id === args.card);
  return p && !KINDS.includes(webKind(p) || calledOf(p.app)) ? 'That kind of card is changed on the desk.' : '';
}

/** steps: in one suggestion. holds: how long, in ms an hour, one person's AIs may hold up the server with trying out what they suggest. */
export const TRIALS = { steps: 8, holds: 10_000 };
const HOUR = 3600_000;
/**
 * What board-gate.js asks for a person whose AIs come here: bounds(email) → null for an owner, or { steps, refuses, room, timed }.
 * Each step tries out all those before it again, and nothing else on the server runs meanwhile, so that time is counted.
 */
export function makeBounds({ isOwner, limits = TRIALS, now = Date.now, clock = () => performance.now() }) {
  const held = new Map(); // email → [{ at, ms }]
  const lately = (e) => (held.get(e) ?? []).filter((x) => x.at > now() - HOUR);
  return (e) => {
    if (isOwner(e)) return null;
    return {
      steps: limits.steps,
      refuses: closedKind,
      room: () => lately(e).reduce((sum, x) => sum + x.ms, 0) < limits.holds,
      timed(fn) {
        const since = clock();
        try {
          return fn();
        } finally {
          for (const other of held.keys()) if (!lately(other).length) held.delete(other);
          held.set(e, [...lately(e), { at: now(), ms: clock() - since }]);
        }
      },
    };
  };
}

/** go(tool, args): do it for real. who: { email, conn, program }, from callerOf in core.js. Answers what go does, or what the AI hears instead. */
export async function throughGate(gate, { email, conn, program }, name, args, boardOf, go) {
  if (!gate) return go(name, args);
  const r = await gate.users.around(email, conn, name, args, boardOf, () =>
    gate.around(email, name, args, { conn }, program, go),
  );
  return r.status === 200
    ? {
        ...r,
        ...gate.forAgent(email, conn, name === 'board_get' ? (r.board?.id ?? '') : ''),
        ...(name === 'board_get' && r.board?.id ? gate.users.forAgent(email, conn, r.board.id) : {}),
      }
    : r;
}
