// The end of a planted wish (spots.js). Its tag goes a day after the last thing happened there, as Undo does, once nothing in it waits for anybody. What was
// said then stands in the board's own chat.
import { chatOf } from './board-chat.js';
import { LONGEST } from './talks.js';

const DAY = 86_400_000;

/** Move what was said at a planted wish to its board's chat, and take its tag off. Answers why it can't be, or ''. */
export function closeSpot({ talks, wishes, offers = null }, email, id) {
  const e = String(email).toLowerCase(),
    s = wishes.spots.get(e, id);
  if (!s) return '';
  const said = talks.said(e, id),
    to = chatOf(s.board);
  if (said.some((m) => m.text !== undefined && m.state === 'taken'))
    return 'Claude Code is at it just now. Stop it first.';
  if (talks.said(e, to).length + said.length > LONGEST)
    return 'The board’s chat is full. Take some messages off there first.';
  // What was read at the wish goes along: from now on the board's agent reads the answer.
  if (offers?.heard.has(e, id)) offers.heard.mark(e, to, [...offers.heard.far(e, to), ...offers.heard.far(e, id)]);
  for (const m of said) if (m.text !== undefined && m.state === 'waiting') wishes.act(e, 'DELETE', { id: m.id });
  wishes.spots.merge(e, id, to);
  wishes.moved();
  return '';
}

/** Looks which are over. */
export function makeSpotEnds({ talks, wishes, offers, now = Date.now }) {
  const kit = { talks, wishes, offers };
  function over(email, s) {
    if (s.wants?.state === 'waits' || (s.by && !s.went)) return false;
    const said = talks.said(email, s.id);
    if (now() - Math.max(s.at, ...said.map((m) => m.at)) < DAY) return false;
    const mine = (x) => x.card === s.id;
    return (
      !said.some((m) => (m.text === undefined ? !m.seen : ['waiting', 'taken'].includes(m.state))) &&
      !offers.list(email).some((x) => mine(x) && (!x.done || now() - x.at < DAY)) &&
      !offers.plans.list(email).some((x) => mine(x) && !x.went) &&
      !offers.notes.list(email).some((x) => mine(x) && !x.done)
    );
  }
  return function tick() {
    for (const email of wishes.spots.people())
      for (const s of wishes.spots.all(email)) if (talks.at(email, s.id) && over(email, s)) closeSpot(kit, email, s.id);
  };
}
