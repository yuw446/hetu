// Work that went on in another card's chat (src/agents/handed.js), as both chats show it: where it came from with what was found there, and where it went.
import { makeBrief } from './talk-long.js';

/** The chats as the server gives them, each message of a visitor's request marked whose visitor can still hear that it's done. */
export function heardOf({ talks, canHear }) {
  if (canHear?.length) for (const m of talks.flatMap((t) => t.said)) if (canHear.includes(m.wish)) m.hears = true;
  return talks;
}

/** el, icon: as everywhere. long: as makeLong gives it (talk-long.js). words(text): an AI's words as they show in a chat. link(card, chat): a button with that card's name and icon, or words where it's gone; chat: it opens that card's chat too.
 *  desk: { there(card): whether it's on a board, stands(message, state): how the work on it stands, in words, again(words): put them in this chat's field }. */
export function makeHandedView({ el, icon, link, words, long }, desk) {
  const brief = makeBrief({ el, icon });
  /** A visitor's request that was accepted: whose, their words, and what was said about it before. */
  const visitors = (m) =>
    el(
      'div',
      { class: 'talk-came' },
      el('p', { class: 'talk-handed' }, icon('person'), el('span', {}, 'A visitor’s request'), el('b', {}, m.came.who)),
      el('p', { class: 'talk-asked' }, m.came.found),
      ...(m.came.talk || []).map((n) =>
        el('p', { class: 'talk-asked' }, el('span', {}, n.mine ? 'You, to the visitor' : 'The visitor'), n.words),
      ),
    );
  /** At the end of a chat, once a visitor's request was worked on: a press tells the visitor. Only the owner can say whether it came out as they asked. told, tell: of the chat, to ask the server and to say how it went. */
  const grants = (said, told, tell) =>
    said
      .filter((m) => m.came?.part === 'visitor' && ['ready', 'kept'].includes(m.state) && m.hears)
      .slice(-1)
      .map((m) =>
        el(
          'div',
          { class: 'card-root talk-wrong talk-grant' },
          el(
            'button',
            {
              type: 'button',
              onclick: async () => {
                const no = await told('visitor-wishes', { wish: m.wish, do: 'grant' });
                tell(no || 'They heard that it’s done', !!no);
              },
            },
            icon('check'),
            'Tell the visitor it’s done',
          ),
        ),
      );
  /** Above the owner's words that came along: from where, and what an AI found. It's an AI's account, so it stands at the left and never in the owner's bubble. */
  const came = (m) =>
    m.came?.part === 'visitor'
      ? visitors(m)
      : m.came?.part === 'back'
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
  return { grants, came, went };
}
