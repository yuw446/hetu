// Using a card that is Live, or that leads to one (uses.js): what the question says of it, and how it's shown. What an agent changes is live-asks.js's.
import crypto from 'node:crypto';
import { leadsTo } from '../cards/lights.js';
import { ahead } from '../../desk/agents/uses.js';
import { shown } from './app-net.js';

/** How long such a question waits. */
export const LIVE_WAIT = 5 * 60_000;
export const isLive = (offs) => offs.some((o) => o.why === 'live');
/** The Live cards that what's put into this card can get to in the end, also through words that only wait on the way, and where each sends. lives: this person's
 *  (locks.js), worked out once by whoever asks about many cards. */
export function liveAhead(lives, e, boards, id, hosts, promptOf) {
  return lives.size
    ? ahead(boards, id)
        .filter((x) => lives.has(x.pane.id))
        .map(({ pane }) => ({
          why: 'live',
          card: pane.id,
          to: hosts(pane),
          as: standing(e, boards, pane, hosts, promptOf),
        }))
    : [];
}
/** Stands for all that leads to a Live card as it is, and where it sends: a yes from before any of that changed is none (unasked). */
function standing(e, boards, pane, hosts, promptOf) {
  const { cards, says } = leadsTo(boards, [pane.id]);
  const prompts = [pane.id, ...cards].sort().map((id) => promptOf(e, id) || '');
  return crypto
    .createHash('sha256')
    .update(JSON.stringify([says, prompts, hosts(pane)]))
    .digest('hex')
    .slice(0, 16);
}
/** What would be put in, with what can't be seen written out. */
export const plainly = (inputs) =>
  Object.fromEntries(Object.entries(inputs).map(([k, v]) => [k, typeof v === 'string' ? shown(v) : v]));
