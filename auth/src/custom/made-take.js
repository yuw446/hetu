// The owner takes an agent's change to a custom card's code whole. By a press on the card or in its chat that's one step (takeOffer). For an Apply that does more
// at once (../agents/board-codes.js) it comes in two: what has to be got first (readyToTake), and the change itself, which waits for nothing (takeNow).
import { dressOf } from '../../desk/cards/dress.js';
import { Trouble } from './bring.js';

// beside: it's the window beside Hetu's own card that takes it (join-agent.js). It's an argument of its own, so that no request can say so.
export function makeTake({ db, desk, q, who, get, reaches, shutAway, notWhole, bring, copyRows, change, No, bad }) {
  /** { a, o, reach } when that change can be taken as it was shown, or { no }. */
  function look(e, id, body, beside) {
    const locked = desk.locks.made(e, String(id));
    if (locked) return { no: locked };
    const a = get(e, String(id)),
      d = a && q.draft.get(e, a.id),
      o = d?.offer ? JSON.parse(d.offer) : null,
      reach = a && reaches(e, a.id);
    if (!a) return { no: bad('This artifact was deleted.', 404) };
    if (shutAway(e, a.id).length)
      return {
        no: bad(
          'A card with this code is on a board you closed. Bring that back first, in Settings under Hetu’s boards.',
          409,
        ),
      };
    if (!o || o.id !== body?.offer)
      return {
        no: bad(o ? 'Claude changed it again. Look at it once more.' : 'That change isn’t waiting any more.', 409),
      };
    if ((reach?.sum || '') !== body.reach)
      return { no: bad('What it can reach is different now. Look at it once more.', 409) };
    const why = notWhole(e, a, d, o, reach, beside);
    return why ? { no: bad(why, 409) } : { a, o, reach };
  }
  /** Get what the code loads, which takes a while. Answers why it can't be taken, or null. */
  async function readyToTake(email, id, body, beside = false) {
    const { no, o } = look(who(email), id, body, beside);
    if (no) return no;
    try {
      await bring.prepare(o.code);
      return null;
    } catch (err) {
      if (!(err instanceof Trouble)) throw err;
      return bad(err.message);
    }
  }
  /** Take it, once it's ready: { status, version }. */
  function takeNow(email, id, body, beside = false) {
    const e = who(email),
      { a, o, reach, no } = look(e, id, body, beside);
    if (no) return no;
    db.exec('SAVEPOINT taken');
    try {
      const n = a.version + 1;
      for (const x of reach?.rows.keys() || []) copyRows(e, x, `Before version ${n} of ${a.name}`); // before any page can run the new code
      change(
        e,
        a,
        { name: o.name ?? a.name, about: o.about ?? a.about, code: o.code, ports: o.ports, hosts: o.hosts },
        'claude',
        o.look || dressOf(a),
        false,
        o.conn || '',
        true,
      );
      q.dropDraft.run(e, a.id);
      db.exec('RELEASE taken');
      return { status: 200, version: n };
    } catch (err) {
      db.exec('ROLLBACK TO taken; RELEASE taken');
      if (err instanceof No) return bad(err.message, 409);
      throw err;
    }
  }
  /**
   * Fran takes an agent's change whole, by a press on the card. body: { offer, reach }, the change that the card showed and what it
   * said it could reach, so that nothing put in its place, and no cord plugged in meanwhile, goes along unseen. It stays the agent's
   * version (onlyHers), and what else asks for a yes still does: a site, a key, opening it in a browser that can't seal it.
   */
  const takeOffer = async (email, id, body) => (await readyToTake(email, id, body)) || takeNow(email, id, body); // which looks again, as getting it took a while
  return { takeOffer, readyToTake, takeNow };
}
