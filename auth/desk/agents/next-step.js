// The button under an answer in a Work chat that ends with an offer (src/agents/next-step.js). It says yes, as a message of the owner's.
import { late } from '../shared/late.js';

export const YES = 'Yes, do that.';

/** free(card): Claude Code answers there, and nothing else is on its way or waits for a press. Answers { got(all), of(card), view(card, m, send) }, m: an answer. */
export function makeNextStep({ el }, { free }) {
  let all = {};
  const since = new Map(); // the answer it stands under, and since when it shows: a chat is drawn again meanwhile
  function view(card, m, send) {
    if (!m.id || all[card] !== m.id || !free(card)) return null;
    if (since.get(card)?.id !== m.id) since.set(card, { id: m.id, at: performance.now() });
    return el(
      'div',
      { class: 'card-root talk-step', 'data-asks': '' },
      el(
        'div',
        { class: 'talk-yes' },
        el('button', { type: 'button', class: 'plain', onclick: late(send, since.get(card).at) }, 'Yes, do that'),
      ),
    );
  }
  return {
    got: (list) => {
      all = list || {};
    },
    of: (card) => all[card],
    view,
  };
}
