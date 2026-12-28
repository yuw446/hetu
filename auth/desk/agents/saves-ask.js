// The question under an answer in a card's Work chat: whether the Claude Code there may read what the card had in it before (src/agents/chat-saves.js). A yes is for
// what there is up to the time it names, and goes on as a message of the owner's, as the yes of next-step.js does.
import { late } from '../shared/late.js';
import { covers } from './up-to.js';

export const MAY = 'Yes, you can read those.';

/** Answers { got(all), of(card), view(card, m, told, tell, send) }. told(path, body): tells the server, and answers what went wrong, or nothing. */
export function makeSavesAsk({ el, icon }) {
  let all = {};
  const since = new Map(); // the answer it stands under, and since when it shows: a chat is drawn again meanwhile
  function view(card, m, told, tell, send) {
    const x = all[card];
    if (!m.id || x?.id !== m.id) return null;
    if (since.get(card)?.id !== m.id) since.set(card, { id: m.id, at: performance.now() });
    const button = (name, what, kind) =>
      el(
        'button',
        {
          type: 'button',
          class: kind,
          onclick: (e) =>
            late(async () => {
              const both = [...e.currentTarget.parentNode.children];
              for (const b of both) b.disabled = true;
              const no = await told('agent', { do: what, card, id: m.id });
              tell(no, true);
              if (no) for (const b of both) b.disabled = false;
              else if (what === 'let-read') send(MAY);
            }, since.get(card).at)(e),
        },
        name,
      );
    return el(
      'section',
      { class: 'card-root talk-next', 'data-asks': '', 'aria-label': 'Claude Code asks to read older content' },
      el('b', {}, x.asks),
      x.why ? el('p', {}, `It says why: “${x.why}”`) : null,
      el('p', { class: 'talk-reach' }, icon('info'), el('span', {}, `${covers(x.up_to)} ${x.does}`)),
      el('div', { class: 'talk-yes' }, button('No', 'no-read', 'plain'), button('Let it read', 'let-read', 'card-go')),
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
