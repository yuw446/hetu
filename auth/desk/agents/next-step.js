// The button under an answer in a Work chat that ends with an offer (src/agents/next-step.js). It says yes, as a message of the owner's.
import { late } from '../shared/late.js';
import { makeSavesAsk } from './saves-ask.js';

export const YES = 'Yes, do that.';

/** free(card): Claude Code answers there, and nothing else is on its way or waits for a press. The question of saves-ask.js stands in the same
 *  place, before an offer. Answers { got(all, saves), of(card), view(card, m, told, tell, send) }, m: an answer, told, tell: as in saves-ask.js, send(words): a message of the owner's. */
export function makeNextStep({ el, icon }, { free }) {
  let all = {};
  const older = makeSavesAsk({ el, icon });
  const since = new Map(); // the answer it stands under, and since when it shows: a chat is drawn again meanwhile
  function view(card, m, told, tell, send) {
    if (older.of(card)) return older.view(card, m, told, tell, send);
    if (!m.id || all[card] !== m.id || !free(card)) return null;
    if (since.get(card)?.id !== m.id) since.set(card, { id: m.id, at: performance.now() });
    return el(
      'div',
      { class: 'card-root talk-step', 'data-asks': '' },
      el(
        'div',
        { class: 'talk-yes' },
        el(
          'button',
          { type: 'button', class: 'plain', onclick: late(() => send(YES), since.get(card).at) },
          'Yes, do that',
        ),
      ),
    );
  }
  return {
    got(list, saves) {
      all = list || {};
      older.got(saves);
    },
    of: (card) => older.of(card) || all[card],
    view,
  };
}
