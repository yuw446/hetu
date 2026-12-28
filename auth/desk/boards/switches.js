// Starting and stopping what's in a folded folder from the folder's own bar: a webcam, a mic, a timer. No page in here, only the
// rules, so tests can run them. Each of these cards tells the desk how it stands (helpers.turns), and what a press does there is
// what its own button does, so whatever that asks first (the browser's camera question, a loop's number of runs) is asked all the same.
// And which cards of a board go on running once they're on another one.
import { cardsOf } from './folder.js';
import { portsOf } from '../cords/patch.js';
import { soundRole } from '../sound/synth-rules.js';

/** What takes something in from outside comes first: those are the ones to see at a glance. */
const LIVE = ['camera', 'screen', 'mic'];
const REST = ['media', 'midi', 'listen', 'volume', 'pd', 'spot', 'timer', 'arrival', 'hook', 'usage', 'loop'];
const ORDER = [...LIVE, ...REST];
/** What a card counts as here: a custom card that takes its sound from a microphone (made-sound.js) is a mic. */
const kindOf = (p) => (soundRole(p) === 'mic' ? 'mic' : p.app);
const isLive = (p) => LIVE.includes(kindOf(p));
/** The cards in a folder that start and stop, in an order that stays: by kind, and then as they lie on the board. */
export const switchesOf = (layout, id) =>
  cardsOf(layout, id)
    .filter((p) => ORDER.includes(kindOf(p)) && !p.empty && !p.frozen)
    .sort((a, b) => ORDER.indexOf(kindOf(a)) - ORDER.indexOf(kindOf(b)) || a.x - b.x || a.y - b.y);

const MOST = 3;
/**
 * What the button on the folder's bar shows. cards: from switchesOf. stateOf(card): { on, busy }, or nothing yet. Answers { show: the
 * cards whose icons it has (none: a plain switch), more: how many more are on, on, busy, live: whether something from outside comes in }.
 */
export function buttonFor(cards, stateOf) {
  const on = cards.filter((p) => stateOf(p)?.on),
    busy = cards.some((p) => stateOf(p)?.busy);
  const show = cards.length === 1 ? cards : on.slice(0, on.length > MOST ? MOST - 1 : MOST);
  return {
    show,
    more: cards.length === 1 ? 0 : on.length - show.length,
    on: on.length > 0,
    busy,
    live: on.some(isLive),
  };
}

/** What may go on in the background: what makes sound, numbers or data in this page alone. Nothing that watches or listens, that reaches a light or
 *  another app, or that can start an AI. A new kind of card stays out until it's named here. */
const GO_ON = new Set([
  'made',
  'osc',
  'env',
  'tone',
  'scope',
  'spectrum',
  'volume',
  'piano',
  'pads',
  'sample',
  'pd',
  'wave',
  'slider',
  'range',
]);
/** What a custom card there may take in and give out. One with a port of another kind stops, also a kind added later: name it here only if a card with it may run unseen
 *  (a microphone may not). */
const CARRIED = new Set([
  'text',
  'number',
  'trigger',
  'video',
  'midi',
  'image',
  'touch',
  'light',
  'power',
  'key',
  'tool',
]); // the last two are the desk's own, for an API key and for agents
const known = (p) => {
  const l = portsOf(p);
  return p.app !== 'made' || [...l.in, ...l.out].every((x) => CARRIED.has(x.type));
};
export const MOST_BEHIND = 3; // boards at once
/**
 * The part of a board that goes on when they leave it, or null. flows: the board as things flow on it (layers.js). runs(card): whether it does now.
 * matters(card): whether it's worth going on for; a slider alone isn't. Answers { panes, cables, cut }: the cords between those cards and no others, so whatever
 * they give goes nowhere else, and the inlets ("card inlet") that lost a cord, which keep what they last had.
 */
export function goingOn(flows, runs, matters) {
  const panes = flows.panes.filter((p) => GO_ON.has(p.app) && !p.empty && !p.wait && !p.frozen && known(p) && runs(p));
  if (!panes.some(matters)) return null;
  const ids = new Set(panes.map((p) => p.id));
  return {
    panes,
    cables: flows.cables.filter((c) => ids.has(c.from) && ids.has(c.to)),
    cut: new Set(flows.cables.filter((c) => ids.has(c.to) && !ids.has(c.from)).map((c) => `${c.to} ${c.in}`)),
  };
}
