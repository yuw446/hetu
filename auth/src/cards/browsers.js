// Browser cards: a real web page on a board. The browser itself runs on the person's own computer, never on this server:
// a provider reaches it, and this passes pictures of the page one way and what they press the other. Without a provider
// the web page in a frame is all there is (pages.js).
//
// provider (client-browser.js): { most: how many it has at once, where(email): what the computer is called, or null when none is there;
//   open(email, { card, onFrame(jpeg in base64), onEvent(event), onAsks() }): a browser, with an empty profile of its own. onAsks: someone has to
//     say yes at that computer first. What an error says is for the card if it's a ClientTrouble:
//     { go(to), input(event), size(w, h, scale), look(on): whether anyone sees it, close() } }
// go takes an address, or back, forward, reload or stop. Events: { kind: 'at', text: the address }, { kind: 'title', text },
// { kind: 'loading', on }, { kind: 'field', on: there's one to type in }, { kind: 'blocked', host, why: 'private', 'port', 'here' or 'not found' },
// { kind: 'ask', … } and { kind: 'asked', n } (asked.js), { kind: 'said', why }, { kind: 'copied', n, text },
// { kind: 'taken', n, host, text, on: more follows, why: 'cut' when that isn't all } and { kind: 'closed', text }.
// The provider's side decides what is refused, since it is the one inside their network; this only says so on the card.
import { addressOf } from '../../desk/cards/browser-rules.js';
import { ClientTrouble } from '../system/clients.js';
import { makeReads } from './browser-reads.js';
import { makeTaken } from './browser-taken.js';
import { NO_TRAIL } from '../system/trail.js';
import { SAID, answerOf, askOf } from './asked.js';

export const MOST = 3; // browsers one person has open at once
const IDLE = 10 * 60_000; // nobody has looked at it for this long: it closes
const STREAM = 10 * 60_000; // then the page asks again, so a sign-in that ended ends this too
const FRAME = 100; // at least this long between two pictures
const MAX_FRAME = 4 * 1024 * 1024,
  MAX_EVENTS = 60;
const KEYS = new Set([
  'Enter',
  'Tab',
  'Escape',
  'Backspace',
  'Delete',
  'ArrowUp',
  'ArrowDown',
  'ArrowLeft',
  'ArrowRight',
  'PageUp',
  'PageDown',
  'Home',
  'End',
]);
const between = (v, lo, hi) => (Number.isFinite(v) ? Math.max(lo, Math.min(hi, Math.round(v))) : lo);

/** One thing they did to the page, made safe, or null. */
export function inputOf(e, { w, h }) {
  const x = between(e?.x, 0, w - 1),
    y = between(e?.y, 0, h - 1);
  if (e?.type === 'press')
    return {
      type: 'press',
      x,
      y,
      x2: between(e.x2 ?? e.x, 0, w - 1),
      y2: between(e.y2 ?? e.y, 0, h - 1),
      count: between(e.count ?? 1, 1, 3),
    };
  if (e?.type === 'move' || e?.type === 'right') return { type: e.type, x, y };
  if (e?.type === 'copy' && Number.isSafeInteger(e.n) && e.n > 0) return { type: 'copy', n: e.n };
  if (e?.type === 'scroll')
    return { type: 'scroll', x, y, dx: between(e.dx ?? 0, -5000, 5000), dy: between(e.dy ?? 0, -5000, 5000) };
  if (e?.type === 'text' && typeof e.text === 'string' && e.text)
    return { type: 'text', text: e.text.slice(0, 20_000) };
  if (e?.type === 'key' && KEYS.has(e.key)) return { type: 'key', key: e.key, mods: between(e.mods ?? 0, 0, 15) };
  if (e?.type === 'answer') return answerOf(e);
  return e?.type === 'all' ? { type: 'all' } : null;
}

