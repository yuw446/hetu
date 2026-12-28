// An agent sets when a website asks before a link opens (board_set_card with leaving on a Website card), as Fran does in the card's bar.
// It changes the card alone: the page that's online stays as it is until Fran presses Update.
import { LEAVING, START, isLeaving, leavingOf } from '../../desk/cards/leaving-rules.js';

export const makeSiteTools = ({ desk, sensitive, No, done }) =>
  /** b: the board, p: the Website card on it, a: { leaving }. */
  function setSite(e, b, p, a) {
    const locked = desk.locks.agent(e, p.id);
    if (locked) throw new No(locked.error);
    sensitive(e, p.id);
    const extra = Object.keys(a).find((k) => !['board', 'card', 'leaving', 'author', 'conn', 'agent'].includes(k));
    if (extra) throw new No(`${extra} isn’t for a Website card. It takes leaving.`);
    if (!isLeaving(a.leaving)) throw new No(`leaving is ${LEAVING.map((x) => x.id).join(', ')}.`);
    const was = leavingOf(p);
    if (was !== a.leaving)
      done(
        desk.change(e, b.id, (layout) => {
          const to = layout.panes.find((x) => x.id === p.id);
          if (a.leaving === START) delete to.leaving;
          else to.leaving = a.leaving;
        }),
      );
    return {
      board: { id: b.id, name: b.name },
      card: p.id,
      leaving: a.leaving,
      leaving_before: was,
      next: 'The page that’s online changes when Fran presses Update on the card.',
    };
  };
