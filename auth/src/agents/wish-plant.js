// wish_plant: an agent plants a wish on one of the owner's boards, as a person does (spots.js). It's an idea in that agent's own words, under its name, and
// starts nothing: no other agent hears of it, and Claude Code looks at it only once the owner presses "Go ahead".
import { shown, whole } from './board-lines.js';
import { NO_CORD, closedCord } from './wish-place.js';
import { EACH, MAX_PLANTED, MOST_PLANTED } from './spots.js';

export const PLANT_TOOL = 'wish_plant';

/** shut(email): which cards an AI knows by their kind only (closedTo in xray.js). */
export function makeWishPlant({ desk, wishes, shut, trail }) {
  const { spots } = wishes,
    no = (message, status = 400) => ({ status, message });
  return function tool(email, a, conn) {
    const { board, words, place } = a && typeof a === 'object' ? a : {};
    if (!conn) return no('Hetu can’t tell which agent this is, so it can’t add a work order.', 403);
    const b = desk.look(email).find((x) => (x.id === board || x.name === board) && !desk.isLocked(email, x.id));
    if (!b) return no('There’s no board by that id or name. board_get shows them.', 404);
    const text = typeof words === 'string' ? whole(words.trim()) : '';
    if (!shown(text, 9)) return no('words is needed: what would be good there, and why, in a sentence or two.');
    if (text.length > MAX_PLANTED) return no(`words can be ${MAX_PLANTED} characters at most.`);
    if (spots.waiting(email, String(conn)).length >= EACH)
      return no(`${EACH} work orders of yours wait for Fran already. Add no more until Fran has answered one.`, 409);
    if (spots.waiting(email).length >= MOST_PLANTED)
      return no('Enough work orders from agents wait for Fran already.', 409);
    let at;
    try {
      at = wishes.placeIn(b, { x: place?.x, y: place?.y, ...(place?.cord ? { cord: place.cord } : {}) });
    } catch (err) {
      if (err.status) return no(err.message, err.status);
      throw err;
    }
    if (at.cord && closedCord(b.layout, at.cord, shut(email))) return no(NO_CORD);
    const often = spots.tries.refuses(email, conn, b.id, text);
    if (often) return no(often, 409);
    trail?.tell({ do: 'wish-planted', who: String(email).toLowerCase(), conn: String(conn), board: b.id });
    spots.plant(email, { board: b.id, place: at, by: String(conn), words: text });
    spots.tries.left(email, conn, b.id, text);
    wishes.moved();
    return {
      status: 200,
      planted: true,
      board: b.id,
      next: 'Its tag stands on the board under your name. Nothing begins until Fran presses “Start” there. Tell Fran in a line, and don’t do the work yourself unless Fran asks.',
    };
  };
}
