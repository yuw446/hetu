// The last pieces of work that agents did to custom cards, and undoing one of them: every card it changed goes back to how it was before (jobs.js
// says which versions came from it, ../custom/made-undo.js does the going back).
//
// - It goes card by card. One that can't go back is said so, and the others still do.
// - Where something else changed a card since, going back would lose that too. The list says so, and it's only done when the person ticks that card.
// - Only the code of custom cards, their sockets and the cords that came out. A prompt, or a card that was added, is in the board's own versions.
const SHOWN = 12,
  LASTS = 14 * 86_400_000;

/** jobs: jobs.js. made: made.js. wentBack(email, artifact, to, version): its Story says so (story.js). undone(email, card), before it:
 *  answers what to call after it, so that the conversation in that card's chat goes on (agent.js). */
export function makeUndoing({ jobs, made, wentBack = () => {}, undone = () => () => {}, now = Date.now }) {
  const same = (a, b) =>
    a.code === b.code &&
    JSON.stringify(a.ports) === JSON.stringify(b.ports) &&
    JSON.stringify(a.hosts) === JSON.stringify(b.hosts);
  /** One card of a job: { made, name, card, board, version: the one it's on, to: the one before the job, state }. state: can, since (changed by
   *  something else after or in between), back (it's as it was before already), old (the version before isn't kept any more). */
  function cardOf(email, id, versions) {
    const a = made.get(email, id),
      place = made.cardsOf(String(email).toLowerCase(), id)[0];
    if (!a || !place) return null;
    const mine = new Set(versions),
      to = Math.min(...versions) - 1,
      before = to > 0 ? made.get(email, id, to) : null;
    let state = 'can';
    if (!before) state = 'old';
    else if (same(a, before)) state = 'back';
    else for (let n = to + 1; n <= a.version; n++) if (!mine.has(n)) state = 'since';
    return { made: id, name: a.name, ...place, version: a.version, to, state };
  }
  function cardsOf(email, job) {
    const by = new Map();
    for (const r of jobs.of(email, job)) by.set(r.made, [...(by.get(r.made) || []), r.version]);
    return [...by].map(([id, versions]) => cardOf(email, id, versions)).filter(Boolean);
  }
  /** The last ones, the newest first: [{ job, conn, at, cards }]. */
  const list = (email) =>
    jobs
      .last(email, now() - LASTS, SHOWN)
      .map((j) => ({ ...j, cards: cardsOf(email, j.job) }))
      .filter((j) => j.cards.length);
  /** The person's press. cards: [{ made, version }], those that were ticked, with the version each was on. Answers what became of each. */
  async function undo(email, { job, cards } = {}) {
    if (typeof job !== 'string' || !Array.isArray(cards) || !cards.length || cards.length > 100)
      return { status: 400, error: 'Say which cards.' };
    const all = cardsOf(email, job),
      did = [];
    if (!all.length) return { status: 404, error: 'That isn’t kept any more.' };
    for (const want of cards) {
      const c = all.find((x) => x.made === want?.made);
      if (!c || did.some((x) => x.made === c.made)) continue;
      const after = made.cardsOf(String(email).toLowerCase(), c.made).map((x) => undone(email, x.card));
      const r = await made.backTo(email, c.made, c.to, want.version);
      if (r.status === 200) {
        wentBack(email, c.made, c.to, r.version);
        for (const f of after) f();
      }
      did.push({
        made: c.made,
        name: c.name,
        ok: r.status === 200,
        ...(r.status === 200 ? { cords: r.cords } : { error: r.error }),
      });
    }
    return { status: 200, did, jobs: list(email) };
  }
  return { list, undo };
}
