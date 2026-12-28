// What a card shows while its owner uses it, for friends who follow it live (../friends/): hetu.live(state) on the owner's page, and hetu.follow(fn) in the friend's copy.
// The page of every custom card uses this (made-frame.js), so nothing here needs another file.
//   - The owner's card says how it is as often as it draws. Nothing of it leaves the page before the desk says that it's shown (watched).
//   - The friend's copy gets a few states at a time, each with when it was so. It shows them a moment later, and moves evenly from one to the next.
//   - While it's shown, the page also tells the desk where the pointer is in it, for ../friends/pointing.js. No key, and nothing of what's pressed.
//   - What a state may hold and how much goes out is looked at by the server (src/friends/filter.js), not here.

export const PACE = 33, // ms between two states
  MOST = 1000; // characters of one, as JSON
const LATE = 250, // ms a friend's copy is behind: updates come every 100 ms or so, and a slow one mustn't show
  APART = 150, // between states further apart than this nothing is made up: the card stood still, and then it didn't
  PAUSE = 1000, // after this long without one, the clocks are compared anew
  KEPT = 100,
  POINTS = 80; // ms between two places of the pointer

/** The state between two, share 0 to 1 of the way: numbers move, at any depth, and everything else is as in the first until the second is there. */
export function between(a, b, share) {
  if (typeof a === 'number' && typeof b === 'number') return a + (b - a) * share;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object' || Array.isArray(a) !== Array.isArray(b)) return a;
  if (Array.isArray(a)) return a.length === b.length ? a.map((x, i) => between(x, b[i], share)) : a;
  return Object.fromEntries(Object.entries(a).map(([k, x]) => [k, Object.hasOwn(b, k) ? between(x, b[k], share) : x]));
}

/** wire: the port to the desk. say(error), problem(text): what's wrong with the card's code. frame(fn): the next frame. page: the window whose pointer counts. now(): ms. */
export function makeLive({ wire, say, problem, frame, page = null, now = () => performance.now() }) {
  // ---------- on the owner's page ----------
  let watched = false,
    newest, // as the card gave it, undefined until it does
    leapt = false,
    sent = '',
    at = -Infinity,
    waits = 0,
    told = false;
  function send() {
    waits = 0;
    if (!watched || newest === undefined) return;
    let text;
    try {
      text = JSON.stringify(newest) ?? 'null';
    } catch (e) {
      return say(e);
    }
    if (text.length > MOST) {
      if (!told) problem(`hetu.live: a state holds ${MOST} characters as JSON, and this one has ${text.length}.`);
      told = true;
      return;
    }
    if (text === sent) return;
    at = now();
    sent = text;
    wire.postMessage({ live: [Math.round(at), text, leapt] });
    leapt = false;
  }

  // ---------- in a friend's copy ----------
  const fns = [];
  let queue = [], // { t, state, jump }: t by the clock of the owner's card
    offset = 0, // our clock less theirs, with how late we are
    shows, // the state the card has now, undefined for none
    playing = false;
  function show(state) {
    shows = state;
    for (const fn of fns) {
      try {
        fn(state);
      } catch (e) {
        say(e);
      }
    }
  }
  function play() {
    playing = false;
    const t = now() - offset;
    while (queue.length > 1 && queue[1].t <= t) queue.shift();
    const [a, b] = queue;
    if (!a) return;
    const moves = b && !b.jump && b.t - a.t <= APART;
    if (moves && t > a.t) show(between(a.state, b.state, (t - a.t) / (b.t - a.t)));
    else if (shows !== a.state) show(a.state);
    if (b) again();
  }
  function again() {
    if (playing) return;
    playing = true;
    frame(play);
  }
  function take(list) {
    let anew = !queue.length;
    for (const [t, state, jump] of list) {
      const last = queue.at(-1)?.t;
      if (t < last || t - last > PAUSE) {
        queue = [];
        anew = true;
      }
      if (t !== last) queue.push({ t, state, jump: !!jump });
    }
    queue = queue.slice(-KEPT);
    if (anew) offset = now() - queue.at(-1).t + LATE;
    // Too little ahead, it would stand still until the next ones come. Too much, and it falls behind for good.
    const ahead = queue.at(-1).t - (now() - offset);
    if (ahead < 0) offset -= ahead - LATE / 2;
    else if (ahead > 2 * LATE) offset -= (ahead - 2 * LATE) / 4;
    again();
  }

  // ---------- where the owner's pointer is in the card: the desk doesn't see it there ----------
  let points = 0,
    place = null;
  function pointed(e) {
    const lifted = e.type === 'pointerup' && e.pointerType === 'touch';
    place = [e.clientX / innerWidth, e.clientY / innerHeight, e.buttons > 0, e.pointerType === 'touch', lifted];
    points ||= setTimeout(() => {
      points = 0;
      if (watched) wire.postMessage({ points: place });
    }, POINTS);
  }
  function follows(on) {
    for (const t of page ? ['pointermove', 'pointerdown', 'pointerup'] : [])
      page[on ? 'addEventListener' : 'removeEventListener'](t, pointed, { capture: true, passive: true });
  }

  wire.addEventListener('message', ({ data }) => {
    if (typeof data?.watched === 'boolean') {
      if (watched !== data.watched) follows(data.watched);
      watched = data.watched;
      sent = '';
      send();
    } else if (Array.isArray(data?.live) && data.live.length) take(data.live);
  });
  return {
    /** Say what friends see of this card while it's shown to them live: a small state, like where things are and how they stand, each time it's drawn. jump: it isn't
     *  on its way from the last one, such as when something starts over. Friends who follow it see all that's in it. */
    live(state, { jump = false } = {}) {
      newest = state ?? null;
      leapt ||= !!jump;
      if (watched) waits ||= setTimeout(send, Math.max(0, at + PACE - now()));
    },
    /** In a friend's copy: call fn with what the owner's card shows, in each frame while it changes. It's never called anywhere else, nor in a copy the friend plays with. */
    follow(fn) {
      if (typeof fn !== 'function') return say(new Error('hetu.follow takes a function.'));
      fns.push(fn);
      if (shows !== undefined) show(shows);
    },
  };
}
