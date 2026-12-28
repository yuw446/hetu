// What an agent does to a board as a whole: its icon and colour (board_look), and its pin at the top of the bar (board_pin).
import { dressOf } from '../../desk/cards/dress.js';
import { MOST_PINS } from '../../desk/boards/shelf-rules.js';
import { nameFor, unread } from '../boards/unread.js';
import { SYSTEM } from '../../desk/cards/system-rules.js';

/** kit: what made.js gives its tools. */
export function makeBoardLook({ No, desk, boardFor, dressed, done }) {
  return {
    board_look(e, a) {
      const b = boardFor(e, a.board);
      if (a.icon === undefined && a.colour === undefined) throw new No('Give an icon, a colour or both.');
      const look = dressed(dressOf(b.layout), a);
      done(
        desk.change(e, b.id, (layout) => {
          delete layout.icon;
          delete layout.colour;
          Object.assign(layout, look);
        }),
      );
      return { board: { id: b.id, name: b.name }, icon: look.icon || 'default', colour: look.colour || 'default' };
    },
    board_pin(e, a) {
      if (!a.board) throw new No('Say which board: its name or id.');
      const b = boardFor(e, a.board),
        on = a.pinned !== false;
      if (b.id === SYSTEM) throw new No('The System board has a place of its own in the bar.');
      const before = a.before === undefined ? undefined : boardFor(e, a.before).id;
      if (before !== undefined && (before === b.id || !desk.pins.list(e).includes(before)))
        throw new No('before is another board that’s pinned already.');
      if (desk.pins.set(e, { board: b.id, on, before }) === 'full')
        throw new No(`${MOST_PINS} boards are pinned, and there’s no room for more. Ask which one to take out.`);
      const all = desk.look(e),
        shut = unread(desk, e).cards; // a board's name may be a sensitive card's words
      return {
        board: { id: b.id, name: b.name },
        pinned: on,
        all_pinned: desk.pins.list(e).flatMap((id) => {
          const x = all.find((y) => y.id === id);
          return x ? [{ id, name: nameFor(x, shut) }] : [];
        }),
      };
    },
  };
}
