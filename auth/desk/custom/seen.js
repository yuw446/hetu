// Whether anyone can see a custom card now, for the card's own code: hetu.seen and hetu.whenSeen. It isn't seen when it's scrolled away, collapsed or in a closed
// stack. It may still have to work there for the cards after it, but nobody looks at what it draws for itself. The desk says when (rest, made.js), and the page of
// every custom card uses this (made-frame.js), so nothing here needs another file.

/** say(error): where a mistake in the card's code goes. */
export function makeSeen(say) {
  const fns = [],
    deep = new WeakSet(); // the canvases that 3D is drawn on. A picture of the card has to catch those right after they're drawn (still-look.js)
  const Canvas = globalThis.HTMLCanvasElement?.prototype,
    getContext = Canvas?.getContext;
  if (getContext)
    Canvas.getContext = function (kind, ...how) {
      const got = Reflect.apply(getContext, this, [kind, ...how]);
      if (got && /^(experimental-)?webg/.test(kind)) deep.add(this);
      return got;
    };
  let real = true, // as the desk says
    posing = 0; // how many pictures of the card are being taken, for which it draws as if it were seen
  const now = () => real || posing > 0;
  const changed = (was) => {
    if (was || !now()) return;
    for (const fn of fns) {
      try {
        const late = fn();
        late?.catch?.(say);
      } catch (e) {
        say(e);
      }
    }
  };
  return {
    /** Whether it's seen now, or drawn for a picture. */
    now,
    /** Call fn each time the card comes back into sight. */
    when(fn) {
      if (typeof fn === 'function') fns.push(fn);
      else say(new Error('hetu.whenSeen takes a function.'));
    },
    /** The desk says whether the card is in sight. */
    turn(on) {
      const was = now();
      real = !!on;
      changed(was);
    },
    /** A picture of the card, for the desk: as text, or '' when it can't be made. What it drew last may be old, so it first draws as if it were seen.
     *  look: how a picture is made (still-look.js), as text. frame: the browser's own requestAnimationFrame. draw(): run the frames that wait. */
    async pictured({ look, n: _, ...how }, frame, draw) {
      const was = now();
      posing++;
      try {
        changed(was);
        draw();
        const make = (0, eval)(`(${look})`);
        return await make(document.documentElement, {
          ...how,
          w: innerWidth,
          h: innerHeight,
          frame,
          draw,
          deep: (c) => deep.has(c),
        });
      } catch {
        return '';
      } finally {
        posing--;
      }
    },
  };
}
