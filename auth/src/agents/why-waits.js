// Why something that an agent suggested waits for the owner's press, for one line beside it (desk/agents/why-asks.js): whether the switch that lets such
// changes through is off, or what holds this one although it's on. It only tells; what waits is decided in board-offers.js and new-versions.js.
import { CONN } from './agent.js';

/** switched: board-auto.js. may, setAt: what agents may do on a board, and since when (board-users.js). heard: heard.js. nameOf(email, computer): clients.js's. */
export function makeWhyWaits({ made, switched, may, setAt, heard, nameOf }) {
  const began = new Map(); // what came from work that no message of the owner's asked for in these words, and what's said of it, by the id of a suggestion or of a change to code. After a restart nothing is said of them.
  /** handed: the owner pressed Start for it, and an AI divided it up between cards (shares.js). */
  const byItself = (id, handed = false) => {
    began.set(id, handed ? 'an AI divided up this work' : 'this work began without a message from you');
    if (began.size > 500) began.delete(began.keys().next().value);
  };
  /**
   * For a change to the board that waits (a row of desk_board_offers): { why, on? }, or nothing. takes: whether an Apply uses new code too. on: the computer the switch is on for.
   * What the switch doesn't change comes first, so that nobody turns it on for nothing: also a level that the board has of its own, which counts there instead.
   */
  function ofBoard(e, r, takes = false) {
    if (heard.has(e, r.card)) return { why: 'heard' };
    if (began.has(r.id)) return { why: 'itself' };
    if (r.settings) return { why: 'moves' };
    if (takes) return { why: 'code' };
    const level = may(e, r.board, JSON.parse(r.steps || '[]'));
    const late = r.after ? null : { why: 'busy' }; // it would have gone in by itself
    if (level === 'yes') return setAt(e, r.board) > r.at ? { why: 'early' } : late;
    if (level !== 'as') return { why: 'level' };
    const on = switched.given(e);
    if (!on) return { why: 'off' };
    if (on.computer !== r.computer) return { why: 'other', on: nameOf(e, on.computer) };
    return on.at > r.at ? { why: 'before' } : late;
  }
  /** Whether a change to an artifact's code came from a chat that has read text from outside. */
  const wary = (e, id) =>
    made.waitsOn(e, id)?.conn === CONN && made.cardsOf(e, id).some((x) => heard.has(e, x.card ?? x));
  return { byItself, began: (id) => began.get(id) || '', ofBoard, wary };
}
