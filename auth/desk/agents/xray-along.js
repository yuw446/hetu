// What's linked to the cards that are pointed at, along with one question: in X-ray (xray.js) and in a board's chat (talks.js).
//
// Off until it's added, and off again after the question or when another card is pointed at. It shows the very words that go along, which the server wrote
// (src/boards/around.js), and only their stamp is sent back: if they're otherwise by then, nothing is sent and the new ones show.

/** see: { cards(): the ones that are pointed at and may be read, ask(cards) → what the server answers, with ok, to(): who it goes to, or '', name(card), changed(), focus() }.
 *  Answers { root: the words, button(): what adds them, or null, stamp(): what's sent, or '', looking(), add(), hold(answer), clear(), draw() }. */
export function makeLinked({ el, fill, iconButton, icon }, see) {
  const root = el('div', {
    class: 'xray-along',
    role: 'group',
    'aria-label': 'What’s linked to it, added to this question',
    hidden: true,
  });
  let along = null; // { of, cards, stamp, graph, note, looking }
  const aimed = () => see.cards().join(' ');
  async function add() {
    const mine = (along = { of: aimed(), cards: [], stamp: '', note: 'Looking…', looking: true });
    see.changed();
    const r = await see.ask(see.cards());
    if (along !== mine) return;
    mine.looking = false;
    if (r.ok) hold(r);
    else mine.note = r.error;
    see.changed();
  }
  function hold({ cards, stamp, graph }) {
    along = {
      of: aimed(),
      cards,
      stamp: cards.length ? stamp : '',
      graph,
      note: cards.length
        ? ''
        : graph === 'down'
          ? 'Hetu’s graph isn’t answering just now.'
          : 'Nothing is linked to it that an AI may read.',
    };
  }
  function draw() {
    if (along && along.of !== aimed()) along = null;
    root.hidden = !along;
    if (!along) return fill(root);
    const to = along.stamp && see.to();
    fill(
      root,
      el(
        'div',
        {},
        el('b', {}, to ? `This goes to ${to}` : 'What’s linked to it'),
        iconButton('close', 'Leave it out', () => {
          along = null;
          see.changed();
          see.focus();
        }),
      ),
      along.note ? el('p', { role: 'status' }, along.note) : null,
      ...along.cards.flatMap((c) => [
        along.cards.length > 1 ? el('h4', {}, see.name(c.card)) : null,
        el(
          'ul',
          {},
          c.lines.map((x) => el('li', {}, x)),
        ),
      ]),
      along.stamp && along.graph === 'down'
        ? el('p', {}, 'Notes, parts and tasks are missing, because Hetu’s graph isn’t answering.')
        : null,
    );
  }
  const button = () =>
    along || !see.cards().length
      ? null
      : el(
          'button',
          {
            type: 'button',
            class: 'xray-open',
            title:
              'Adds the names of the notes, parts, tasks and boards linked to it, for one question. You see them first. What’s closed to AIs stays out',
            onclick: add,
          },
          icon('flow'),
          'Add what’s linked',
        );
  return {
    root,
    button,
    add,
    hold,
    draw,
    stamp: () => along?.stamp || '',
    looking: () => !!along?.looking,
    clear: () => {
      along = null;
    },
  };
}
