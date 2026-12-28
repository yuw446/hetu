// A heavy custom card that a computer of its owner's draws for the screen they look at it on (../client/CONTRACT.md, "Drawing for another screen"). The two
// talk with each other over the home network; this only introduces them, says who may, and ends it. What's on the card never passes here.
//
// - It's for one sign-in on one page of the desk, one card and one computer, and good for once. The desk asks again every few seconds whether it still
//   stands. Each time the sign-in and the card are looked at again, and only then the computer hears that it does. Without that word it ends there too.
// - No tool, no board and no program's pass begins one or reads one: the route takes a session (routes/api/outlets.js).
// - Addresses and fingerprints are in no log and not in the trail.
import crypto from 'node:crypto';
import { OWN } from '../../desk/custom/heavy.js';
import { fieldsAre } from '../../desk/custom/drawn-wire.js';
import { ClientTrouble } from '../system/clients.js';
import { NO_TRAIL } from '../system/trail.js';
import { leadsTo } from './lights.js';

const HOLD = 8000, // the longest an answer waits for news
  QUIET = 25_000, // without a word from the desk it's over
  LONGEST = 5 * 60_000, // until it's open, a question there included
  MOST_STARTS = 12, // of one person in ten minutes
  STARTS = 10 * 60_000;
const sha = (x) => crypto.createHash('sha256').update(x).digest('hex');
const no = (status, error) => ({ status, error });
const size = (s) => {
  const n = (v, lo, hi) => (Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : lo);
  return { w: Math.round(n(s?.w, 120, 1600)), h: Math.round(n(s?.h, 80, 1600)), scale: n(s?.scale, 1, 2) };
};

