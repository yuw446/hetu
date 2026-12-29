// What the owner's presses on a wish do (desk/agents/wishes.js, planted.js): "Plant" lets Claude Code look at it, "Go ahead" the same for one that an agent
// planted, and "Make it" makes the new custom card that Claude Code asked for there. wish-card.js makes that card.
//
// - Only the owner's press on the desk does any of it. No agent has a tool that comes here.
// - Plant puts nothing on the board. The wish becomes the first message in a small chat of its own (spots.js), and Claude Code suggests what would do it.
// - A wish that waits goes by the words kept here, and only if they're the ones that were shown. Not on a locked board, nor from a page in Safe mode.
// - "Go ahead" is a message in Hetu's words. What the agent wrote goes along as that agent's, and what comes of it always waits for Apply (heard.js).
// - A press has an id, so one that's sent twice counts once.
import { chatOf } from './board-chat.js';
import { makeWishCard } from './wish-card.js';
import { closeSpot } from './spot-ends.js';

const PRESS = /^[\w-]{8,64}$/,
  PRESSES = 100, // the last ones that are remembered, for each person
  GO = 'Look into the work order that an AI added here, and suggest what would do it.';

export function makeWishStart({ desk, made, talks, wishes, agent, trail = null }) {
  const bad = (error, status = 400) => ({ status, error }),
    { spots } = wishes,
    busy = new Set(), // people whose press is being done
    people = new Map(), // email → Map(press → what came of it)
    makeCard = makeWishCard({ desk, made, talks, wishes, trail });
  /** Why Claude Code can't begin, or null. */
  function cant(email, a) {
    if (a.safe === true)
      return bad('Safe mode is on here, so nothing new begins. Leave the work order for later.', 409);
    const at = agent.standing(email);
    return !at || at.there === 'off'
      ? bad('Claude Code isn’t switched on for your chats. Leave the work order for later, or switch it on first.', 409)
      : null;
  }
  const noted = (email, what) => {
    try {
      trail?.act({ who: String(email).toLowerCase(), ...what });
      return null;
    } catch (err) {
      if (err.unwritten) return bad(err.message, 503);
      throw err;
    }
  };
  function plant(email, a) {
    const w = wishes.toStart(email, a);
    if (w.status !== 200) return w;
    const no = noted(email, { do: 'wish-start', board: w.board });
    if (no) return no;
    const chat = spots.plant(email, w),
      said = talks.act(email, 'POST', { card: chat, words: w.text });
    if (said.status !== 200) {
      spots.drop(email, chat);
      return bad(said.error, said.status);
    }
    if (w.id) {
      spots.notes.move(email, w.id, chat); // before the agent looks: the comments go along
      wishes.act(email, 'DELETE', { id: w.id });
    }
    return { status: 200, chat };
  }
  function goAhead(email, s) {
    if (!s.by || s.went) return bad('That was answered already.', 409);
    const no = noted(email, { do: 'wish-go', board: s.board, card: s.id });
    if (no) return no;
    const said = talks.act(email, 'POST', { card: s.id, words: GO });
    if (said.status !== 200) return bad(said.error, said.status);
    spots.go(email, s.id);
    return { status: 200, chat: s.id };
  }
  async function makeIt(email, s, a) {
    if (s.wants?.state !== 'waits' || s.wants.id !== a.wants) return bad('That doesn’t wait any more.', 409);
    const typed = talks.said(email, s.id).find((m) => m.text);
    if (!typed) return bad('The work order’s own words are gone, so there’s nothing to make it by.', 409);
    const got = await makeCard(email, {
      board: s.board,
      place: s.place,
      hand: {
        from: chatOf(s.board),
        words: typed.text,
        found: `${s.wants.name}: ${s.wants.why}${s.by ? `\n\nThe work order, as an AI wrote it: ${s.words}` : ''}`,
        wish: typed.id,
      },
      wary: !!agent.offers?.heard.has(email, s.id) && ((id) => agent.offers.heard.mark(email, id, [])),
    });
    if (got.status !== 200) return got;
    spots.setWants(email, s.id, null);
    closeSpot({ talks, wishes, offers: agent.offers }, email, s.id);
    return { status: 200, card: got.card };
  }
  /** An agent's wish is taken off, or the owner says no to the new card, or puts the tag away. */
  function away(email, s, a) {
    if (a.do === 'not-this') {
      if (s.wants?.state === 'waits') spots.setWants(email, s.id, { ...s.wants, state: 'no' });
      return { status: 200 };
    }
    if (s.by && !s.went) spots.drop(email, s.id);
    else {
      const no = closeSpot({ talks, wishes, offers: agent.offers }, email, s.id);
      if (no) return bad(no, 409);
    }
    return { status: 200 };
  }
  async function go(email, a) {
    if (a.spot === undefined) return cant(email, a) || plant(email, a);
    const s = spots.get(email, a.spot);
    if (!s || !talks.at(email, s.id)) return bad('That work order isn’t there any more.', 404);
    if (a.do === 'go') return cant(email, a) || goAhead(email, s);
    if (a.do === 'make') return cant(email, a) || makeIt(email, s, a);
    return ['not-this', 'away'].includes(a.do) ? away(email, s, a) : bad('There’s no such press.', 404);
  }
  /** body: { board, place, text } for a new wish, { board, id, stamp } for one that waits, or { spot, do } for a planted one, and press; safe: the page is in Safe mode.
   *  Answers the wishes, with chat: the planted wish's, or card: the new one; or { status, error }. */
  return async function start(email, body) {
    const e = String(email).toLowerCase(),
      press = typeof body?.press === 'string' && PRESS.test(body.press) ? body.press : '';
    if (!press) return bad('Press again.');
    if (!people.has(e)) people.set(e, new Map());
    const had = people.get(e);
    if (had.has(press)) return { ...wishes.list(email), status: 200, ...had.get(press) };
    if (busy.has(e)) return bad('One is being started just now.', 409);
    busy.add(e);
    try {
      const { status, ...r } = await go(email, body);
      if (status !== 200) return { status, ...r };
      had.set(press, r);
      if (had.size > PRESSES) had.delete(had.keys().next().value);
      wishes.moved();
      agent.look(email);
      return { ...wishes.list(email), status, ...r };
    } finally {
      busy.delete(e);
    }
  };
}