const hostOf = (url) => {
  try {
    return new URL(url).hostname.replace(/^\[|\]$/g, '');
  } catch {
    return '';
  }
};
/** What a device signed for one opening in travel mode, as it is: the computer checks it. */
const signedBy = (t) =>
  typeof t?.said === 'string' && typeof t.sig === 'string' && t.said.length < 4000 && t.sig.length < 200
    ? { said: t.said, sig: t.sig }
    : null;
const AWAY = { status: 409, error: 'The page is open on another device.' };

/** onTaken(email): the first words were taken from a page, or newer ones, so the cards they reach count as holding them (private.js). */
export function makeBrowsers({
  provider = null,
  trail = NO_TRAIL,
  now = Date.now,
  idle = IDLE,
  stream = STREAM,
  onTaken = () => {},
} = {}) {
  const most = provider?.most || MOST;
  const cards = new Map(); // `${email} ${card}` → what's open for it, or who is looking at it
  const where = (email) => provider?.where(email) || null;
  const blank = () => ({
    state: 'off',
    url: '',
    title: '',
    loading: false,
    note: '',
    asks: false,
    field: false,
    ask: null,
  });

  function cardOf(email, id) {
    const key = `${email} ${id}`;
    if (!cards.has(key))
      cards.set(key, {
        key,
        id,
        email,
        is: blank(),
        browser: null,
        turn: 0,
        by: '',
        still: null, // whether whoever opened it is still signed in
        out: false, // its card is out of sight there
        looks: true, // what its browser was told of that
        said: '',
        copies: 0, // the number of the copy that was asked for
        size: { w: 1024, h: 640, scale: 1 },
        wants: '',
        frame: '',
        frames: 0,
        watching: new Set(),
        seen: now(),
      });
    return cards.get(key);
  }
  // Only the page of the desk that opened it sees it, and not every device its owner is signed in on.
  const theirs = (c, by) => c.is.state === 'off' || c.by === by;
  // travels: the computer that wants a signature in place of a yes there.
  const told = (c, by, travels = provider?.travels?.(c.email)) => ({
    ...(travels ? { travels } : {}),
    ...(theirs(c, by) ? c.is : { ...blank(), state: 'away' }),
    on: where(c.email),
    taken: taken.told(c.email, c.id),
    let: theirs(c, by) ? reads.told(c) : null, // whether agents may read the page now
  });
  const taken = makeTaken({ hostOf, now, changed: (c) => (onTaken(c.email), tell(c, {})) });
  const reads = makeReads({
    trail,
    now,
    changed: (c) => tell(c, {}),
    readsNot: (email) => provider?.readsNot?.(email) ?? '',
  });
  function tell(c, change) {
    Object.assign(c.is, change);
    for (const w of c.watching) w.say(told(c, w.by));
  }
  /** Its browser makes no pictures while nobody sees them. */
  function lookers(c) {
    const on = !c.out && [...c.watching].some((w) => theirs(c, w.by));
    if (!c.browser?.look || on === c.looks) return;
    c.looks = on;
    Promise.resolve(c.browser.look(on)).catch(() => {});
  }
  function shut(c, note = '') {
    c.turn++;
    c.looks = true;
    c.said = '';
    reads.end(c, 'closed');
    const b = c.browser;
    c.browser = null;
    c.frame = '';
    tell(c, { ...blank(), url: c.is.url, note });
    if (b) Promise.resolve(b.close()).catch(() => {});
  }
  /** What was said about the page is over: they did something else. */
  function quiet(c) {
    c.said = '';
    tell(c, { note: '' });
  }
  const REFUSED = {
    private: (h) => `${h} is on a private network, so it stays closed.`,
    port: (h) => `${h} uses an unusual port, so it stays closed.`,
    here: () => 'Hetu and the apps it signs you in to stay closed here.',
  };

  async function start(c) {
    const turn = ++c.turn,
      mine = () => c.turn === turn;
    tell(c, { state: 'starting', note: '' });
    let b;
    try {
      b = await provider.open(c.email, {
        card: c.id,
        proof: c.proof,
        onAsks: () => {
          if (mine()) tell(c, { asks: true });
        },
        onFrame: (jpeg) => {
          if (mine() && typeof jpeg === 'string' && jpeg.length < MAX_FRAME) {
            c.frame = jpeg;
            c.frames++;
            for (const w of c.watching) w.show();
          }
        },
        onEvent: (e) => {
          if (!mine()) return;
          if (e.kind === 'at') {
            reads.at(c, e.text);
            if (/^https?:/.test(e.text))
              tell(c, { url: String(e.text).slice(0, 2000), title: '', field: false, ask: null });
          } else if (e.kind === 'title') tell(c, { title: String(e.text).slice(0, 200) });
          else if (e.kind === 'field') {
            if (c.is.field !== !!e.on) tell(c, { field: !!e.on });
          } else if (e.kind === 'loading') tell(c, { loading: !!e.on });
          else if (e.kind === 'ask') tell(c, { ask: askOf(e) });
          else if (e.kind === 'asked') {
            if (c.is.ask?.n === e.n) tell(c, { ask: null });
          } else if (e.kind === 'said') {
            if (SAID[e.why] && c.said !== e.why) tell(c, { note: SAID[(c.said = e.why)] });
          }
          // What they copied goes to the page of the desk that asked, once, and isn't kept.
          else if (e.kind === 'copied') {
            if (!e.n || e.n !== c.copies) return;
            c.copies = 0;
            for (const w of c.watching) if (w.by === c.by) w.copied({ n: e.n, text: e.text });
          } else if (e.kind === 'taken') c.taking?.(e);
          // Only the page itself: what a page tried to load for its own ends is nothing they can act on.
          else if (['read', 'pictured'].includes(e.kind)) c.reading?.(e);
          else if (e.kind === 'blocked') {
            if (e.host && e.host === hostOf(c.wants))
              tell(c, { note: (REFUSED[e.why] || ((h) => `There’s no site at ${h}. Check the address.`))(e.host) });
          } else if (e.kind === 'closed')
            shut(c, String(e.text || '').slice(0, 300) || 'The browser closed. Open the page again.');
        },
      });
    } catch (e) {
      if (e instanceof ClientTrouble) {
        if (mine()) shut(c, e.message);
        return;
      }
      console.error('browser', String(e?.message || e).slice(0, 300));
      if (mine()) shut(c, `The browser didn’t start on ${where(c.email) || 'your computer'}. Try again.`);
      return;
    }
    if (!mine()) {
      Promise.resolve(b.close()).catch(() => {});
      return;
    } // closed while it was starting
    c.browser = b;
    const s = c.size;
    try {
      await b.size(s.w, s.h, s.scale);
      if (mine()) {
        tell(c, { state: 'on', asks: false });
        await b.go(c.wants);
        lookers(c);
      }
    } catch {
      if (mine()) shut(c, 'The browser stopped answering. Open the page again.');
    }
  }

  /** Something from the card: { do: 'open', url }, 'go' (to), 'input' (events), 'size' (w, h, scale), 'look' (on: its card is in
   *  sight), 'take' (to see here what another device opened), 'let' (on: agents may read the site at host for an hour), 'pick' (its words and picture, for the card's outlets; host: the site that was on the card at the
   *  press) or 'close' (card: 'gone' when the card went too). by: which page of the desk it comes from, as that
   *  page says itself: it keeps devices apart, and keeps out nobody who is signed in as this person.
   *  still(): whether the sign-in it comes with still counts. The page closes when it doesn't. */
  async function act(email, id, b, still = null) {
    try {
      return await done(email, id, b, still);
    } catch (e) {
      console.error('browser', String(e?.message || e).slice(0, 300));
      return { status: 503, error: 'That didn’t get through. Try again.' };
    }
  }
  async function done(email, id, b, still) {
    const by = String(b?.by || '').slice(0, 64);
    if (b?.do === 'close') {
      const c = cards.get(`${email} ${id}`);
      if (c) {
        shut(c);
        tidy();
      }
      if (b.card === 'gone') taken.drop(email, id);
      return { status: 200 };
    }
    if (!where(email)) return { status: 409, error: 'The computer with your browser isn’t there just now.' };
    if (b?.do === 'open') {
      const url = addressOf(b.url);
      if (!url) return { status: 400, error: 'That isn’t a web address.' };
      const c = cardOf(email, id);
      if (
        c.is.state === 'off' &&
        [...cards.values()].filter((x) => x.email === email && x.is.state !== 'off').length >= most
      )
        return {
          status: 409,
          error:
            most === 1
              ? 'Another card has a page open in that browser. Close it first.'
              : `${most} browsers are open already. Close one first.`,
        };
      if (!theirs(c, by)) return AWAY;
      c.by = by;
      c.still = still;
      c.wants = url;
      if (c.is.state === 'off') c.proof = signedBy(b.travel);
      c.seen = now();
      if (c.is.state === 'off') start(c);
      else {
        quiet(c);
        if (c.browser) await c.browser.go(url);
      }
      return { status: 200 };
    }
    const c = cards.get(`${email} ${id}`);
    if (b?.do === 'take') {
      if (!c || c.is.state === 'off') return { status: 409, error: 'The page isn’t open any more. Open it again.' };
      if (c.by !== by && c.proof) {
        // It was opened for one device, by a key only that one has. A copied sign-in must not get it this way.
        shut(c, 'It was opened while traveling, for one device alone. Open it again here.');
        return { status: 200 };
      }
      if (c.by !== by) {
        reads.end(c, 'device');
        c.browser?.taken?.();
      }
      Object.assign(c, { by, still, out: false });
      tell(c, {});
      for (const w of c.watching) w.show();
      lookers(c);
      return { status: 200 };
    }
    if (c && !theirs(c, by)) return AWAY;
    if (b?.do === 'size') {
      const s = { w: between(b.w, 240, 1920), h: between(b.h, 160, 1400), scale: b.scale >= 1.5 ? 2 : 1 };
      const at = c || cardOf(email, id);
      at.size = s;
      await at.browser?.size(s.w, s.h, s.scale);
      return { status: 200 };
    }
    if (b?.do === 'look') {
      if (c) {
        c.out = b.on === false;
        lookers(c);
      }
      return { status: 200 };
    }
    if (!c?.browser) return { status: 409, error: 'The page isn’t open any more. Open it again.' };
    if (b?.do === 'go' && ['back', 'forward', 'reload', 'stop'].includes(b.to)) {
      quiet(c);
      await c.browser.go(b.to);
      return { status: 200 };
    }
    if (b?.do === 'let' && b.on === true && c.proof)
      return {
        status: 409,
        error: 'An AI can read a page there only after a yes at that computer, not in travel mode.',
      };
    if (b?.do === 'let') return reads.set(c, b.host, b.on === true, still);
    if (b?.do === 'pick') return taken.take(c, b.host, still);
    if (b?.do === 'input' && Array.isArray(b.events)) {
      const events = b.events
        .slice(0, MAX_EVENTS)
        .map((e) => inputOf(e, c.size))
        .filter(Boolean);
      c.copies = events.findLast((e) => e.type === 'copy')?.n || c.copies;
      const answer = events.find((e) => e.type === 'answer');
      if (answer && c.is.ask?.n === answer.n) tell(c, { ask: null });
      if (c.said && events.some((e) => !['scroll', 'move', 'copy'].includes(e.type))) quiet(c);
      // One batch after another, in the order they did them.
      const before = c.busy,
        browser = c.browser;
      c.busy = (async () => {
        await before?.catch(() => {});
        for (const e of events) await browser.input(e);
      })();
      await c.busy;
      return { status: 200 };
    }
    return { status: 400, error: 'That isn’t something a Browser card does.' };
  }

  /** Send a card's page to someone looking at it, as server-sent events: how it is, and each new picture. */
  function watch(email, id, res, by = '', still = null) {
    const c = cardOf(email, id);
    // X-Accel-Buffering: nginx passes each event on as it comes.
    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Accel-Buffering': 'no',
      'X-Content-Type-Options': 'nosniff',
    });
    let full = false,
      last = 0,
      sent = 0,
      timer = null;
    const w = {
      by: String(by).slice(0, 64),
      still,
      end: () => res.end(),
      say: (is) => res.write(`data: ${JSON.stringify(is)}\n\n`),
      copied: (x) => res.write(`event: copied\ndata: ${JSON.stringify(x)}\n\n`),
      /** The newest picture, once the one before is out: a slow line misses some and never falls behind. */
      show: () => {
        if (full || timer || !c.frame || c.frames === sent || !theirs(c, w.by)) return; // counted, not compared: a page opened again can look just as it did
        const rest = FRAME - (Date.now() - last);
        if (rest > 0) {
          timer = setTimeout(() => {
            timer = null;
            w.show();
          }, rest);
          return;
        }
        last = Date.now();
        sent = c.frames;
        full = !res.write(`event: frame\ndata: ${c.frame}\n\n`);
      },
    };
    res.on('drain', () => {
      full = false;
      w.show();
    });
    const alive = setInterval(() => res.write(': still here\n\n'), 25_000),
      end = setTimeout(() => res.end(), stream);
    alive.unref();
    end.unref();
    res.on('close', () => {
      clearInterval(alive);
      clearTimeout(end);
      clearTimeout(timer);
      c.watching.delete(w);
      c.seen = now();
      lookers(c);
      tidy();
    });
    c.watching.add(w);
    if (theirs(c, w.by)) c.out = false; // it says so if it isn't
    w.say(told(c, w.by));
    w.show();
    lookers(c);
  }

  /** Close what was opened with a sign-in that has ended, and stop showing pages to one. */
  function look() {
    taken.tidy();
    for (const c of cards.values()) {
      if (c.is.state !== 'off' && c.still && !c.still()) shut(c);
      reads.tidy(c);
      for (const w of c.watching) if (w.still && !w.still()) w.end();
    }
  }
  /** Close all of this person's. Answers how many there were. */
  function shutAll(email) {
    const open = [...cards.values()].filter((c) => c.email === email && c.is.state !== 'off');
    taken.dropAll(email);
    for (const c of open) shut(c, 'You stopped everything, so the page was closed.');
    return open.length;
  }
  /** Close what nobody looks at any more. */
  function tidy() {
    look();
    for (const c of cards.values()) {
      if (c.watching.size) continue;
      if (c.is.state !== 'off' && now() - c.seen >= idle) shut(c);
      if (c.is.state === 'off') cards.delete(c.key);
    }
  }
  const timer = setInterval(tidy, Math.min(idle, 30_000));
  timer.unref();
  return {
    where,
    act,
    watch,
    tidy,
    look,
    shutAll,
    taken,
    /** What an agent gets of a card's page: browser-reads.js. agent: { conn, name }. */
    read: (email, id, agent, may) => reads.read(cards.get(`${email} ${id}`), agent, may),
    /** For the list of what's allowed: the cards whose page agents may read, and ending that for one. */
    yeses: (email) => reads.yeses([...cards.values()].filter((c) => c.email === email)),
    async takeBack(email, id) {
      const c = cards.get(`${email} ${id}`);
      return c ? reads.set(c, '', false) : { status: 200 };
    },
    /** Stop everything (halt.js). Pausing one agent leaves the pages open: they're a person's. */
    allOver: shutAll,
    stopFor: () => 0,
    close: () => {
      clearInterval(timer);
      for (const c of cards.values()) shut(c);
      cards.clear();
    },
    open: () => [...cards.values()].filter((c) => c.is.state !== 'off').length,
  };
}
