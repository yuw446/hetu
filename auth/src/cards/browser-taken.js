// What someone took from the page in a Browser card (browsers.js) by a press on Take: its words, and the picture of it. The card's Words and Picture
// outlets give it out. It may be what only they can see, signed in there, so it's kept here in memory and nowhere else: not on the board, in no log and in no
// backup. It goes with the card, when they take anew, when their sign-in ends, and after a day.
const KEEP = 24 * 3600_000,
  WAIT = 8000, // ms for the computer to answer
  MOST = 20_000; // characters

const OLD = 'The Hetu app on that computer didn’t answer. It may need an update first.',
  MOVED = 'The page went on to another site just then. Press again.';

/** hostOf(url). changed(c): the card's desk is told. */
export function makeTaken({ hostOf, changed, now = Date.now, wait = WAIT }) {
  const all = new Map(); // `${email} ${card}` → { email, host, at, text, cut, picture, still }
  const key = (email, id) => `${String(email).toLowerCase()} ${id}`;
  const good = (t) => !!t && now() - t.at < KEEP && (!t.still || t.still());
  const of = (email, id) => {
    const k = key(email, id),
      t = all.get(k);
    if (good(t)) return t;
    all.delete(k);
    return null;
  };
  let count = 0;

  /** One press. c: the card (browsers.js). seen: the site its desk showed. */
  async function take(c, seen, still) {
    const host = hostOf(c.is.url),
      picture = c.frame,
      turn = c.turn;
    if (!host || !picture || c.is.loading)
      return { status: 409, error: 'The page isn’t there yet. Press again in a moment.' };
    if (seen !== host) return { status: 409, error: MOVED };
    if (c.is.ask && c.is.ask.why !== 'list') return { status: 409, error: 'Answer what the page asks first.' };
    if (c.taking) return { status: 409, error: 'It’s being taken already.' };
    const n = ++count;
    let end;
    const got = new Promise((done) => {
      const pieces = [];
      end = done;
      c.taking = (e) => {
        if (e.n !== n) return;
        if (e.host !== host) return done(MOVED);
        pieces.push(e.text);
        if (!e.on || pieces.join('').length >= MOST)
          done({ text: pieces.join('').slice(0, MOST), cut: e.why === 'cut' });
      };
    });
    const timer = setTimeout(() => end(OLD), wait);
    try {
      await c.browser.input({ type: 'take', n });
      const is = await got;
      if (typeof is === 'string') return { status: 409, error: is };
      if (c.turn !== turn || hostOf(c.is.url) !== host) return { status: 409, error: MOVED };
      all.set(key(c.email, c.id), { email: String(c.email).toLowerCase(), host, at: now(), ...is, picture, still });
      changed(c);
      return { status: 200 };
    } finally {
      clearTimeout(timer);
      c.taking = null;
    }
  }
  return {
    take,
    /** What the card's desk shows of it: not the words. */
    told: (email, id) => {
      const t = of(email, id);
      return t ? { host: t.host, at: t.at, ...(t.cut ? { cut: true } : {}) } : null;
    },
    /** All of it, for the owner's own desk, or null. */
    whole: (email, id) => {
      const t = of(email, id);
      return t && { host: t.host, at: t.at, text: t.text, picture: t.picture };
    },
    /** What its Words outlet gives. */
    text: (email, id) => of(email, id)?.text ?? '',
    has: (email, id) => !!of(email, id),
    drop: (email, id) => all.delete(key(email, id)),
    dropAll: (email) => {
      for (const [k, t] of all) if (t.email === String(email).toLowerCase()) all.delete(k);
    },
    tidy: () => {
      for (const [k, t] of all) if (!good(t)) all.delete(k);
    },
  };
}
