// The prompts of the Semantic and Picture cards on their way to the server. A save can take a while, and what the server says
// of its cards meanwhile still has the older prompt: that must not go over what they wrote, or the next run would use and save it.

/** put(id, ask): sends a prompt, and promises { ok }. cards: what the server last said, by card. asked(): how many times the server was asked about its cards so far. */
export function makeAskSaves({ put, cards, asked }) {
  const mine = new Map(); // card → { ask, sent, until }: their prompt, and the last asking that may still answer with the one before it

  /** Save a prompt. From now on it's the card's, also here; one that isn't saved stays too, so it can be tried again,
   *  or without keep the one before it comes back. */
  function save(id, ask, { keep = true } = {}) {
    const before = mine.get(id)?.sent,
      was = cards.get(id)?.ask,
      one = { ask, until: Infinity };
    mine.set(id, one);
    if (cards.has(id)) cards.set(id, { ...cards.get(id), ask });
    // One at a time for each card, so that an older one can't arrive last.
    one.sent = Promise.resolve(before).then(async () => {
      const r = await put(id, ask);
      if (r.ok && mine.get(id) === one) {
        one.until = asked();
        cards.set(id, { answer: '', problem: '', state: 'idle', ...cards.get(id), ask });
      } else if (!r.ok && !keep && mine.get(id) === one) {
        mine.delete(id);
        if (cards.has(id)) cards.set(id, { ...cards.get(id), ask: was });
      }
      return r;
    });
    return one.sent;
  }
  /** What the server said of a card, when asked for the nth time: with their own prompt, if that one is newer. */
  function newest(c, nth) {
    const one = mine.get(c.card);
    if (!one) return;
    if (nth > one.until) mine.delete(c.card);
    else c.ask = one.ask;
  }
  return { save, newest };
}
