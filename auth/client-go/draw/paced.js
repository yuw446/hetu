// Runs in the card's frame before anything of the card's. It draws as often as its pictures can be sent and shown, not as often as this computer's screen could: a
// picture that nobody gets is work for nothing, and the room it takes is missing elsewhere. pace.js says how often, and cards.js hands it on.
(() => {
  if (window === top) return;
  const ask = requestAnimationFrame.bind(window),
    waits = new Map(),
    EARLY = 2; // ms: a picture due by then is drawn now rather than one step of the screen later
  let every = 1000 / 60, // ms from one to the next, or 0 while nobody sees it
    due = 0,
    asked = false,
    last = 0;
  const next = () => {
    if (asked || !every || !waits.size) return;
    asked = true;
    ask(step);
  };
  function step(at) {
    asked = false;
    if (!every) return;
    if (at < due - EARLY) return next();
    due = at - due > every ? at + every : due + every;
    const now = [...waits.keys()];
    for (const id of now) {
      const f = waits.get(id);
      if (!waits.delete(id)) continue; // another one took it back
      try {
        f.call(window, at);
      } catch (e) {
        reportError(e);
      }
    }
    next();
  }
  window.requestAnimationFrame = (f) => {
    if (typeof f !== 'function') throw new TypeError('requestAnimationFrame needs a function');
    waits.set(++last, f);
    next();
    return last;
  };
  window.cancelAnimationFrame = (id) => void waits.delete(Number(id));
  addEventListener(
    'message',
    (e) => {
      if (e.source !== parent || typeof e.data?.hetuPace !== 'number') return;
      e.stopImmediatePropagation(); // the card has no use for it
      every = e.data.hetuPace > 0 ? 1000 / e.data.hetuPace : 0;
      due = 0;
      next();
    },
    true,
  );
})();
