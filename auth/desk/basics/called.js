// What the code of an open card calls that one card (hetu.name), while the desk runs it (host.js). It isn't kept on the board: the code says it each time it starts.
import { ownName } from '../cards/dress.js';

const names = new Map(); // pane id → that name
let show = () => {};

export const calledHere = (id) => names.get(id) || '';
/** fn(id): called when a card's name is another now. */
export const onCalled = (fn) => (show = fn);
/** Nothing gives the card its usual name again. */
export function callCard(id, text) {
  const name = ownName(text);
  if (name === calledHere(id)) return;
  if (name) names.set(id, name);
  else names.delete(id);
  show(id);
}
/** The card is gone. */
export const forgetCalled = (id) => names.delete(id);
