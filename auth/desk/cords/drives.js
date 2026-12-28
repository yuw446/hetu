// The controls in Hetu's cards that a cord moves: each shows whose value it has (shared/driven.js), and a press on one says so and leads to that card.
import { heldAt, showDriven } from '../shared/driven.js';
import { openMenu } from '../shared/menu.js';

/**
 * desk: cordInto(id, port): the cord in that inlet, or null. number(id, port): the number that comes in there, or null. pane(id), title(id), colour(id),
 * mark(pane): a card, its name, its colour and its icon. go(id): to that card. unplug(cord). fixed(items, id): those items, as they are on a locked card. menu(): how the desk's menus look.
 */
export function makeDrives(desk) {
  const of = new WeakMap(); // a control → { id, port }
  /** Call it for each control whenever its card is looked at: e, the slider or pad of card id, that a cord into port moves. how: as in showDriven. Answers whether the hand has to leave it alone. */
  function show(e, id, port, how = 'number') {
    const cord = desk.cordInto(id, port),
      on = !!cord && (how !== 'number' || Number.isFinite(desk.number(id, port)));
    if (on) of.set(e, { id, port });
    showDriven(e, on ? how : '', on ? desk.colour(cord.from) : '');
    return on && how === 'number';
  }
  // A custom card's page can't look up the desk's names for colours, so it gets the colour itself.
  const plain = document.createElement('i');
  plain.hidden = true;
  /** The colour of the card whose cord goes into that inlet, as a page of its own can use it, or ''. */
  function colourInto(id, port) {
    const cord = desk.cordInto(id, port);
    if (!cord) return '';
    if (!plain.isConnected) document.body.append(plain);
    plain.style.color = '';
    plain.style.color = desk.colour(cord.from);
    return getComputedStyle(plain).color;
  }
  /** A press on a control that's held: which card moves it, and the ways on from there. Answers whether a menu opened. how: more for openMenu. A custom
   *  card's code can ask for it without any press, so there it's a menu with a guard (custom/asked.js). */
  function tell(id, port, x, y, how = {}) {
    const cord = desk.cordInto(id, port),
      from = cord && desk.pane(cord.from);
    if (!from) return false;
    const name = desk.title(cord.from);
    openMenu(
      x,
      y + 14, // under the control, so that it can still be seen moving
      [
        { hint: true, label: `Set by ${name}` },
        { label: 'Go to it', icon: desk.mark(from), onSelect: () => desk.go(cord.from) },
        ...desk.fixed(
          [{ fix: true, label: 'Unplug, to set it by hand', icon: 'close', onSelect: () => desk.unplug(cord) }],
          id,
        ),
      ],
      { title: `Set by ${name}`, ...desk.menu(), ...how },
    );
    return true;
  }
  /** Presses anywhere on the board. */
  function listen(root) {
    root.addEventListener('click', (e) => {
      const card = e.target.closest?.('.pane, .front-strip'),
        it = card && of.get(heldAt(card, e.clientX, e.clientY));
      if (!it) return;
      e.preventDefault();
      tell(it.id, it.port, e.clientX, e.clientY);
    });
  }
  return { show, tell, listen, colourInto };
}
