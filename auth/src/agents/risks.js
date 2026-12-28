// What an agent is told of the risks of a card: the same list as on the desk (desk/agents/risks.js), worked out here from the boards as they're saved.
// It only tells. Whether an agent may do something is decided in uses.js, app-gate.js and the others, and none of them reads this.
import { byKind, mixOf, risksAhead, risksOn } from '../../desk/agents/risks.js';
import { asRun } from '../../desk/agents/board-ai.js';
import { joined } from '../../desk/boards/nest.js';
import { unread } from '../boards/unread.js';

/** desk: desk.js. reach(email, artifact): { hosts } its code may ask, or null (made-reach.js). */
export function makeRisks({ desk, reach }) {
  /** For one person, over all of their boards: read once for each answer. Of a card on a private place an agent hears the kind, and not which card it is. */
  function risksOf(e) {
    const own = desk.list(e),
      boards = joined(own, true),
      shut = unread(desk, e).cards,
      dark = new Set(
        own
          .filter((b) => desk.isLocked(e, b.id))
          .flatMap((b) => b.layout.panes)
          .map((p) => p.id),
      ),
      facts = {
        hosts: (p) => (p.made ? (reach(e, p.made)?.hosts ?? null) : null),
        asRun: (p, b) => asRun(p, b.ai),
      },
      named = (id) => (shut.has(id) || dark.has(id) ? 'a private card' : id);
    /** [{ kind, by: [cards] }] with all that its cords lead to, and together: what's worse as a pair, in words. */
    const ahead = (id) => {
      const all = risksAhead(boards, id, facts),
        mix = mixOf(boards, id, facts);
      return {
        risks: byKind(all).map(({ kind, by }) => ({ kind, by: [...new Set(by.map((x) => named(x.card)))] })),
        ...(mix ? { together: mix } : {}),
      };
    };
    return {
      ahead,
      /** Only what the card does itself, as kinds. */
      on: (id) => byKind(risksOn(boards, id, facts)).map((x) => x.kind),
      /** Everything with its reason, for a question on the desk: [{ kind, by, why }] and together. */
      told: (id) => ({ risks: risksAhead(boards, id, facts), together: mixOf(boards, id, facts) }),
    };
  }
  const same = (a) => (b) => a.kind === b.kind && a.by === b.by;
  return Object.assign(risksOf, {
    /** What a question about a use shows (use.n: which one it is). It's kept with the use and the same on every page, since a yes is for what was shown. */
    asked(e, use) {
      if (!use.risks || use.risksFor !== use.n)
        Object.assign(use, { risks: risksOf(e).told(use.card), risksFor: use.n });
      return use.risks;
    },
    /** Whether there's more now than was shown when it was asked. */
    grew: (e, use) =>
      !!use.risks &&
      risksOf(e)
        .told(use.card)
        .risks.some((r) => !use.risks.risks.some(same(r))),
  });
}