export function makeDrawn({
  clients,
  desk,
  made,
  by = () => null,
  trail = NO_TRAIL,
  now = Date.now,
  hold = HOLD,
  quiet = QUIET,
}) {
  const all = new Map(); // id → one that's asked for or open
  const starts = new Map(); // email → when

  /** The owner's computers that can draw now: [{ id, name }]. */
  const places = (email) => {
    const names = new Map(clients.computers(email).map((c) => [c.id, c.name]));
    return clients
      .list(email, 'card')
      .filter((o) => o.on && !o.id.startsWith('any/'))
      .map((o) => o.id.slice(0, o.id.indexOf('/')))
      .filter((pc) => names.has(pc))
      .map((pc) => ({ id: pc, name: names.get(pc) }));
  };

  /** Why this card stays on the screen it's looked at on, or '' and what it runs. The desk says the same before anyone presses (desk/custom/drawn-choice.js). */
  function may(email, card) {
    const its = (p) => p.id === card && p.app === 'made',
      boards = desk.look(email),
      b = boards.find((x) => x.layout.panes.some(its)),
      pane = b?.layout.panes.find(its),
      a = pane?.made && made.get(email, pane.made);
    if (!a) return { why: 'That card isn’t on a board any more.' };
    if (a.held || a.given || made.foreign(email, { p: pane, b }))
      return { why: 'It came from someone else, so it stays on this screen.' };
    if (desk.locks.kinds(email).has(card) || desk.locks.privates(email).has(card) || desk.locks.lives(email).has(card))
      return { why: 'It’s private, locked or shown live, so it stays on this screen.' };
    if (made.isShut(email, card)) return { why: 'Something private reaches it, so it stays on this screen.' };
    const { cards } = leadsTo(boards, [card]);
    if (boards.some((x) => x.layout.panes.some((p) => cards.has(p.id) && OWN.has(p.app))))
      return { why: 'Something of your own reaches it, like your things or files, so it stays on this screen.' };
    if ([...a.ports.in, ...a.ports.out].some((p) => p.type === 'video' || p.type === 'sound'))
      return { why: 'It works with video or sound, and those stay on this screen for now.' };
    return { why: '', made: pane.made, version: a.version };
  }

  const news = (c, change) => {
    Object.assign(c.is, change, { n: c.is.n + 1 });
    for (const go of c.waits.splice(0)) go();
  };
  function over(c, why = '') {
    if (c.is.state === 'over') return;
    const { line } = c;
    c.line = c.page = null;
    news(c, { state: 'over', why, line: null });
    clearTimeout(c.late);
    line?.close();
    trail.tell({ do: 'draw-ended', who: c.email, computer: c.pc });
    setTimeout(() => all.delete(c.id), quiet).unref(); // the desk may still ask how it ended
  }

  async function open(email, session, b) {
    const card = String(b?.card ?? ''),
      line = fieldsAre(b?.line, true);
    if (!line) return no(400, 'This browser can’t show a card that’s drawn elsewhere.');
    const pc = places(email).find((x) => x.id === b?.to);
    if (!pc) return no(409, 'That computer isn’t there just now, or drawing is switched off there.');
    const it = may(email, card);
    if (it.why) return no(409, it.why);
    const lately = (starts.get(email) || []).filter((t) => now() - t < STARTS);
    if (lately.length >= MOST_STARTS) return no(429, 'That was started many times just now. Wait a few minutes.');
    starts.set(email, [...lately, now()]);
    const page = await made.page(email, it.made, it.version);
    if (!page) return no(409, 'That card can’t be drawn there.');
    for (const c of all.values()) if (c.email === email) over(c, 'Another card is drawn there now.');
    const c = {
      id: crypto.randomBytes(12).toString('hex'),
      email,
      session,
      card,
      pc: pc.id,
      version: it.version,
      page,
      stamp: sha(page),
      is: { n: 0, state: 'opening', on: pc.name, line: null, why: '' },
      waits: [],
      line: null,
      seen: now(),
    };
    all.set(c.id, c);
    c.late = setTimeout(() => over(c, `It took too long to open on ${pc.name}.`), LONGEST);
    c.late.unref();
    // seat: which sign-in asks, so that “until midnight” there is for this one alone. The computer can't tell more from it.
    clients
      .live(
        email,
        `${pc.id}/card`,
        { page: c.stamp, seat: sha(`hetu draw v1\n${session}`), size: size(b.size), line },
        {
          engine: 'card',
          card,
          by: by(email, card),
          onAsks: () => news(c, { state: 'asks' }),
          onEvent: (e) => {
            if (e.kind !== 'line' || c.is.line || c.is.state === 'over') return;
            let theirs = null;
            try {
              theirs = fieldsAre(JSON.parse(e.text), false);
            } catch {}
            if (!theirs) return over(c, `${pc.name} said something that Hetu didn’t understand.`);
            news(c, { state: 'on', line: theirs });
          },
          onEnd: (message) => over(c, message || `${pc.name} stopped drawing it.`),
        },
      )
      .then(
        (l) => {
          if (c.is.state === 'over') return l.close();
          clearTimeout(c.late);
          c.line = l;
          trail.tell({ do: 'draw-began', who: email, computer: pc.id });
        },
        (e) => over(c, e instanceof ClientTrouble ? e.message : 'That didn’t work. Try again.'),
      );
    return { status: 200, id: c.id, ...c.is };
  }

  /** The desk asks whether it still stands, and waits a little for news. n: what it knows already. */
  async function stands(c, n) {
    c.seen = now();
    const it = may(c.email, c.card);
    if (it.why || it.version !== c.version) over(c, it.why || 'The card’s code changed.');
    c.line?.do({ type: 'stands' });
    if (c.is.n === n && c.is.state !== 'over')
      await new Promise((go) => {
        const end = setTimeout(go, hold);
        c.waits.push(() => {
          clearTimeout(end);
          go();
        });
      });
    const { line, ...is } = c.is;
    return { status: 200, id: c.id, ...is, ...(line ? { line } : {}) };
  }

  /** { do: 'open', card, to, line, size }, { do: 'stands', id, n } or { do: 'end', id }. session: which sign-in asks. */
  async function act(email, session, b) {
    if (b?.do === 'open') return open(email, session, b);
    const c = all.get(String(b?.id ?? ''));
    if (!c || c.email !== email || c.session !== session) return no(404, 'That’s over.');
    if (b.do === 'stands') return stands(c, b.n);
    if (b.do === 'end') {
      over(c);
      return { status: 200 };
    }
    return no(400, 'That isn’t something this does.');
  }

  /** The page of the card for the computer that was asked to draw it, once. */
  function pageFor(row, stamp) {
    const c = [...all.values()].find((x) => x.page && x.pc === row.id && x.email === row.email && x.stamp === stamp);
    if (!c || may(c.email, c.card).version !== c.version) return null;
    const { page } = c;
    c.page = null;
    return page;
  }

  function tidy() {
    for (const c of all.values()) if (now() - c.seen > quiet) over(c, 'This screen was gone for a while.');
  }
  const timer = setInterval(tidy, Math.min(quiet, 5000));
  timer.unref();
  return {
    places,
    may: (email, card) => may(email, card).why,
    act,
    pageFor,
    tidy,
    /** Someone signed out, was cut off, or stopped everything: whatever that sign-in, or all of theirs, has open. */
    ends(email, session = null, why = '') {
      for (const c of all.values()) if (c.email === email && (!session || c.session === session)) over(c, why);
    },
    close() {
      clearInterval(timer);
      for (const c of all.values()) over(c);
    },
  };
}
