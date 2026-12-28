// "Make it now" on a wish in an empty place or on a cord (desk/agents/wishes.js): an empty custom card is put there, and the wish becomes the first
// message in its Work chat, where Claude Code on the owner's own computer takes it up as any message (agent.js).
//
// - Only the owner's press on the desk does it. No agent has a tool that comes here.
// - The card is the owner's own change, and its code is Hetu's (new-card.js). What it should become waits for "Use it", like any change from a chat.
// - A wish that waits goes by the words kept here, and only if they're the ones that were shown. Not on a locked board or Hetu's own, nor from a page in
//   Safe mode. (Boards aren't shared with other people yet. Once they are, one that is belongs here too.)
// - A press has an id, so one that's sent twice makes one card.
// - On a cord the card goes into it at once, passed by, so what the cord carries goes straight on until there's code (../custom/in-cord.js). Where that
//   can't be, the cord is left alone until then.
// - All of it happens, or none.
import crypto from 'node:crypto';
import { nearSpot } from '../../desk/boards/space.js';
import { roomsOf } from '../../desk/boards/folder.js';
import { mostOf } from '../../desk/boards/grow-rules.js';
import { KINDS } from '../custom/kinds.js';
import { backOut, passedIn, socketsIn } from '../custom/in-cord.js';
import { EMPTY, EMPTY_IN_CORD } from './new-card.js';

const PRESS = /^[\w-]{8,64}$/,
  PRESSES = 100; // the last ones that are remembered, for each person

export function makeWishStart({ desk, made, talks, wishes, agent, trail = null }) {
  const bad = (error, status = 400) => ({ status, error }),
    busy = new Set(), // people whose press is being done
    people = new Map(); // email → Map(press → the card it made)
  /** beside: the card stays out of the wish's cord. */
  async function go(email, a, beside = false) {
    if (a.safe === true) return bad('Safe mode is on here, so nothing new is made. Leave the wish for later.', 409);
    const at = agent.standing(email);
    if (!at || at.there === 'off')
      return bad('Claude Code isn’t switched on for your chats. Leave the wish for later, or switch it on first.', 409);
    const w = wishes.toStart(email, a);
    if (w.status !== 200) return w;
    const board = () => desk.look(email).find((x) => x.id === w.board),
      full = (b) => b.layout.panes.length >= mostOf(b.layout) && bad('This board is full, so no card fits on it.');
    const no = full(board());
    if (no) return no;
    try {
      if (!beside) trail?.act({ do: 'wish-start', who: String(email).toLowerCase(), board: w.board });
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
      spot = nearSpot(roomsOf(layout), w.spot.x, w.spot.y, wide, high);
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
      return go(email, a, true);
    }
    if (!on) return back(put);
    wishes.fresh.put(email, card, { board: b.id, made: got.artifact, place: w.place });
    const said = talks.act(email, 'POST', { card, words: w.text });
    if (said.status !== 200) return back(said);
    if (w.id) wishes.act(email, 'DELETE', { id: w.id });
    agent.look(email);
    return { status: 200, card, ...wishes.list(email) };
  }
  /** body: { board, place, text } for a new wish, or { board, id, stamp } for one that waits, and press; safe: the page is in Safe mode. Answers the wishes, with card: the new one; or { status, error }. */
  return async function start(email, body) {
    const e = String(email).toLowerCase(),
      press = typeof body?.press === 'string' && PRESS.test(body.press) ? body.press : '';
    if (!press) return bad('Press again.');
    if (!people.has(e)) people.set(e, new Map());
    const had = people.get(e);
    if (had.has(press)) return { status: 200, card: had.get(press), ...wishes.list(email) };
    if (busy.has(e)) return bad('One is being started just now.', 409);
    busy.add(e);
    try {
      const r = await go(email, body);
      if (r.status === 200) had.set(press, r.card);
      if (had.size > PRESSES) had.delete(had.keys().next().value);
      return r;
    } finally {
      busy.delete(e);
    }
  };
}
