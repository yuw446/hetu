// The new custom card for a planted wish, once the owner pressed "Make it" (wish-start.js): an empty card is put at the wish's place, and the wish goes on
// in its Work chat, where Claude Code on the owner's own computer takes it up as any message (agent.js).
//
// - The card is the owner's own change, and its code is Hetu's (new-card.js). What it should become waits for "Use it", like any change from a chat.
// - On a cord the card goes into it at once, passed by, so what the cord carries goes straight on until there's code (../custom/in-cord.js). Where that
//   can't be, the cord is left alone until then.
// - All of it happens, or none.
import crypto from 'node:crypto';
import { nearSpot } from '../../desk/boards/space.js';
import { roomsOf } from '../../desk/boards/folder.js';
import { mostOf } from '../../desk/boards/grow-rules.js';
import { KINDS } from '../custom/kinds.js';
import { backOut, passedIn, socketsIn } from '../custom/in-cord.js';
import { middle } from './wish-place.js';
import { EMPTY, EMPTY_IN_CORD } from './new-card.js';

export function makeWishCard({ desk, made, talks, wishes, trail = null }) {
  const bad = (error, status = 400) => ({ status, error });
  /** beside: the card stays out of the wish's cord. */
  async function go(email, w, beside = false) {
    const board = () => desk.look(email).find((x) => x.id === w.board),
      full = (b) => b.layout.panes.length >= mostOf(b.layout) && bad('This board is full, so no card fits on it.');
    if (!board()) return bad('That board isn’t there any more.', 404);
    if ((desk.settings(email).locked || []).includes(w.board))
      return bad('This board is locked, so nothing new is made on it. Unlock it first.', 409);
    const no = full(board());
    if (no) return no;
    try {
      if (!beside) trail?.act({ do: 'wish-card', who: String(email).toLowerCase(), board: w.board });
    } catch (err) {
      if (err.unwritten) return bad(err.message, 503);
      throw err;
    }
    const { cord } = w.place,
      marked = new Set(desk.locks.list(email));
    // Not into a cord at a marked card, which changes only after a check, nor before real lamps, where the first code couldn't go in without one.
    const plain = beside || !cord || marked.has(cord.from) || marked.has(cord.to) || desk.lampsFrom(email).has(cord.to),
      sockets = plain ? null : socketsIn(board().layout, cord),
      code = sockets ? EMPTY_IN_CORD : EMPTY;
    const got = await made.use(email, 'artifact_make', { name: 'New card', code, ...sockets, place: false }, 'you');
    if (got.status !== 200) return bad(got.message, got.status);
    const card = `p-${crypto.randomBytes(8).toString('hex')}`,
      [wide, high] = KINDS.made;
    let on = false,
      wired = false;
    /** Take back what was done. The card goes from the board as it is by then. */
    const back = (r) => {
      if (on) {
        const b = board(),
          l = b && structuredClone(b.layout);
        if (l) {
          if (wired) backOut(l, cord, card);
          l.panes = l.panes.filter((p) => p.id !== card);
          l.deck = l.deck.filter((id) => id !== card);
          desk.put(email, b.id, { ...b, layout: l });
        }
        wishes.fresh.drop(email, card);
      }
      made.remove(email, got.artifact);
      return bad(r.error || 'That didn’t work. Try again in a moment.', r.status === 200 ? 500 : r.status);
    };
    // Making it took a moment, so the board is read again, and nothing waits from here on.
    const b = board();
    if (!b) return back(bad('That board isn’t there any more.', 404));
    const packed = full(b);
    if (packed) return back(packed);
    const layout = structuredClone(b.layout),
      mid = middle(layout, w.place),
      spot = nearSpot(roomsOf(layout), mid.x, mid.y, wide, high);
    const pane = {
      id: card,
      app: 'made',
      made: got.artifact,
      title: 'New card',
      ports: made.get(email, got.artifact).ports,
      ...spot,
      w: wide,
      h: high,
      fits: 0,
    };
    layout.panes.push(pane);
    layout.deck.push(card);
    wired = !!sockets && passedIn(layout, cord, pane);
    const put = sockets && !wired ? null : desk.put(email, b.id, { ...b, layout });
    on = put?.status === 200;
    // The cord may be gone since, or bring what closes a card to agents. Then the card stands beside it.
    if (sockets && (!on || talks.at(email, card)?.closed)) {
      back(bad(''));
      return go(email, w, true);
    }
    if (!on) return back(put);
    wishes.fresh.put(email, card, { board: b.id, made: got.artifact, place: w.place });
    const { from, words, found, wish } = w.hand,
      said = talks.handOver(email, { to: card, from, words, found, wish });
    if (said.status !== 200) return back(said);
    if (w.wary) w.wary(said.id);
    return { status: 200, card };
  }
  /** w: { board, place, hand: what goes to its chat, as handOver in talks.js takes it, wary(id): called with the new message when text from outside came along }. Answers { status, card } or { status, error }. */
  return (email, w) => go(email, w);
}
