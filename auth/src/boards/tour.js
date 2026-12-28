// An agent shows Fran around their boards, through Hetu's MCP (board_show, ../../src/boards.js): it moves the view of the desk
// they have open, and they watch. desk/agents/tour.js does the moving. Everything here is in memory: a restart ends a tour.
//
// It starts only when they press Allow on the desk, for that one tour, and only the page they pressed it on moves. A tour has
// an id that only the agent that asked knows, so their yes to one conversation isn't a yes to another. An agent can move the view
// and nothing else, and learns only whether it arrived: not where they look, or what they do.
//
// An open page already asks every few seconds what changed; that's how it hears that an agent asks. Once allowed, that page
// keeps one request waiting here (next), which is answered when there's a step or after 25 seconds. So a desk nobody guides sends
// no more requests than before, and a tour about one for each step.
import crypto from 'node:crypto';
import { NO_TRAIL } from '../system/trail.js';
import { No, pointedAt, words } from './pointed.js';

const MINUTE = 60_000;
export const LIMITS = {
  hold: 25_000,
  answer: 35_000,
  open: 12_000,
  asked: 2 * MINUTE,
  idle: 10 * MINUTE,
  silent: 45_000,
  quiet: MINUTE,
};
const PAGE = /^[a-z0-9]{8,40}$/,
  MAX_STEPS = 5;

/** What the agent hears about a step, by what the page said. */
const SAYS = {
  shown: 'It’s in view.',
  taken:
    'Fran took over the view, so the tour is paused. Don’t press on: the next board_show with this tour waits until Fran presses Go on.',
  busy: 'Fran is in the middle of something there (typing, dragging, or a card fills the window), so the view didn’t move. Try again a little later.',
  hidden:
    'Fran isn’t looking at that page just now (another tab or window is in front), so nothing moved. Try again later.',
  stayed: 'Fran chose to stay on the board that’s open, where something is running or half written. Show that later.',
  gone: 'The page couldn’t find that card. board_get shows what’s there now.',
};
/** Why a tour is over, for the agent that still has its id. */
const OVER = {
  no: 'Fran said not now. Go on without showing it, and don’t ask again unless Fran wants it.',
  stop: 'Fran stopped the tour. Go on without showing it, and don’t ask again unless Fran wants it.',
  closed:
    'The page Fran allowed was closed or loaded again, so the tour is over. Leave out tour to ask again, if it’s still worth showing.',
  idle: 'The tour ended because nothing was shown for a while. Leave out tour to ask again.',
  unasked: 'Fran didn’t answer, so the question went away. Go on without showing it.',
  paused: 'Fran paused this AI’s access to Hetu, so the tour is over. Go on without it.',
  done: 'That tour is over.',
};

