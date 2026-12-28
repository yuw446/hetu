// How far an AI card's run is, in a word, for the tag over the card (boards/due-tag.js) and for what the card says itself. The words and icons are the Work
// chat's (talk-steps.js). Only the rules, so tests can run them.

/** Each stage: its icon and its word. They come in this order, and a run never goes back. */
export const STAGES = {
  sending: ['send', 'Sending'],
  starting: ['spark', 'Starting'],
  thinking: ['bulb', 'Thinking'],
  making: ['brush', 'Making it'],
  writing: ['pencil', 'Writing'],
};
const ORDER = Object.keys(STAGES);
/** The kinds of card that ask an AI. */
export const ASKS = new Set(['ai', 'paint', 'route']);

/**
 * app: the card's kind. c: what the server says of it (ai-state.js). sending: a press isn't answered yet. mine: whether it's for one of their computers.
 * at: its job there (who.js), { on: the computer's name, got, begun: the model's first piece came, began: since when }, null when none has it, or undefined
 * while the page doesn't know.
 * had: what this gave for the card last time. Answers { is, run, says, icon, since, on }, or null when it isn't at work.
 * A computer's app from before it said begun stays at "Starting" until the first words.
 */
export function stageOf({ app, c, sending = false, mine = false, at, had = null }) {
  if (!ASKS.has(app)) return null;
  const of = (is, more = {}) => ({
    is,
    run: c?.run || '',
    icon: STAGES[is][0],
    says: STAGES[is][1],
    since: null,
    on: '',
    ...more,
  });
  if (c?.state !== 'running') return sending ? of('sending') : null;
  const on = at?.on || (had?.run === (c.run || '') && had.on) || '',
    since = at ? at.began : mine ? (had?.run === (c.run || '') && had.since) || null : c.began || null,
    step = c.steps?.at(-1);
  if (c.wants) return of('sending', { icon: 'clock', says: 'Waiting for a picture' });
  if (step?.state === 'live') return of('thinking', { icon: 'pointer', says: step.text, since, on });
  const is = c.partial
    ? 'writing'
    : mine && at !== undefined && !at?.got
      ? 'sending'
      : app === 'paint'
        ? 'making'
        : mine && at && !at.begun
          ? 'starting'
          : 'thinking';
  // Its job is over there a moment before the server has the answer: that isn't a step back.
  const back = had && had.run === (c.run || '') && ORDER.indexOf(had.is) > ORDER.indexOf(is) && !c.steps;
  return of(back ? had.is : is, { since, on, ...(app === 'route' && is === 'thinking' ? { says: 'Deciding' } : {}) });
}
