// The line round the board while someone else is on it, with their name at the top. It goes by the same news as the icons of who's here
// (who.js), so the two never disagree. It lies over the board and under Hetu's bars, takes no press and no room, and what a mod draws
// goes under it (z-index in desk.css), so that nothing on the board can cover that an AI is there.
//
// Only AIs can be on it so far: a board belongs to one person, whose own other pages and computers aren't someone else. Claude Code at work on
// such a computer is. Once boards can be shared, the people on one go into guestsOn too.

const STILL = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)') || { matches: false };
const RECENT = 15_000; // ms a change still counts: an AI makes many short calls, and the line mustn't blink with each

/** A connection the person ended is off the board at once. One from before connections had ids has no row to look up, so it always reads as ended. */
const gone = (c) => c.ended && /^c-/.test(c.conn);
/** Who else is on this board: { names, busy, next }. busy: one of them changed something just now. next: ms until this could be different
 *  without news, Infinity if never. now: the server's time. has(card): whether a card is on this board. Claude Code on their own computer
 *  counts too, for as long as it works in the chat or for a Job of a card here. */
export function guestsOn(x, board, now, has = () => false) {
  const all = x.connections.filter((c) => !c.paused && !gone(c) && c.at && c.at.board === board && c.at.until > now);
  const own = x.computers.some((c) => c.on && c.agents?.some(has));
  const ends = x.calls
    .filter((k) => k.effect !== 'looks' && all.some((c) => c.conn === k.conn))
    .map((k) =>
      k.state === 'running' ? Infinity : ['done', 'failed'].includes(k.state) ? (k.done || k.at) + RECENT : 0,
    )
    .filter((t) => t > now);
  return {
    names: [...all.map((c) => c.name), ...(own ? ['Claude Code'] : [])],
    busy: ends.length > 0,
    next: Math.min(Infinity, ...all.map((c) => c.at.until), ...ends) - now,
  };
}
/** In words: “Claude” is here. The names keep their quotes (src/agents/live.js). */
export const whoSays = (names) =>
  names.length > 2
    ? `${names.length} AIs are here`
    : names.length
      ? `${names.join(' and ')} ${names.length > 1 ? 'are' : 'is'} here`
      : '';

/** desk: { shown(): the board in view, on(): whether the line is wanted, has(card): on that board }. */
export function makeRim({ el }, desk) {
  const says = el('span', {}),
    root = el('div', { class: 'rim', role: 'status' }, says);
  document.body.append(root);
  /** Answers how long this holds, in ms. */
  function show(x, now) {
    const g = guestsOn(x, desk.shown(), now, desk.has),
      on = desk.on() && g.names.length > 0,
      words = on ? whoSays(g.names) : '';
    root.classList.toggle('on', on);
    root.classList.toggle('busy', on && g.busy);
    // The name stays while the line fades out.
    if (on) {
      root.removeAttribute('aria-hidden');
      if (says.textContent !== words) {
        if (root.classList.contains('on') && says.textContent && !STILL.matches)
          says.animate([{ opacity: 0 }, {}], { duration: 300 });
        says.textContent = words;
      }
    } else root.setAttribute('aria-hidden', 'true');
    return g.next;
  }
  return { show };
}
