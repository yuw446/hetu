// The questions of connected AIs (ai-asks.js) as they stand in the window of all that waits (all-waits.js). An answer here is the one that the AI's row in
// Connected AIs sends too, so the server asks for the same check, and what's answered in one place is gone in the other.
import { toastList } from '../shared/toast.js';
import { answerTo } from './ai-asks.js';
import { untilSeen } from './live-ask.js';

/** A row for each. nameOf(conn): what that AI is called. */
export const askRows = (questions, nameOf) =>
  questions.map((q) => ({ id: q.id, icon: q.icon, title: q.title, line: nameOf(q.conn), q }));

/** h: { el, fill, iconButton }. send(path, method, body, then): ask the server; answers what went wrong, or ''. went(q): a yes to it is in. */
export function askPart(h, { nameOf, send, went }, row, frame) {
  const { q } = row,
    node = h.el('div', { class: 'waits-ask' }, q.says()),
    whole = node.querySelector('[data-whole]');
  let unseen = !!whole;
  // What can't be taken back is allowed only once all of it was in view, as in the AI's row.
  if (whole)
    untilSeen(h.el, whole, {
      set disabled(is) {
        unseen = is;
        frame.changed();
      },
    });
  const answer = async (yes, session = false) => {
    let said = '';
    const no = await send(q.path, 'POST', answerTo(q, yes, session), (r) => {
      said = r.said || '';
    });
    if (no) return no;
    if (yes) went(q);
    if (said) toastList(h, { rows: [{ icon: 'check', colour: 'inherit', text: said }] });
    return '';
  };
  return {
    node,
    fresh: () => false, // a question that's about something else by now has another id
    head: () => ({ title: `${nameOf(q.conn)} asks`, when: '' }),
    foot: () => ({
      no: { label: q.no, go: () => answer(false) },
      also: q.once && { label: q.once, off: unseen, go: () => answer(true) },
      yes: {
        label: q.yes,
        off: unseen,
        go: async () => {
          if (!q.look) return answer(true, !!q.once);
          frame.close();
          q.look();
          return '';
        },
      },
    }),
  };
}
