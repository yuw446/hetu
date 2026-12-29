// The planted wishes of the open page (src/agents/spots.js): which there are, and how each one stands, in the few words its tag has. A wish is planted at
// a place on a board and has a small chat of its own, which goes by the wish's id. planted-panel.js opens that chat at the tag.

import { SAYS } from './order-words.js';

let all = [];
export const isSpot = (id) => typeof id === 'string' && id.startsWith('spot-');
export const spots = {
  got: (list) => {
    all = list || [];
  },
  all: () => all,
  get: (id) => all.find((s) => s.id === id),
};
const looked = new Set();
/** Whether Claude Code has just ended at one of them: what it asks for there may be new too. stands: [{ id, stand }]. */
export function justEnded(stands) {
  let ended = false;
  for (const { id, stand } of stands)
    if (stand.how === 'looking') looked.add(id);
    else if (looked.delete(id)) ended = true;
  return ended;
}
/** What wishes.js gives the chats, once it's there: of(id): the tag of a planted wish, and show(): the tags once more. */
export const tagsNow = { of: () => null, show: () => {} };
const first = (text) => text.split(/[:.!?\n]/)[0].trim() || text;

/** How a planted wish stands: { how, icon, says }. how: waiting, theirs (an agent planted it, and nobody answered yet), looking, asks (it waits for a press or an answer) or done.
 *  its: what its chat has (parts in talks.js), or null until that's here. nameOf(conn): an agent's name. */
export function standOf(s, its, nameOf) {
  if (s.by && !s.went) return { how: 'theirs', icon: SAYS.icon, says: `${nameOf(s.by)}: ${s.words}` };
  if (s.wants) return { how: 'asks', icon: 'spark', says: SAYS.ready };
  const said = its?.said || [],
    last = said.at(-1),
    work = said.map(its?.work || (() => null)).filter(Boolean),
    waits = (x) => !!x && !x.done && !x.went;
  if (work.some((w) => ['on', 'soon'].includes(w.how))) return { how: 'looking', icon: 'spark', says: SAYS.looking };
  if (its?.offers.some(waits)) return { how: 'asks', icon: 'spark', says: SAYS.ready };
  if (work.at(-1)?.how === 'stopped' && last?.wish) return { how: 'waiting', icon: SAYS.icon, says: SAYS.stopped };
  if (work.at(-1)?.how === 'failed' && last?.wish) return { how: 'asks', icon: 'info', says: SAYS.failed };
  if (last?.id && /[?？](\s|$)/.test(last.words || '')) return { how: 'asks', icon: 'spark', says: SAYS.asks };
  if (its?.offers.some((x) => x?.done && !x.undone)) return { how: 'done', icon: 'check', says: SAYS.done };
  if (last?.id) return { how: 'done', icon: 'chat', says: SAYS.answered };
  const words = said.find((m) => m.wish)?.words;
  return { how: 'waiting', icon: SAYS.icon, says: words ? first(words) : SAYS.one };
}
