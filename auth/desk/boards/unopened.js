// What this person saw on another device. First, which boards have the mark of a new one: an agent made them, and they weren't opened on any device yet.
// The account keeps that (src/boards/unopened.js), and every look for changes says which are left, so an open desk takes the mark off within
// seconds. The same look says when a card's problem was last put away anywhere (src/boards/notices.js), for the list of those (wrong.js).
import { api } from '../shared/api.js';

/** S: the desk's state, whose fresh is the set of them. can(): the tabs can be drawn now; draw(): draw them; settled(): a problem was put away somewhere. */
export function makeUnopened(S, { can = () => true, draw = () => {}, settled = () => {} } = {}) {
  const here = new Set(), // opened on this device, until the server is seen to know it
    sending = new Set();
  let late = false; // the tabs still have to be drawn
  async function send(id) {
    if (sending.has(id)) return;
    sending.add(id);
    await api('/desk/api/settings', {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ opened: id }),
    }).catch(() => {}); // without internet: it goes with the next look that gets through
    sending.delete(id);
  }
  /** Which boards the server has as unopened. Answers whether another board is new now, or one less. */
  function take(ids) {
    for (const id of here)
      if (ids.includes(id)) send(id);
      else if (!sending.has(id)) here.delete(id);
    const next = ids.filter((id) => !here.has(id)),
      other = next.length !== S.fresh.size || next.some((id) => !S.fresh.has(id));
    S.fresh = new Set(next);
    return other;
  }
  /** What the server says of the boards that agents made, with all else of the desk. opened: those this device opened before it could say so. */
  function hear(makers, opened = []) {
    for (const id of opened) here.add(id);
    return take(Object.keys(makers).filter((id) => makers[id].unopened));
  }
  /** What a look for changes says. */
  function heard({ unopened = [], settled: at = 0 }) {
    late = take(unopened) || late;
    if (late && can()) {
      late = false;
      draw();
    }
    if (at === (S.settled || 0)) return;
    S.settled = at;
    settled();
  }
  /** This board is open. */
  function open(id) {
    if (!S.fresh.delete(id)) return;
    here.add(id);
    send(id);
  }
  return { hear, heard, open, unsent: () => [...here] };
}
