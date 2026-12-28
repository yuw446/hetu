// A plan that Claude Code leaves in a card's chat when the work needs other cards than that one (src/agents/plans.js): it stands under the answer, whole,
// with one press that takes it to the board's chat, or to that of another board that was named in the message. Then a line says where it went.
import { late } from '../shared/late.js';
import { mayLine } from './read-for.js';

/** Answers { got(all), of(card), view(card, told, tell, h) }, as board-offer.js. */
export function makePlansView({ el, icon }) {
  let all = [];
  const seen = new Map(), // the plan of a chat: { id, at: since when it shows, node, top }
    of = (card) => all.find((x) => x.card === card);
  const boardOf = (x, h) => x.to && (h.board(x.to) || 'the other board'),
    yesOf = (x) => (x.to ? 'Go on there' : 'Go on with the board');
  /** What one says, over its buttons. */
  const says = (x, h) => [
    h.words(x.plan),
    mayLine(el, icon, x.may, 'It'),
    el(
      'p',
      { class: 'talk-reach' },
      icon('info'),
      el(
        'span',
        {},
        boardOf(x, h)
          ? 'It goes on in that board’s chat. The press alone changes nothing there.'
          : 'It goes on in the board’s chat. The press alone changes no card.',
      ),
    ),
  ];
  /** h: { words(text): the plan as an answer's words show, link(card): a button to that chat, open(card): open it, board(id): its name }. */
  function view(card, told, tell, h) {
    const x = of(card);
    if (!x) {
      seen.delete(card);
      return null;
    }
    if (x.went) return el('p', { class: 'talk-handed' }, icon('next'), el('span', {}, 'Went on in'), h.link(x.went));
    const had = seen.get(card),
      now = had?.id === x.id && had.node.isConnected ? had : { id: x.id, at: performance.now() };
    seen.set(card, now);
    const its = boardOf(x, h);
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
              const no = await told('agent', { do: what, id: x.id });
              tell(no, true);
              if (no) for (const b of both) b.disabled = false;
              else if (what === 'go' && of(card)?.went) h.open(of(card).went);
            }, now.at)(e),
        },
        name,
      );
    now.node = el(
      'section',
      { class: 'card-root talk-next talk-plan', 'data-asks': '', 'aria-label': `A plan for ${its || 'the board'}` },
      el('b', {}, `Claude Code’s plan for ${its || 'the board'}`),
      says(x, h),
      el('div', { class: 'talk-yes' }, button('Leave it', 'leave', 'plain'), button(yesOf(x), 'go', 'card-go')),
    );
    // Drawn again in another place, the buttons take no press for a moment either.
    requestAnimationFrame(() => {
      const { top } = now.node.getBoundingClientRect();
      if (now.top !== undefined && Math.abs(top - now.top) > 4) now.at = performance.now();
      now.top = top;
    });
    return now.node;
  }
  return {
    got: (list) => {
      all = list || [];
    },
    of,
    waits: () => all.filter((x) => !x.went),
    says,
    yesOf,
    view,
  };
}