export function makeTour({ desk, trail = NO_TRAIL, told = () => {}, now = Date.now, limits = {} }) {
  const L = { ...LIMITS, ...limits };
  const people = new Map(); // email → { seenAt, quietUntil, tour, last, bells }
  const of = (email) => {
    const e = String(email).toLowerCase();
    if (!people.has(e))
      people.set(e, { email: e, seenAt: -Infinity, quietUntil: 0, tour: null, last: null, bells: new Set() });
    const P = people.get(e),
      t = P.tour;
    if (t?.state === 'asked' && now() - t.usedAt > L.asked) end(P, 'unasked');
    else if (t && t.state !== 'asked' && now() - t.usedAt > L.idle) end(P, 'idle');
    else if (t && t.state !== 'asked' && !t.held && now() - t.heardAt > L.silent) end(P, 'closed');
    return P;
  };
  const ring = (P) => {
    for (const go of [...P.bells]) go();
    told(P.email);
  };
  function end(P, why) {
    P.last = { id: P.tour.id, why };
    P.tour = null;
    ring(P);
  }
  /** Wait until something is so, or the time is up. Answers whether it is. */
  async function until(P, so, ms) {
    const by = Date.now() + ms;
    while (!so()) {
      const left = by - Date.now();
      if (left <= 0) return false;
      await new Promise((done) => {
        const go = () => {
            clearTimeout(timer);
            P.bells.delete(go);
            done();
          },
          timer = setTimeout(go, left);
        P.bells.add(go);
      });
    }
    return true;
  }

  // ---------- the agent's side ----------
  /** An answer to whether it may guide, for the trail. */
  const answered = (t, said, email) => ({
    do: 'answer',
    trace: t.from?.trace,
    parent: t.from?.id,
    about: ['tour'],
    by: 'person',
    who: String(email).toLowerCase(),
    said,
    asked: t.askedAt,
    ...(t.shown ? { shown: t.shown } : {}),
    answered: now(),
  });
  async function show(email, a, from) {
    const P = of(email),
      id = a.tour === undefined || a.tour === null || a.tour === '' ? null : String(a.tour);
    if (id && P.tour?.id !== id) return { state: 'over', next: OVER[P.last?.id === id ? P.last.why : 'done'] };
    if (a.end === true) {
      if (!id) throw new No('end needs the tour’s id.');
      end(P, 'done');
      return { state: 'over', next: 'The tour is over, and Fran can go back to where the view was before it.' };
    }
    const step = { ...pointedAt(desk, email, a), caption: words(a.caption, 200) };
    let t = P.tour;
    if (!id) {
      if (t)
        throw new No(
          'A tour is asked for or going on already. If it’s yours, pass its tour id. If not, wait until it’s over.',
        );
      const about = words(a.about, 60);
      if (!about)
        throw new No(
          'about is needed to begin: a few words on what you want to show, so Fran knows who’s asking and why.',
        );
      if (now() < P.quietUntil) throw new No('Fran just ended a tour or said not now. Go on without showing it.');
      if (now() - P.seenAt > L.open)
        return {
          state: 'nowhere',
          next: 'Fran’s desk isn’t open and in view anywhere (or a card fills its window). Say that you can show it if Fran opens hetu.home.test, and go on.',
        };
      t = P.tour = {
        id: `t-${crypto.randomBytes(12).toString('hex')}`,
        about,
        state: 'asked',
        from,
        askedAt: now(),
        shown: null,
        page: null,
        usedAt: now(),
        heardAt: now(),
        held: null,
        steps: [],
        n: 0,
      };
      told(P.email);
    }
    t.usedAt = now();
    const over = () => P.tour !== t,
      ended = () => ({ state: 'over', next: OVER[P.last?.id === t.id ? P.last.why : 'done'] });
    const by = Date.now() + L.answer;
    await until(P, () => over() || t.state === 'on', L.hold);
    if (over()) return ended();
    if (t.state === 'asked')
      return {
        tour: t.id,
        state: 'waiting',
        next: 'Fran’s desk is asking whether you may guide the view. Call board_show again with this tour to go on once Fran has pressed Allow, or go on without it.',
      };
    if (t.state === 'paused')
      return {
        tour: t.id,
        state: 'paused',
        next: 'Fran has the view now. Call again with this tour later, or go on without showing it.',
      };
    if (t.steps.length >= MAX_STEPS)
      throw new No('Show one thing at a time: wait for each answer before the next call.');
    const mine = { n: ++t.n, ...step, said: null };
    t.steps.push(mine);
    ring(P);
    await until(P, () => over() || mine.said, by - Date.now());
    t.steps = t.steps.filter((s) => s !== mine);
    if (over()) return ended();
    t.usedAt = now();
    if (!mine.said)
      return {
        tour: t.id,
        state: t.state === 'paused' ? 'paused' : 'waiting',
        next:
          t.state === 'paused'
            ? SAYS.taken
            : 'The desk hasn’t answered yet, so this may not have been shown. Try again once, or go on.',
      };
    return { tour: t.id, state: mine.said, next: SAYS[mine.said] };
  }
  /** board_show, as this person. Answers { status, ...result } or { status, message }. */
  async function tool(email, args, from = null) {
    try {
      return { status: 200, ...(await show(email, args && typeof args === 'object' ? args : {}, from)) };
    } catch (e) {
      if (e instanceof No) return { status: 400, message: e.message };
      throw e;
    }
  }

  // ---------- the desk's side ----------
  /** A page in view asks what changed: what an agent asks of them now, if anything. */
  function heard(email) {
    const P = of(email);
    P.seenAt = now();
    if (P.tour?.state === 'asked') P.tour.shown ??= now();
    return P.tour?.state === 'asked' ? { id: P.tour.id, about: P.tour.about } : null;
  }
  const mineOf = (email, b) => {
    const P = of(email),
      t = P.tour;
    return { P, t: t && t.id === b?.tour && t.page === b?.page ? t : null };
  };
  /** They pressed something: allow, no, pause, go or stop; or their page is going (closed). */
  function press(email, b) {
    const P = of(email),
      what = b?.what;
    if (!PAGE.test(String(b?.page))) return { status: 400, error: 'Which page?' };
    if (what === 'allow' || what === 'no') {
      const t = P.tour;
      if (t?.state !== 'asked' || t.id !== b.tour) return { status: 409, error: 'That question has passed.' };
      try {
        trail[what === 'no' ? 'tell' : 'act'](answered(t, what === 'no' ? 'no' : 'yes', email));
      } catch (err) {
        if (err.unwritten) return { status: 503, error: err.message };
        throw err;
      }
      if (what === 'no') {
        P.quietUntil = now() + L.quiet;
        end(P, 'no');
      } else {
        Object.assign(t, { state: 'on', page: b.page, heardAt: now(), usedAt: now() });
        ring(P);
      }
      return { status: 200 };
    }
    const { t } = mineOf(email, b);
    if (!t) return { status: 409, error: 'That tour is over.' };
    if (what === 'pause' || what === 'go') {
      t.state = what === 'go' ? 'on' : 'paused';
      t.heardAt = now();
      ring(P);
    } else if (what === 'stop' || what === 'closed') {
      if (what === 'stop') P.quietUntil = now() + L.quiet;
      end(P, what);
    } else return { status: 400, error: 'That isn’t something to press.' };
    return { status: 200 };
  }
  /** The page they allowed asks for the next step, saying how the last one went (done: { n, said }). Waits for one. */
  async function next(email, b) {
    const { P, t } = mineOf(email, b);
    if (!t) return { status: 200, over: true };
    t.heardAt = now();
    const last = b.done && t.steps.find((s) => s.n === b.done.n);
    if (last && Object.hasOwn(SAYS, b.done.said)) {
      last.said = b.done.said;
      t.steps = t.steps.filter((s) => s !== last);
    }
    const turn = (t.held = {});
    ring(P);
    await until(P, () => P.tour !== t || t.held !== turn || (t.state === 'on' && t.steps.length), L.hold);
    if (P.tour !== t) return { status: 200, over: true };
    if (t.held !== turn) return { status: 200 }; // the page asked again since
    t.held = null;
    t.heardAt = now();
    // Asking means it isn't on its way anywhere, so a step it was given before, and never answered, is given again.
    const s = t.state === 'on' && t.steps[0];
    return {
      status: 200,
      ...(s ? { step: { n: s.n, board: s.board, cards: s.cards, near: s.near, caption: s.caption } } : {}),
    };
  }

  /** The connection whose wish to guide the view waits for a yes (live.js): [{ conn }]. */
  const waiting = (email) => {
    const t = people.has(String(email).toLowerCase()) && of(email).tour;
    return t?.state === 'asked' && t.from?.conn ? [{ conn: t.from.conn }] : [];
  };

  /** That connection was paused: its tour, asked for or going on, is over. */
  const stopFor = (email, conn) => {
    const P = people.has(String(email).toLowerCase()) && of(email);
    if (P?.tour?.from?.conn === conn) end(P, 'paused');
  };

  return { tool, heard, press, next, waiting, stopFor };
}
