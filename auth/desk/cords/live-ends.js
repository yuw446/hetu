// How far a custom card's numbers go just now, when its code says so with hetu.ends: a slider whose ends are typed on the card can't have them in its ports,
// which are the same for every card of that code. Only the open page knows them. They're gone with the card's page, and it says them again when it starts.
import { endsOf, statedEnds } from '../cards/number-rules.js';

const said = new Map(); // "card outlet" → { from, to }

/** The ends of a card's outlet: what its code says now, or else what its port states. */
export const endsNow = (card, port) => endsOf(said.get(`${card} ${port?.name}`) || port);
/** Take what the code said. Answers whether it's two numbers that can be ends. */
export function sayEnds(card, outlet, ends) {
  const now = statedEnds(ends);
  if (now) said.set(`${card} ${outlet}`, now);
  return !!now;
}
/** The card's page is gone, or another one starts. */
export function forgetEnds(card) {
  for (const key of said.keys()) if (key.startsWith(`${card} `)) said.delete(key);
}
