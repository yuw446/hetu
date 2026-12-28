// Agents reading the page in a Browser card (browsers.js): nothing, until its owner lets them on the card, by a press on a switch that names the site.
//
// - It's kept here in memory only, never with the board, so no agent, file, cord or undo can bring it about.
// - It ends after an hour, at the first page of another origin, when the page closes or another device takes it, when that sign-in ends, and by a press.
//   The computer keeps the same yes and ends it by itself (client-go/chrome_reads.go), and has a switch of its own that is off at first.
// - The computer decides what is in it: only what is in view, nothing typed in fields, no frames, and nothing at all while a field for a password or a code is
//   on the page. The picture is made there for this. What Hetu itself shows on the card is never given.
// - Each reading is in the trail, with the agent and the site and without a word of the page. Without that entry it isn't given.
const HOUR = 3600_000,
  WAIT = 25_000, // ms for the computer to answer
  A_MINUTE = 6, // readings, of all of someone's agents together
  WORDS = 20_000, // characters
  PICTURE = 600_000; // of base64

const MOVED = 'The page went on to another site just then.',
  NOT_ON =
    'Agents can’t read this page. Its owner can let them, with the eye on the Browser card, for one site and up to an hour. Ask Fran if you need it, once, and go on without it until then.';
const WHY = {
  off: 'The computer didn’t give the page: reading is switched off there, the hour is over, or the page is asking something. Fran can see which on the card.',
  moved: `${MOVED} Reading ended with it, unless it’s the same site: try once more, or ask Fran.`,
  secret: 'There’s a field for a password or a code on this page, so nothing of it is given. Go on without it.',
  failed: 'The page didn’t answer. Try again in a moment.',
};

const originOf = (url) => {
  try {
    const u = new URL(url);
    return /^https?:$/.test(u.protocol) ? u.origin : '';
  } catch {
    return '';
  }
};

/** changed(c): the card's desk is told. readsNot(email): why the computer won't have it, or ''. */
export function makeReads({ trail, changed, readsNot, now = Date.now, wait = WAIT }) {
  const lately = new Map(); // email → when agents read a page, within the last minute
  let count = 0;
  const good = (c) => !!c?.let && now() < c.let.until && (!c.let.still || c.let.still());

  function end(c, why) {
    const was = c.let;
    if (!was) return false;
    c.let = null;
    c.stopReading?.();
    trail.tell({ do: 'browser-let-over', who: c.email, card: c.id, host: was.host, why }, 'grant');
    Promise.resolve(c.browser?.input({ type: 'let', at: '' })).catch(() => {});
    return true;
  }

  /** A press on the card's switch. seen: the site it named. */
  async function set(c, seen, on, still) {
    if (!on) {
      if (end(c, 'press')) changed(c);
      return { status: 200 };
    }
    const origin = originOf(c.is.url),
      host = origin && new URL(origin).hostname.replace(/^\[|\]$/g, '');
    if (!host || c.is.loading) return { status: 409, error: 'The page isn’t there yet. Press again in a moment.' };
    if (seen !== host) return { status: 409, error: `${MOVED} Press again.` };
    const no = readsNot(c.email);
    if (no) return { status: 409, error: no };
    end(c, 'anew');
    const until = now() + HOUR;
    trail.act({ do: 'browser-let', who: c.email, card: c.id, host, until }, 'grant');
    c.let = { host, origin, at: now(), until, still, last: null };
    try {
      await c.browser.input({ type: 'let', at: origin });
    } catch (e) {
      end(c, 'failed');
      throw e;
    }
    changed(c);
    return { status: 200 };
  }

  /** What an agent asked for: { status, host, until, text, cut, picture } or { status, message }. may(): throws when it may not see this card; asked again at the end. */
  async function read(c, agent, may = () => {}) {
    may();
    if (!good(c) || !c.browser) return { status: 409, message: NOT_ON };
    const e = c.email,
      let_ = c.let,
      times = (lately.get(e) || []).filter((t) => t > now() - 60_000);
    if (times.length >= A_MINUTE)
      return {
        status: 429,
        message: `That’s ${A_MINUTE} readings within a minute, the most there are. Wait a minute.`,
      };
    if (c.reading) return { status: 409, message: 'Another agent is reading it just now. Try again in a moment.' };
    lately.set(e, [...times, now()]);
    trail.act({ do: 'browser-read', who: e, conn: agent.conn, card: c.id, host: let_.host });
    const n = ++count;
    let done;
    const got = new Promise((r) => (done = r)),
      timer = setTimeout(() => done('failed'), wait),
      words = [],
      picture = [];
    c.stopReading = () => done('moved');
    c.reading = (x) => {
      if (x.n !== n) return;
      if (x.kind === 'pictured') {
        if (picture.join('').length < PICTURE) picture.push(x.text);
        return;
      }
      if (WHY[x.why]) return done(x.why);
      if (x.host !== let_.host) return done('moved');
      words.push(x.text);
      const text = words.join('');
      if (!x.on || text.length >= WORDS) done({ text: text.slice(0, WORDS), cut: x.why === 'cut' });
    };
    try {
      await c.browser.input({ type: 'read', n });
      const is = await got;
      if (typeof is === 'string') return { status: 409, message: WHY[is] };
      if (c.let !== let_ || !good(c)) return { status: 409, message: WHY.moved };
      may();
      let_.last = { name: agent.name, at: now() };
      changed(c);
      const jpeg = Buffer.from(picture.join(''), 'base64');
      return {
        status: 200,
        host: let_.host,
        until: let_.until,
        ...is,
        picture:
          jpeg.length > 3 && jpeg[0] === 0xff && jpeg[1] === 0xd8 && picture.join('').length <= PICTURE ? jpeg : null,
      };
    } finally {
      clearTimeout(timer);
      c.reading = c.stopReading = null;
    }
  }

  return {
    set,
    /** The yeses of these cards that count now, for the list of what's allowed (allowed.js): { card, host, at, until }. */
    yeses: (cards) =>
      cards.filter(good).map((c) => ({ card: c.id, host: c.let.host, at: c.let.at, until: c.let.until })),
    end,
    read,
    /** The page is somewhere: another origin ends it, also when it comes back. */
    at: (c, url) => {
      if (c.let && originOf(url) !== c.let.origin) end(c, 'site');
    },
    /** What the card's desk shows: { host, until, last: { name, at } or null }, or null. */
    told: (c) => (good(c) ? { host: c.let.host, until: c.let.until, last: c.let.last } : null),
    tidy: (c) => {
      if (c.let && !good(c) && end(c, 'time')) changed(c);
    },
  };
}
