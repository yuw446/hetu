// Who an agent of Hetu's starts with when nobody chose: a subscription before anything that's paid by use. Claude Code on the owner's own computer
// comes first, then another model there that's on their plan. It's looked up when the panel opens, and nobody is moved to another AI after that.

/**
 * agents: Claude Code on their computers. others: the rest of who could answer. usual: who it is without a subscription. Each { who, model, ready, way }.
 * at(): the computer Claude Code would run on, { name, needs }, or null (agentFor in ../system/clients.js).
 * Answers { first, missed }. missed: why it isn't on the subscription although there is one, { why, on }, so the page can say so before anything is paid.
 */
export function firstOf({ agents = [], others = [], usual = null, at = () => null }) {
  const mine = [...agents, ...others.filter((m) => m.way === 'plan')],
    ready = mine.find((m) => m.ready);
  if (ready) return { first: ready, missed: null };
  const c = usual && agents.length ? at() : null;
  return { first: usual, missed: c && { why: c.needs || 'away', on: c.name } };
}

/** What Claude Code is called where they choose who answers. Its computer offers it by its model alone ("Claude Opus on Mac"), as it does that model without
 *  tools, so the two would look the same. */
export const codeName = (name) => name.replace(/^Claude (?!Code\b)(\S+)/, 'Claude Code ($1)');
