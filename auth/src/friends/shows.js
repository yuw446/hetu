// Showing cards of a board to friends while their owner uses them. A friend follows what the owner sees, or tries a copy of their own (page.js, follow.js).
//   - Only the owner starts it, adds a card or a person, or makes it longer, each time with a fresh check bound to what the window showed ('show', people/check.js). Taking away and
//     stopping never ask. No tool of an agent's reaches any of this.
//   - What goes out is put together by the same rules as a website's (cards/site-board.js), for the kinds in kinds.js, and what follows live is made anew by filter.js.
//   - A card keeps the version it had when it was ticked. Newer code waits until the owner updates what friends see.
//   - All cords that lead to a card count, on every board, and each save of a board is looked at, however soon the next one comes. When a card that isn't shown leads to it,
//     all it says stays here until the owner updates it, unless they ticked just that. Another one since, and it's held back again. A card that's marked as sensitive, or that private data reached, leaves at once.
//   - Nothing here is written to the database: a restart of Hetu ends it. The log has when it began and ended and who came, never a link, a code or what was on a card.
//   - Friends get in at an address of its own (FRIENDS_HOST), where Hetu's sign-in counts for nothing, with the link in their email and a code sent to the same address, or by a key in a link (door.js).
//     The key is off until the owner ticks it, which takes the same check, and taking it back ends it for everyone who came by it.
import crypto from 'node:crypto';
import { endsOf, limitsOf } from '../../desk/cards/number-rules.js';
import { portsOf } from '../../desk/cords/patch.js';
import { No } from '../site/text.js';
import { unread } from '../boards/unread.js';
import { oneAddress } from '../people/mail.js';
import { makeDoor } from './door.js';
import { MAX_PEOPLE, bad, low, makeOffering } from './offering.js';
import { makeHands } from './hands.js';
import { makeStreams } from './streams.js';
import { makeWatching } from './watching.js';
import { makePointing } from './pointing.js';
import { makeWriting } from './writing.js';
import { makeSaying } from './saying.js';
import { makeTogether, portsFor } from './together.js';
import { makeDoing } from './doing.js';
import { CAN, LIMITS } from './may.js';
import { makeEnding } from './ending.js';
import { makeChecking } from './checking.js';
import { MOST_FILES, makeResults } from './results.js';
import { isResult } from './kinds.js';

const MINUTE = 60_000,
  HOUR = 60 * MINUTE;
export const MAX_PAGES = 6 << 20; // the cards' own pages together: they stay in memory
const HERE = 12_000, // without a word from the owner's page for this long, they aren't here
  PREVIEW = 15 * MINUTE;
/** boards: the rules of site-board.js. send(email, subject, text): one email, answers '' or why not. may(email): whether they're an owner. works(email): the cards AIs are at. origin: where friends open it. shown(email): a show began or ended.
 *  last: what things were called the last time (last-time.js). stays: this one holds a board that stays shared, and what that needs (stays.js). */
