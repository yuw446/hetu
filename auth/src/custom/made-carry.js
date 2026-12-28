// Cards moved from one board to another, for an agent (board_move_cards). The move itself is the one Fran makes on the desk (boards/moves.js): the
// cards keep their ids, and with those all that's kept by them, and both boards are saved or neither is.
//
// - Custom cards go at once, as an agent may take those off a board too. With any other card among them Fran is asked, once for the whole move (the
//   rule 'move' in agents/access.js), and so they are for every move while they want to see changes to their boards first (agents/board-gate.js).
// - What an agent may not change on one board it can't change by moving either: sensitive cards, keys, real lamps and what leads to a Live card
//   (desk.changeBoth).
// - In and Out cards are what a Chain card on another board gives and gets, so a move could join things that no cord shows. Those stay Fran's.
import { cutBy, going } from '../../desk/boards/move.js';
import { TOP, mostOf, roomFor } from '../../desk/boards/grow-rules.js';

const MOST = TOP;

/** kit: what made.js gives its tools. moves(): boards/moves.js, which is made later. */
export function makeCarry({
  No,
  desk,
  access,
  boardFor,
  done,
  whole,
  sensitive,
  chains,
  cordsOf,
  strangers,
  closed,
  moves,
}) {
  /** Why these can't go, whoever says yes. */
  function check(e, from, to, ids) {
    for (const b of [from, to]) if (desk.isLocked(e, b.id)) throw new No(desk.shutTo(e, b.id));
    for (const id of ids) sensitive(e, id);
    if (chains()?.looping?.(e, from.id)) throw new No('A loop is running on that board. Try again when it has ended.');
    const all = desk.all(e),
      held = all.some((b) => b.layout.panes.some((p) => p.board && [from.id, to.id].includes(p.board)));
    if (held && from.layout.panes.some((p) => ids.has(p.id) && ['enter', 'leave'].includes(p.app)))
      throw new No(
        'There’s an In or an Out card among them, and one of the two boards is a card on another board. Only Fran moves those, on the desk.',
      );
    const outside = all.some(
      (b) =>
        b.id !== from.id &&
        b.layout.cables.some((c) => [c.from, c.to].some((end) => end.includes('.') && ids.has(end.split('.').at(-1)))),
    );
    if (outside) throw new No('A cord on another board goes to one of them, so only Fran moves it, on the desk.');
  }
  /** Room for them on the board they go to, or the question that asks Fran for it. */
  function room(to, n) {
    const most = mostOf(to.layout),
      total = to.layout.panes.length + n;
    if (total <= most) return;
    if (total > TOP) throw new No(`${to.name} hasn’t room for ${n} more: a board holds ${TOP} cards at most.`);
    throw new No(`${to.name} holds ${most} cards and hasn’t room for ${n} more. Only Fran makes room.`, '', {
      rule: 'grow',
      board: to.id,
      most: roomFor(total),
      more: n,
    });
  }
  function board_move_cards(e, a) {
    const from = boardFor(e, a.board);
    if (typeof a.to !== 'string' || !a.to.trim())
      throw new No('to is needed: the name or id of the board to move them to. board_make makes a new one.');
    const to = boardFor(e, a.to);
    if (to.id === from.id) throw new No(`They’re on ${from.name} already.`);
    const asked = Array.isArray(a.cards) ? [...new Set(a.cards.map(String))] : [];
    if (!asked.length || asked.length > MOST) throw new No(`cards is a list of 1 to ${MOST} ids.`);
    const gone = asked.find((id) => !from.layout.panes.some((p) => p.id === id));
    if (gone !== undefined) throw new No(`There’s no card ${gone} on ${from.name}. Nothing was moved.`);
    const ids = going(from.layout, asked);
    check(e, from, to, ids);
    room(to, ids.size);
    return whole(() => {
      const plain = from.layout.panes.every(
          (p) => !ids.has(p.id) || p.app === 'made' || (p.app === 'folder' && !p.board),
        ),
        want = (!plain || a.ask_first === true) && { rule: 'move', board: from.id, to: to.id, cards: [...ids].sort() };
      const go = () =>
        moves().move(
          e,
          { board: from.id, cards: asked, to: to.id, version: from.version, toVersion: to.version },
          'claude',
        );
      if (want && !access()?.use(e, a.conn, want)) {
        // Tried out first, so Fran isn't asked about a move that couldn't be made then.
        const tried = desk.trying(e, go);
        if (tried.status !== 200 && !tried.want) done(tried);
        throw new No(
          plain
            ? 'Fran wants to see changes to boards first. Nothing was moved.'
            : 'There are cards among them that aren’t custom ones, so Fran has to allow this move. Nothing was moved.',
          '',
          want,
        );
      }
      const r = go();
      done(r);
      return {
        board: { id: to.id, name: to.name },
        from: { id: from.id, name: from.name, cards_left: r.from.layout.panes.length },
        cards: r.to.layout.panes
          .filter((p) => r.tops.includes(p.id))
          .map((p) => ({ id: p.id, at: { x: p.x, y: p.y } })),
        moved: r.cards.length,
        unplugged: cordsOf(
          { ...from, layout: { ...from.layout, cables: cutBy(from.layout, ids) } },
          strangers(e),
          closed(e),
        ),
        note: 'The cards kept their ids, so links to them still open them.',
      };
    });
  }
  return { board_move_cards };
}
