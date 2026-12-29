// How Claude Code stands for the desk (agent.js): which computer answers in each chat, and what every message that waits is waiting for.
export const thereOf = (to) => (!to ? 'off' : to.on ? 'on' : to.needs || 'away');

/** How the day's answers stand there, for the page, once they're used up. */
const dayOf = (x) => (x.needs === 'limit' && x.day) || undefined;

/** All as in agent.js. held: email → the messages that wait for another agent's turn. */
export function makeStands({
  L,
  q,
  lower,
  may,
  agentFor,
  picks,
  offers,
  of,
  sums,
  waiting,
  talks,
  halted,
  held,
  inLine,
  goesWith,
}) {
  /** How it stands: { on: the computer's name, there: on, away, off, or what it needs there: limit (with day: { used, most } or { full }), missing, signin or old (clients.js), all: { message: { how, why, goes, doing, at } }, saved: [cards whose conversation it goes on with], held: { card: { held, asked } }, of those the long ones (agent-sums.js), computer, called: its model's name, pick: what can be chosen and what was (agent-pick.js), at: { card: { on, computer, called, there, day, auto }, where another one answers } }, or null when it was never switched on.
   *  how: soon (with why, when it didn't start and is tried again, and goes, the computer that takes over), line (behind another), turn (another agent is changing that card's code), away, limit, missing, signin, old, on, stopped, failed or left (from before it was switched on). */
  return function standing(email) {
    const e = lower(email),
      s = q.get.get(e);
    if (!s || !may(e)) return null;
    const to = s.live ? agentFor(e) : null;
    if (!to) return { there: 'off', all: {}, saved: [], held: {}, at: {} };
    const there = thereOf(to),
      all = {},
      now_ = of(e);
    // The computer that takes over from the one a message was with, by name.
    const goes = (m) => {
      const was = q.chat.get(e, m.card)?.computer,
        next = agentFor(e, m.card);
      return was && next.on && next.computer !== was ? { goes: next.name } : {};
    };
    for (const m of waiting(e)) {
      const r = q.row.get(e, m.id),
        its = thereOf(agentFor(e, m.card));
      all[m.id] =
        r && ['stopped', 'failed'].includes(r.state)
          ? { how: r.state, ...(r.why ? { why: r.why } : {}), ...(r.steps ? { steps: JSON.parse(r.steps) } : {}) }
          : !r && m.at < s.since
            ? { how: 'left' }
            : {
                how: halted(e)
                  ? 'halted'
                  : its !== 'on'
                    ? its
                    : held.get(e)?.has(m.id)
                      ? 'turn'
                      : now_.length >= L.atOnce || now_.some((x) => inLine(e, x, m))
                        ? 'line'
                        : 'soon',
                ...(r?.state === 'again' && r.why ? { why: r.why, ...goes(m) } : {}),
              };
    }
    for (const r of now_) all[r.wish] = { how: 'on', doing: r.doing, at: r.at };
    // With several computers, a chat goes on where its conversation is, while that one is on. Otherwise another begins it anew.
    const chats = q.chats.all(e).map((c) => ({ c, by: agentFor(e, c.card) })),
      pick = picks.list(e);
    // The chats that another one answers than a new chat's.
    const at = {};
    for (const card of new Set([...Object.keys(pick.own), ...chats.map(({ c }) => c.card)])) {
      const x = agentFor(e, card);
      if (x.id !== to.id)
        at[card] = {
          ...{
            on: x.name,
            computer: x.computer,
            called: x.called,
            there: thereOf(x),
            windows: !!x.windows,
            day: dayOf(x),
          },
          auto: !!offers?.auto(e, x.computer),
        };
    }
    const saved = chats.filter(({ c, by }) => goesWith(e, talks.at(e, c.card), c, by.computer)).map(({ c }) => c.card),
      long = sums.list(e);
    return {
      on: to.name,
      computer: to.computer,
      called: to.called,
      there,
      ...(to.windows ? { windows: true } : {}),
      day: dayOf(to),
      at,
      pick,
      all,
      saved,
      held: Object.fromEntries(saved.filter((c) => long[c]).map((c) => [c, long[c]])),
    };
  };
}