export function makeShows({
  desk,
  made,
  boards,
  looks = null,
  wishes = null,
  writing = makeWriting({ boards }),
  newNote = null,
  binNote,
  levels = null,
  last = null,
  origin,
  send,
  may,
  works,
  shown = () => {},
  now = Date.now,
  stays = null,
  results = makeResults({}),
}) {
  const shows = new Map(); // email → the one board they show
  const pointing = makePointing({ looks, wishes, latest: (s) => shows.get(s.email) || s }),
    hands = makeHands({ shows, writing, works, now }),
    door = makeDoor({
      ...{ shows, send, origin, now, less, stays },
      gone: (s, who) => {
        pointing.gone(s, who);
        writing.gone(s, who);
      },
    });
  const ALL = { use: true, notes: true, change: true, add: true },
    LOOK = { use: false, notes: false, change: false, add: false };
  /** What this friend may do on the board now (agents/board-people.js). Their address is proven: the code went there. Whoever came by the key has none, and only watches. */
  const mayOf = (s, who) =>
    !s.people.has(who) ? LOOK : levels ? levels.ofPerson(s.email, s.board, { address: who }) : ALL;
  const together = makeTogether({ desk, titleOf: (e, p) => writing.titleOf(e, p) }),
    doing = makeDoing({
      ...{ desk, made, together, newNote, binNote, now, most: stays ? LIMITS.addsDay : LIMITS.adds },
      allows: (s, who) => mayOf(s, who),
      noteAdded: async (s) => {
        s.notes = (await writing.begin(s.email, s.cards, s.notes, { keep: !!stays })) || s.notes;
        s.streams.send({ notes: writing.all(s) });
      },
    });
  const { asked, tried, choose, offer } = makeOffering({
    ...{ desk, boards, writing, results, origin, levels, last, shows },
    state: (e) => state(e),
  });
  const { check, drop } = makeChecking({
    ...{ desk, writing, together, results },
    isOn: (s) => shows.get(s.email) === s,
  });

  // ---------- one that's on ----------
  /** The board's own ids of all that's shown, stacks too. */
  const chosenIn = (s) => [...s.cards, ...s.stacks].map((c) => c.real);
  const isHere = (s) => now() - s.said < HERE;
  const whole = (s) => ({
    turn: s.turn,
    all: Object.fromEntries(s.state),
    held: s.cards.filter((c) => c.held).map((c) => c.id),
    gone: s.gone,
    here: isHere(s),
    seen: s.seen,
    hand: s.hand,
    notes: writing.all(s),
    shown: results.all(s),
    ...(s.what.together ? { board: together.now(s) } : {}),
    ...hands.whole(s),
    watching: s.streams ? s.streams.count((g) => !g.owner) : 0,
  });
  /** had: of a share that's opened again after a restart, { added: those friends added, knew: what fed each card, notes: the version of each }. */
  async function make(e, w, got, had = null) {
    const cards = [],
      last = shows.get(e),
      added = new Map(
        had?.added || (last?.board === w.board ? last.cards.filter((c) => c.by).map((c) => [c.real, c]) : []),
      );
    let size = 0,
      files = 0;
    for (const [i, { framed, ...c }] of got.cards.entries()) {
      const { p } = got.go[i],
        hidden = got.feeders.get(p.id) || [];
      if (framed) size += Buffer.byteLength(framed.page);
      files += got.results.get(p.id)?.file?.size || 0;
      cards.push({
        id: added.get(p.id)?.id || c.id,
        by: added.get(p.id)?.by || '', // a friend added it
        real: p.id,
        kind: c.kind,
        kinds: new Map(portsOf(p).in.map((x) => [x.name, x.type])),
        ends: new Map(portsOf(p).in.map((x) => [x.name, endsOf(x)])), // between which numbers each stays
        limits: limitsOf(p), // a Slider's
        include: !hidden.length || got.saved[p.id] === true,
        knew: had?.knew[p.id] || hidden, // one more since then holds it back
        held: false,
        page: framed?.page || '',
        out: c,
        ...(c.kind === 'made' ? { frame: framed.kind, ports: portsFor(p.ports) } : {}),
        ...(isResult(c.kind) ? { result: got.results.get(p.id) || null, piecesNote: p.piece } : {}),
        ...(c.kind === 'note' ? { piece: p.piece, may: w.writes.includes(p.id) } : {}),
      });
    }
    if (files > MOST_FILES) throw new No('These pictures, videos and sounds are too large together. Tick fewer cards.');
    if (size > MAX_PAGES) throw new No('These cards are too large together. Tick fewer cards.');
    const notes = await writing.begin(e, cards, last?.board === w.board ? last.notes : undefined, {
      seenAt: had?.notes || null,
    });
    if (!notes) throw new No('A note can’t be read just now. Try again in a moment.');
    return {
      email: e,
      board: w.board,
      notes,
      what: { ...w, saved: got.saved, knew: Object.fromEntries(got.feeders) },
      title: got.title,
      by: got.by,
      cards,
      stacks: got.stacks,
      cords: got.cords.map((x) => x.cord),
      ...(stays ? { stays: true, stamps: Object.fromEntries(got.parts.map((k) => [k.card, k.stamp])) } : {}),
    };
  }
  function begin(e, made, { preview = false, still = () => true, old = null } = {}) {
    const s = {
      id: old?.id || crypto.randomBytes(8).toString('hex'),
      people: new Map(),
      guests: new Map(),
      codes: [],
      state: new Map(),
      seen: [],
      hand: null,
      said: 0,
      lead: '',
      gone: [],
      until: 0,
      times: new Map(), // how often a friend did something (writing.js)
      added: 0,
      bytes: 0,
      mays: new Map(), // what each friend may do, as their page has it
      adds: new Map(), // how many cards each friend added (doing.js)
      did: [], // what friends did on the board (doing.js)
      streams: null,
      ...(old || {}),
      ...made,
      preview,
      still,
    };
    s.state = new Map();
    s.gone = [];
    s.seen = [];
    s.hand = null;
    s.turn = (old?.turn || 0) + 1; // a page that has an older one loads again
    s.streams ||= makeStreams({ whole: () => whole(shows.get(e) || s), now });
    hands.begin(s);
    shows.set(e, s);
    check(s);
    shown(e);
    return s;
  }
  function stop(email, why = 'stopped') {
    const s = shows.get(low(email));
    if (!s) return null;
    shows.delete(s.email);
    pointing.gone(s);
    writing.gone(s);
    for (const all of [s.notes, s.state, s.guests, s.people]) all.clear();
    s.key = '';
    s.streams.end(undefined, { end: true });
    if (!stays) levels?.ended(s.email, s.board);
    hands.end(s);
    shown(s.email);
    return { id: s.id, why };
  }
  writing.onLost((s, piece) => {
    drop(
      s,
      s.cards.filter((c) => c.piece === piece),
    );
    check(s); // what it fed is held back now
    s.what.cards = chosenIn(s);
  });

  /** Start, or change what friends see: exactly what the window showed. Friends who are named already stay in. still(): whether the sign-in it was started with still counts. */
  const start = (email, what, stamp, still) =>
    tried(async () => {
      const e = low(email),
        w = asked({ ...what, email: e });
      if (!may(e)) return bad(403, 'Only whoever this Hetu belongs to can show a board.');
      if (stays && w.people.some((who) => !stays.in(who)))
        return bad(403, 'Until you end it, only people you invited to this Hetu can have it. Someone here isn’t one.');
      if (!w.people.length && !w.key) return bad(400, 'Add a friend’s email address, or tick “Anyone with the link”.');
      if (w.people.length > MAX_PEOPLE || w.people.some((x) => !oneAddress(x)))
        return bad(400, 'Look at the addresses again.');
      const got = await choose(e, w);
      if (got.stamp !== stamp)
        return {
          ...bad(409, 'Something on the board changed since. Look at it again, then press once more.'),
          changed: true,
        };
      const next = await make(e, w, got),
        had = shows.get(e),
        old = had && had.board === w.board ? had : null;
      if (had && !old) stop(e);
      const s = begin(e, next, { still, old });
      s.until = stays ? Infinity : now() + w.hours * HOUR;
      if (w.together && levels)
        for (const [who, level] of Object.entries(w.levels))
          levels.set(e, { board: s.board, who: `p:${who}`, level }, { by: 'show' }); // the check was for these too: they're in its stamp
      for (const who of s.people.keys()) if (!w.people.includes(who)) door.unname(s, who);
      const failed = [];
      for (const who of w.people)
        if (!s.people.has(who)) {
          const no = await door.invite(s, who);
          if (no) failed.push(`${who}: ${no}`);
        }
      if (w.key) door.makeKey(s);
      else door.endKey(s);
      if (!s.people.size && !s.key) {
        stop(e); // nobody was reached, so nothing is shown
        return bad(503, `Nothing is shown, since no email went out. ${failed.join(' ')}`);
      }
      last?.shared(e, w);
      s.streams.send({ again: true });
      return { status: 200, id: s.id, failed, now: state(e) };
    });
  /** Take cards, a person or the key away, or that friends may leave requests. It never asks. */
  function less(email, { cards = [], writes = [], person = '', key = true, wishes: may = true }) {
    const s = shows.get(low(email));
    if (!s) return bad(404, 'Nothing is shown now.');
    drop(
      s,
      s.cards.filter((c) => cards.includes(c.real)),
    );
    s.stacks = s.stacks.filter((x) => !cards.includes(x.real));
    check(s); // what they fed is held back now
    s.what.cards = chosenIn(s);
    for (const c of s.cards.filter((x) => writes.includes(x.real))) c.may = false;
    s.what.writes = s.cards.filter((c) => c.may).map((c) => c.real);
    if (writes.length) s.streams.send({ notes: writing.all(s) });
    if (!may) pointing.less(s);
    if (person) {
      door.unname(s, low(person));
      s.what.people = [...s.people.keys()];
    }
    if (!key) {
      door.endKey(s);
      s.what.key = false;
    }
    if (!s.cards.length || (!s.people.size && !s.key && !s.preview)) stop(email);
    return { status: 200, now: state(email) };
  }
  /** One friend's own link, or the one with the key, for the owner's window. It isn't part of how it stands, which goes to all of the owner's pages. */
  function link(email, person, key = false) {
    const s = shows.get(low(email)),
      url = s && (key ? door.keyLink(s) : door.linkFor(s, low(person)));
    return url ? { status: 200, link: url } : bad(404, 'There’s no such link now.');
  }
  /** The page a friend gets, for its owner alone: of what's on, or of what the window has now. */
  const preview = (email, what, still) =>
    tried(async () => {
      const e = low(email);
      let s = shows.get(e);
      if (!s || s.preview) {
        const w = asked({ ...what, email: e, people: [] });
        s = begin(e, await make(e, w, await choose(e, w)), { preview: true, still, old: s });
        s.until = now() + PREVIEW;
        s.streams.send({ again: true });
      }
      return { status: 200, link: door.ownLink(s), now: state(e) };
    });

  /** How it stands, for the owner's pages. */
  function state(email) {
    const s = shows.get(low(email));
    if (!s) return null;
    const inside = s.streams.guests();
    return {
      board: s.board,
      preview: s.preview,
      turn: s.turn, // another one: what the cards had is forgotten, and the page that's shown says all of it again
      cards: chosenIn(s),
      held: s.cards.filter((c) => c.held).map((c) => c.real),
      people: [...s.people.keys()].map((who) => ({ who, watching: [...inside].some((g) => g.who === who) })),
      key: s.key ? { watching: s.streams.count((g) => g.key) } : null,
      watching: s.streams.count((g) => !g.owner),
      until: s.stays ? 0 : s.until,
      lead: s.lead,
      here: isHere(s),
      writes: s.preview ? {} : writing.state(s),
      ...(s.what.together ? { together: true, did: doing.did(s).slice(0, 60) } : {}),
      pointers: hands.isOn(s),
    };
  }

  const { lead, say } = makeSaying({ ...{ desk, writing, hands, shows, state, check, isHere, now } });

  // ---------- the friend's page ----------
  /** What the friend's page starts with. The cards' own pages are fetched apart. */
  const board = ({ s, guest }) => ({
    title: s.title,
    by: s.by,
    turn: s.turn,
    show: s.id,
    copy: s.what.copy,
    ...pointing.given({ s, guest }),
    ...(guest.key ? { watches: true } : {}),
    until: s.until,
    cards: s.cards.map((c) =>
      c.kind === 'made'
        ? { ...c.out, src: `card/${c.id}` }
        : c.piece
          ? { ...c.out, text: s.notes.get(c.piece)?.text ?? '' } // as they are now, not when it was ticked
          : isResult(c.kind)
            ? { ...c.out, result: true }
            : c.out,
    ),
    cords: s.cords,
  });
  const cardPage = ({ s }, id) => s.cards.find((c) => c.id === id)?.page || null;
  /** File cards again: their note may have another file now. */
  const files = (s, piece = '') =>
    s && !stays && s.cards.some((c) => c.kind === 'file' && (!piece || c.piecesNote === piece))
      ? results.look(s, together.boardOf(s)?.layout.panes || [], () => shows.get(s.email) === s, { read: true })
      : null;

  const tick = makeEnding({ ...{ shows, stop, may, check, isHere, writing, hands, door, stays, now }, mayOf });
  /** A board of theirs was saved. */
  function changed(email) {
    const s = shows.get(low(email));
    if (!s) return;
    try {
      check(s);
    } catch (x) {
      stop(s.email); // not knowing what may go, nothing goes. The save itself goes on
      console.error('what friends see', String(x.message || x));
    }
  }
  if (!stays) desk.onChange(changed, 'acts'); // stays.js hears of it once for all of its own
  /** A share as it was kept (stays.js), after a restart. What was approved then is never more now: a card that's gone, shut or has new code is left out, and one that something else feeds is held back. */
  async function again(email, id, w, had) {
    const e = low(email),
      b = desk.list(e).find((x) => x.id === w.board),
      there = new Map(b?.layout.panes.map((p) => [p.id, p]) || []),
      shut = new Set([...desk.privateCards(e), ...desk.rowCards(e), ...unread(desk, e).cards, ...desk.locks.list(e)]),
      cards = w.cards.filter((x) => there.has(x) && !shut.has(x));
    if (!cards.length) throw new No('None of its cards can be shown now.');
    let what = asked({ ...w, email: e, cards }),
      got = await choose(e, what);
    const same = got.parts.filter((k) => !k.stamp || k.stamp === had.stamps[k.card]).map((k) => k.card);
    if (!same.length) throw new No('Its cards have new code. Look at them, then press Update.');
    if (same.length < got.parts.length) {
      what = asked({ ...what, cards: same });
      got = await choose(e, what);
    }
    const s = begin(e, await make(e, what, got, had), { old: { id } });
    s.until = Infinity;
    for (const who of w.people) s.people.set(who, { tickets: [] });
    return s;
  }
  return {
    ...{ again, changed, waiting: writing.waiting, the: (email) => shows.get(low(email)) || null },
    ticket: door.ticket,
    offer,
    start,
    stop,
    less,
    link,
    preview,
    state,
    lead,
    say,
    fresh: async ({ s }) => void (await Promise.all([writing.fresh(s), files(s)])),
    knock: door.knock,
    unlock: door.unlock,
    enter: door.enter,
    of: door.of,
    board,
    cardPage,
    cardFile: ({ s }, id) => results.fileOf(s, id),
    files: () => [...shows.values()].flatMap(results.filesOf),
    ...makeWatching({ shows, left: hands.left, talks: pointing.talks }),
    ...hands.page,
    ...{ forget: door.forget, point: pointing.point, wish: pointing.wish },
    /** What the desk as their page starts with, or null when what's shown is only to watch. */
    room: ({ s, guest }) =>
      s.what.together
        ? {
            ...{
              title: s.title,
              by: s.by,
              turn: s.turn,
              ...{ until: s.stays ? 0 : s.until, show: s.id },
              own: guest.owner,
              may: guest.owner ? ALL : mayOf(s, guest.who),
            },
            ...{ board: together.now(s), made: together.madeOf(s), notes: writing.all(s), can: CAN },
            shown: results.all(s),
          }
        : null,
    together: ({ s }) => !!s.what.together,
    /** They do something on the board (doing.js). */
    act(me, b) {
      check(me.s);
      return doing.act(me, b);
    },
    /** Its owner takes back what one of them did, or one thing of it. */
    back(email, who, n) {
      const s = shows.get(low(email));
      if (!s) return bad(404, 'Nothing is shown now.');
      const r = doing.back(s, low(who), n);
      return { ...r, now: state(email) };
    },
    /** A friend writes in a note (writing.js). Whether it may still be shown is looked at first. */
    write(me, b) {
      check(me.s);
      if (me.s.what.together && !me.guest.owner && !mayOf(me.s, me.guest.who).notes)
        return bad(403, 'You can’t write in this note now.');
      return writing.act(me, b);
    },
    pen: async (email, piece, what) => {
      const s = shows.get(low(email));
      return s && !s.preview ? writing.own(s, piece, what) : { status: 200 };
    },
    noteSaved: (email, piece) => {
      const s = shows.get(low(email));
      void files(s, piece);
      return s && writing.saved(s, piece);
    },
    pointers: (email, on) =>
      hands.pointers(email, on) ? { status: 200, now: state(email) } : bad(404, 'Nothing is shown now.'),
    tick,
    origin,
  };
}
