// X-ray gives work to a card's own chat (desk/agents/xray-give.js), where an agent takes it up as any message there (handOver in talks.js).
//
// - Only the owner's press on the desk does it. X-ray's AI has no tool that comes here, and nothing it writes does.
// - What the owner typed goes as their words. What X-ray found goes apart from them, as an AI's account. The owner saw all of it and could take it out.
// - The page says which cards that account draws on, and here each is looked up again: when one is closed to AIs or came from someone else, the whole
//   account is refused, since a stranger's text could be in it. Hetu can't tell what an AI really wrote, so the account gives no rights anywhere.
// - A press has an id, so one that's sent twice gives one message.
import { MAX_FOUND } from './handed.js';
import { closedTo } from './xray.js';

const PRESSES = 200, // the last ones that are remembered, for each person
  CARDS = 40; // as many as handed.js keeps
const PRESS = /^[\w-]{8,64}$/;

export function makeXrayHand({ desk, made, talks, trail = null, isOwner = () => false }) {
  const people = new Map(); // email → Map(press → the message it made)
  const bad = (error, status = 400) => ({ status, error });
  /** body: { board, to, words, found: '' without, read: [the cards it's about or read], before: [those of the talk before it], linked: whether what's linked to a card was in that talk, press }. Answers { status, id: the new message } or { status, error }. */
  return function hand(email, body) {
    const e = String(email).toLowerCase();
    if (!isOwner(email)) return bad('Not for you.', 403);
    const press = typeof body?.press === 'string' && PRESS.test(body.press) ? body.press : '';
    if (!press) return bad('Press again.');
    if (!people.has(e)) people.set(e, new Map());
    const had = people.get(e);
    if (had.has(press)) return { status: 200, id: had.get(press) };
    const b = typeof body.board === 'string' && desk.list(email).find((x) => x.id === body.board);
    if (!b) return bad('That board isn’t saved yet. Try again in a moment.', 404);
    if (desk.shutTo(email, b.id))
      return bad('X-ray stays off here: what’s on this board isn’t for an AI to read.', 403);
    const at = new Map(b.layout.panes.map((p) => [p.id, p])),
      to = at.get(String(body.to));
    if (!to) return bad('That card isn’t on the board any more.', 404);
    const words = typeof body.words === 'string' ? body.words.trim() : '',
      found = typeof body.found === 'string' ? body.found.trim() : '';
    if (!words) return bad('Write what you want first.');
    const list = (x) => (Array.isArray(x) ? [...new Set(x.map(String))] : []),
      drawn = [...new Set([...list(body.read), ...list(body.before)])]; // kept with it, so that it stays back from AIs once one of them is closed
    if (found) {
      const closed = closedTo(desk, made, email);
      if (found.length > MAX_FOUND) return bad('What was found is too long. Take it out, then try again.');
      if (
        body.linked === true ||
        drawn.length > CARDS ||
        drawn.some((id) => !at.has(id) || closed(at.get(id)) || made.foreign(email, { p: at.get(id), b }))
      )
        return bad(
          'What X-ray found can’t go along: it may draw on a card that’s closed to AIs or came from someone else. Take it out, then try again.',
          409,
        );
    }
    try {
      trail?.act({ do: 'xray-hand', who: e, board: b.id, card: to.id, found: !!found });
    } catch (err) {
      if (err.unwritten) return bad(err.message, 503);
      throw err;
    }
    const r = talks.handOver(email, { to: to.id, from: 'xray', words, found, looked: found ? drawn : [] });
    if (r.status !== 200) return bad(r.error, r.status);
    had.set(press, r.id);
    if (had.size > PRESSES) had.delete(had.keys().next().value);
    return { status: 200, id: r.id };
  };
}
