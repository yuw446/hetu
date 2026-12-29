// The Claude Codes at a person's computers, and which one comes for a card (clients.js).
import { dayFor, spent } from './agent-day.js';

/** on(email): the person's computers with a Claude Code, as { r: the computer's row, o: what it offers }. askable(r, o): whether that one can be asked now. */
export function makeClientAgents({ on, askable }) {
  /** Every Claude Code that's switched on at this person's computers, by its model: [{ id, computer, name, model, called: the model's name, on, needs, day, alone: its app lets it begin without a press (../agents/routines.js) }]. kind: 'card' or 'look', as the day's answers are counted. With needs 'limit', day says how it stands (agent-day.js). */
  const agents = (email, kind = 'card') =>
    on(email).map(({ r, o }) => ({
      id: `${r.id}/${o.id}`,
      computer: r.id,
      name: r.name,
      model: o.id,
      called: o.name.replace(/^Claude (?!Code\b)/, ''),
      ...(/windows/i.test(r.system) ? { windows: true } : {}), // another terminal, for the lines to copy
      on: askable(r, o) && !spent(o, kind),
      needs: !o.on ? o.needs || 'off' : spent(o, kind) ? 'limit' : '',
      day: dayFor(o, kind),
      ...(o.alone ? { alone: true } : {}),
    }));
  /** Which computer's Claude Code comes for a card now: { id, computer, name, model, called, on, needs, day }, or null when none is switched on. liked: the computer that has the card's conversation. only: { computer, model }, as chosen (agent-pick.js), '' for any, and kind as in agents(). */
  function agentFor(email, liked = '', { computer = '', model = '', kind } = {}) {
    const all = agents(email, kind).filter(
      (x) => (!computer || x.computer === computer) && (!model || x.model === model),
    );
    return all.sort((a, b) => b.on - a.on || (b.computer === liked) - (a.computer === liked))[0] || null;
  }
  return { agents, agentFor };
}
