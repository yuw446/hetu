// Work that went on in another card's chat (src/agents/handed.js), as both chats show it: where it came from with what was found there, and where it went.
import { makeBrief } from './talk-long.js';

/** el, icon: as everywhere. long: as makeLong gives it (talk-long.js). words(text): an AI's words as they show in a chat. link(card, chat): a button with that card's name and icon, or words where it's gone; chat: it opens that card's chat too.
 *  desk: { there(card): whether it's on a board, stands(message, state): how the work on it stands, in words, again(words): put them in this chat's field }. */
export function makeHandedView({ el, icon, link, words, long }, desk) {
  const brief = makeBrief({ el, icon });
  /** Above the owner's words that came along: from where, and what an AI found. It's an AI's account, so it stands at the left and never in the owner's bubble. */
  const came = (m) =>
    m.came?.part === 'back'
      ? el('p', { class: 'talk-used' }, icon('check'), m.came.found)
      : m.came
        ? el(
            'div',
            { class: 'talk-came' },
            el(
              'p',
              { class: 'talk-handed' },
              icon('enter'),
              el('span', {}, 'From'),
              m.came.from === 'xray' ? el('b', {}, 'X-ray') : link(m.came.from),
            ),
            m.came.part === 'plan' && m.came.found
              ? el(
                  'div',
                  { class: 'talk-asked talk-agreed' },
                  el('span', {}, 'The plan you said yes to'),
                  long(`came ${m.wish}`, el('div', {}, words(m.came.found)), m.came.found),
                )
              : m.came.found
                ? el(
                    'div',
                    { class: 'talk-asked' },
                    el(
                      'span',
                      {},
                      m.came.part ? 'This card’s part, from the board’s Claude Code' : 'What an AI found there',
                    ),
                    brief(`came ${m.wish}`, {
                      note: m.came.note,
                      text: m.came.found,
                      of: m.came.part ? 'the whole message to this card' : 'all that it found',
                    }),
                  )
                : null,
          )
        : null;
  /** Under the answer in the chat that it left: where it went, and what came of it, so that whoever asked here needn't look for it. t: this chat. */
  function went(m, t) {
    if (!m.went) return null;
    const { card = m.went, wish, answer, from, state } = m.then || {},
      there = desk.there(card),
      asked = t.said.find((x) => x.wish === from)?.words,
      to = (say) =>
        el(
          'p',
          { class: 'talk-handed' },
          icon('next'),
          el('span', {}, 'Went on in'),
          link(card),
          say && el('span', {}, say),
        );
    if (answer) return [to(''), words(answer)];
    if (there) return to(wish && state !== 'ready' && state !== 'kept' ? desk.stands(wish, state) : '');
    if (!wish || state === 'ready' || state === 'kept') return to('');
    return el(
      'div',
      { class: 'card-root talk-wrong' },
      el(
        'p',
        { class: 'card-said bad', role: 'status' },
        el('span', {}, 'The card this went on in was taken off before the work was done.'),
        asked ? el('button', { type: 'button', class: 'plain', onclick: () => desk.again(asked) }, 'Ask again') : null,
      ),
    );
  }
  return { came, went };
}
