// Custom cards as they would be once their owner takes the changes that wait on them, for trying out what could go with that change: cords to its new sockets
// (../agents/board-play.js). It's only ever so in a trial (../boards/ears.js), and gone again with it.
import { dressOf } from '../../desk/cards/dress.js';

export function makeTrial({ desk, get, change, waitsOn, tally, who, No }) {
  /** What fn answers when these artifacts have the code and sockets that wait on them, with all of it taken back. fn hears why they can't be, or ''. */
  return function asTaken(email, ids, fn) {
    const e = who(email);
    const take = (id) => {
      const a = get(e, String(id)),
        o = a && waitsOn(e, a.id);
      if (!o) return 'That change isn’t waiting any more.';
      const next = { ...o, name: o.name ?? a.name, about: o.about ?? a.about };
      try {
        change(e, a, next, 'claude', dressOf(a), false, o.conn || '', true);
        return '';
      } catch (err) {
        if (err instanceof No) return err.message;
        throw err;
      }
    };
    try {
      return desk.trying(e, () => {
        for (const id of ids) {
          const no = take(id);
          if (no) return fn(no);
        }
        return fn('');
      });
    } finally {
      tally.delete(e); // what was counted in the trial
    }
  };
}
