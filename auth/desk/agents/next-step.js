// The button under an answer in a Work chat that ends with an offer (src/agents/next-step.js). It says yes, as a message of the owner's.
// Where the offer is to make one of Hetu's own cards theirs, it does that first, and says yes once that's done.
import { late } from '../shared/late.js';
import { makeSavesAsk } from './saves-ask.js';

/** A name that leaves the button on one line in a narrow chat. */
const short = (s) => (s.length > 14 ? `${s.slice(0, 13).trimEnd()}…` : s);
const YES = 'Yes, do that.';
/** What the owner says with it. After a card was made theirs it has the question itself, so that their message says what they agreed to. */
const yes = (words) => (words ? `Yes, do that: “${words}”` : YES);

/** free(card): Claude Code answers there, and nothing else is on its way or waits for a press. The question of saves-ask.js stands in the same
 *  place, before an offer. own: { can(id, mark), make(id, mark), name(id) }, for a card that a yes makes theirs, while it's as mark says.
 *  Answers { got(all, saves), of(card), view(card, m, told, tell, send) }, m: an answer, told, tell: as in saves-ask.js, send(words): a message of the owner's. */
export function makeNextStep({ el, icon }, { free, own }) {
  let all = {};
  const older = makeSavesAsk({ el, icon });
  const since = new Map(); // the answer it stands under, and since when it shows: a chat is drawn again meanwhile
  function view(card, m, told, tell, send) {
    if (older.of(card)) return older.view(card, m, told, tell, send);
    const { answer, make, mark, words } = all[card] || {};
    if (!m.id || answer !== m.id || !free(card) || (make && !own.can(make, mark))) return null;
    if (since.get(card)?.id !== m.id) since.set(card, { id: m.id, at: performance.now() });
    const press = async () => {
      if (!make) return send(yes());
      if (all[card]?.answer !== answer || all[card].words !== words) return; // another one stands there by now
      if (await own.make(make, mark)) send(yes(words));
    };
    return el(
      'div',
      { class: 'card-root talk-step', 'data-asks': '' },
      el(
        'div',
        { class: 'talk-yes' },
        el(
          'button',
          { type: 'button', class: 'plain', onclick: late(press, since.get(card).at) },
          !make ? 'Yes, do that' : `Make ${make === card ? 'it' : `“${short(own.name(make))}”`} yours, then go on`,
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
