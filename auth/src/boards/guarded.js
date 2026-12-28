// The boards that no agent sees or changes (judge.js, process.js). Each kind brings its guard: locked(email, id), hidden(email), the ids of its cards,
// and says, why. Whoever keeps something for a board asks with onShut to hear of it right as one becomes such a board (chat-readers.js).
export function makeGuarded() {
  const guards = [],
    shutters = [];
  const low = (email) => String(email).toLowerCase();
  return {
    /** Answers shut(email, id), to be called right as a board becomes one. */
    guard(g) {
      guards.push(g);
      return (email, id) => shutters.forEach((f) => f(low(email), id));
    },
    onShut: (f) => void shutters.push(f),
    /** Why agents get nothing of this board, or ''. */
    says: (email, id) => guards.find((g) => g.locked(low(email), id))?.says || '',
    hidden: (email) => guards.flatMap((g) => g.hidden(low(email))),
  };
}
