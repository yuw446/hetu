// Boards that stay shared until their owner ends it, beside the one that's shown live (shows.js). Each has an engine of its own, a shows.js that holds just this board, so all that goes
// out and comes in there passes the same rules as in a show. Here is what a show doesn't have: what's kept, who comes in how, and what's different while nobody of the owner's is there.
//   - Kept in the database: which board, the ticked cards, their code's stamp and what fed them, the people, and what each did, by an id. No copy of a card or a note, no ticket and no cookie.
//   - After a restart each is opened again by what was approved then, and never by more (shows.js, again). One that can't be is held, and says why.
//   - Only for people the owner let in to this Hetu, never by a key. They come from their own Hetu with a ticket that counts once (door.js), and are looked at again on each request.
//     Whoever is cut off is out for good, also when they're invited again later.
//   - A friend writes in a note only while it isn't in another show or share with other people. A version of a note that an agent or a chain made waits for its owner (writing.js).
//   - When its owner hasn't opened Hetu for 30 days it pauses, and goes on when they do.
import { No } from '../site/text.js';
import { bad, low } from './offering.js';

const DAY = 24 * 60 * 60_000,
  AWAY = 30 * DAY,
  KEEPS = 30 * DAY, // what somebody did, for taking it back
  AGAIN = 60_000, // before one that couldn't be opened is tried again
  MOST = 20, // boards of one owner
  STREAMS = 60; // pages that watch, in all of them together
/** What the friend's page asks of whichever engine it belongs to. */
const PAGE = ['board', 'cardPage', 'cardFile', 'watch', 'hand', 'point', 'wish', 'room', 'together', 'act', 'fresh'];

/** live: today's shows. engine(stays): a shows.js of its own. sharing: people/sharing.js. visitors: friends/visitors.js, which knows a friend by an id. levels: agents/board-people.js.
 *  mail(email, subject, text). may(email): whether they may show cards to friends. home: Hetu's own address. tell(entry): the log. told(email): their open pages look again. shown(email): a board of theirs began or ended to be shared. */
export function makeStays({
  db,
  desk,
  live,
  engine,
  sharing,
  visitors,
  levels = null,
  may = () => true,
  mail,
  home,
  tell = () => {},
  told = () => {},
  shown = () => {},
  now = Date.now,
}) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS desk_stays (id TEXT PRIMARY KEY, email TEXT NOT NULL, board TEXT NOT NULL, kept TEXT NOT NULL, at INTEGER NOT NULL,
      seen INTEGER NOT NULL, looked INTEGER NOT NULL, UNIQUE (email, board));
    CREATE TABLE IF NOT EXISTS desk_stay_people (id TEXT NOT NULL, who TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (id, who));`);
  const q = {
    all: db.prepare('SELECT * FROM desk_stays ORDER BY at'),
    put: db.prepare(
      'INSERT INTO desk_stays (id, email, board, kept, at, seen, looked) VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT (id) DO UPDATE SET kept = excluded.kept',
    ),
    drop: db.prepare('DELETE FROM desk_stays WHERE id = ?'),
    seen: db.prepare('UPDATE desk_stays SET seen = ? WHERE id = ?'),
    looked: db.prepare('UPDATE desk_stays SET looked = ? WHERE id = ?'),
    people: db.prepare('SELECT who, at FROM desk_stay_people WHERE id = ? ORDER BY at, who'),
    name: db.prepare('INSERT OR IGNORE INTO desk_stay_people (id, who, at) VALUES (?, ?, ?)'),
    unname: db.prepare('DELETE FROM desk_stay_people WHERE id = ? AND who = ?'),
    unnameAll: db.prepare('DELETE FROM desk_stay_people WHERE id = ?'),
  };
  const isIn = (who) => sharing.letIn().has(low(who));
  /** Each: { id, email, board, at, seen, looked, people: address → since, shows, why, tried, mark, left, kept }. s: what it shows, or null while it's held. */
  const all = new Map();
  const sOf = (x) => x.shows.the(x.email);
  const make = () =>
    engine({
      in: isIn,
      mail: async (s, who) =>
        void (await mail(
          who,
          `${s.by || 'A friend'} shares a board with you`,
          `Hello,\n\n${s.by || 'A friend'} (${s.email}) shares “${s.title}” with you in Hetu, to work on together. It stays there until they end it.\n\nYou find it in your own Hetu, in the menu under Shared with me:\n\n${home}/\n\nIf you didn’t expect this, you can leave it.`,
        )),
    });
  const add = (row) => {
    const x = { ...row, people: new Map(), shows: make(), why: '', tried: 0, mark: '', left: [], kept: null };
    all.set(x.id, x);
    return x;
  };
  for (const { kept, ...row } of q.all.all()) {
    const x = add(row);
    x.kept = JSON.parse(kept);
    for (const { who, at } of q.people.all(x.id)) x.people.set(who, at);
  }
  const ofOwner = (email) => [...all.values()].filter((x) => x.email === low(email)),
    one = (email, id) => ofOwner(email).find((x) => x.id === id) || null,
    on = (email, board) => ofOwner(email).find((x) => x.board === board) || null;

  // ---------- keeping ----------
  /** What has to be there after a restart. */
  function keptOf(x, s) {
    const id = (who) => (x.people.has(who) ? visitors.idOf(s.email, who) : ''); // whoever was taken off isn't named any more
    const { title, by, cards, writes, saved, knew, copy } = s.what;
    return {
      what: { board: s.board, title, by, cards, writes, saved, knew, copy, stays: true, together: true },
      stamps: s.stamps,
      knew: Object.fromEntries(s.cards.map((c) => [c.real, c.knew])),
      notes: Object.fromEntries([...s.notes].map(([piece, n]) => [piece, n.waits ? 0 : n.v])),
      added: s.cards.filter((c) => c.by).map((c) => [c.real, { id: c.id, by: id(c.by) }]),
      did: s.did.filter((d) => x.people.has(d.who)).map((d) => ({ ...d, who: id(d.who) })),
      didN: s.didN || 0,
      adds: [...s.adds].filter(([who]) => x.people.has(who)).map(([who, n]) => [id(who), n]),
      day: s.day || 0,
      left: x.left,
    };
  }
  /** Changes when any of that did. */
  const markOf = (s) =>
    JSON.stringify([
      ...[s.didN, s.did.length, s.did.at(-1)?.at, s.what.title, s.what.by, s.what.cards, s.what.writes, s.day],
      ...[s.cards.map((c) => c.real), [...s.notes].map(([k, n]) => [k, n.v, n.waits]), [...s.adds.values()]],
      [...s.people.keys()],
    ]);
  function keep(x) {
    const s = sOf(x),
      mark = s && markOf(s);
    if (!s || mark === x.mark) return;
    x.mark = mark;
    x.kept = keptOf(x, s);
    q.put.run(x.id, x.email, x.board, JSON.stringify(x.kept), x.at, x.seen, x.looked);
  }
  /** Their address goes with the last board they share with this owner. */
  const letGo = (x, who) => ofOwner(x.email).some((y) => y.people.has(who)) || visitors.letGo(x.email, who);
  /** Out of what's kept and out of memory. */
  function forget(x) {
    all.delete(x.id);
    q.drop.run(x.id);
    q.unnameAll.run(x.id);
    for (const who of x.people.keys()) letGo(x, who);
    shown(x.email);
  }
  function end(x, why) {
    x.shows.stop(x.email, why);
    for (const who of x.people.keys()) levels?.takeBack?.(x.email, x.board, `p:${who}`);
    forget(x);
    tell({ do: 'show-ended', who: x.email, show: x.id, why });
    told(x.email);
  }
  /** Take one person off: their pages, tickets, cookies and pen go in this one step, and the level they had here. */
  function off(x, who, why = 'person') {
    if (!x.people.delete(who)) return;
    q.unname.run(x.id, who);
    if (sOf(x)) x.shows.less(x.email, { person: who });
    levels?.takeBack?.(x.email, x.board, `p:${who}`);
    tell({ do: 'show-less', who: x.email, count: 1, why });
    if (!x.people.size) return end(x, 'nobody');
    keep(x);
    letGo(x, who);
    told(x.email);
  }

  /** Open one again, by what was kept. */
  async function open(x) {
    if (x.opening || now() - x.tried < AGAIN) return;
    x.tried = now();
    x.opening = true;
    const { what, added, did, ...had } = x.kept,
      name = (id) => visitors.nameOf(x.email, id);
    try {
      const s = await x.shows.again(
        x.email,
        x.id,
        { ...what, people: [...x.people.keys()] },
        { ...had, added: added.map(([real, c]) => [real, { id: c.id, by: name(c.by) }]) },
      );
      // It may have ended, or somebody been taken off, while its notes were read.
      if (all.get(x.id) !== x) return void x.shows.stop(x.email);
      for (const who of [...s.people.keys()]) if (!x.people.has(who)) s.people.delete(who);
      Object.assign(s, { did: did.map((d) => ({ ...d, who: name(d.who) })), didN: had.didN, day: had.day });
      s.adds = new Map(had.adds.map(([id, n]) => [name(id), n]));
      const has = new Set([...s.cards, ...s.stacks].map((c) => c.real));
      // Cards that went, were shut or have new code. They come back only when their owner presses Update.
      x.left = [...new Set([...(x.kept.left || []), ...what.cards.filter((id) => !has.has(id))])];
      x.why = '';
      keep(x);
    } catch (err) {
      x.why = err instanceof No ? err.message : 'It can’t be opened just now.';
      if (!(err instanceof No)) console.error('a shared board', String(err.message || err));
    } finally {
      x.opening = false;
    }
    told(x.email);
  }

  // ---------- its owner ----------
  /** Its owner hasn't been here for long, or may not show anything to friends any more. */
  const paused = (x) => now() - x.seen > AWAY || !may(x.email);
  /** A show or share of this owner's with this note in it, but with other people. */
  function elsewhere(email, piece, people, but = null) {
    const names = [...people].sort().join();
    return [live, ...ofOwner(email).map((x) => x.shows)].some((e) => {
      const s = e !== but && e.the(email);
      return (
        s &&
        !s.preview &&
        s.cards.some((c) => c.piece === piece) &&
        (!!s.key || [...s.people.keys()].sort().join() !== names)
      );
    });
  }
  /** Why friends can't write in the notes that were ticked for it, or ''. */
  function clash(email, w, but) {
    const panes = desk.list(low(email)).find((b) => b.id === w.board)?.layout.panes || [];
    for (const id of w.writes || []) {
      const p = panes.find((y) => y.id === id);
      if (p?.piece && elsewhere(low(email), p.piece, (w.people || []).map(low), but))
        return `“${p.name || p.title || 'A note'}” is shared with other people too, so nobody can write in it here. Untick that, or end the other one.`;
    }
    return '';
  }
  const LET = 'Until you end it, only people you invited to this Hetu can have it.';
  /** What the window shows. Opened anew it's about what this board has: a live show first, then a share that stays. */
  async function offer(email, what) {
    const has = on(email, what.board),
      s = live.the(email),
      stays = what.stays ?? (!!has && !(s && !s.preview && s.board === what.board));
    const w = {
        ...what,
        stays,
        ...(stays && what.people === undefined && has ? { people: [...has.people.keys()] } : {}),
      },
      shows = stays ? has?.shows || make() : live,
      r = await shows.offer(email, w);
    if (r.status !== 200) return r;
    const wrong = stays && r.chosen.people.find((who) => !isIn(who)),
      hold = r.hold || (wrong ? `${wrong} has no account here. ${LET}` : '') || clash(email, r.chosen, shows),
      { stamp, ...rest } = r;
    return {
      ...rest,
      ...(hold ? { hold } : { stamp }),
      now: live.state(email),
      stays: list(email),
      known: [...sharing.letIn().keys()].sort(),
    };
  }
  async function start(email, w, stamp, still) {
    const e = low(email),
      has = w.stays ? on(e, w.board) : null,
      no = clash(e, w, w.stays ? has?.shows : live);
    if (no) return bad(409, no);
    if (!w.stays) return live.start(e, w, stamp, still);
    if (!has && ofOwner(e).length >= MOST) return bad(409, `At most ${MOST} boards can stay shared. End one first.`);
    const shows = has?.shows || make(),
      r = await shows.start(e, w, stamp, still),
      s = shows.the(e);
    if (r.status !== 200 || !s) return r;
    if (has && all.get(has.id) !== has) {
      shows.stop(e);
      return bad(409, 'It was ended meanwhile.');
    }
    const x = has || {
      id: s.id,
      email: e,
      board: s.board,
      at: now(),
      seen: now(),
      looked: now(),
      people: new Map(),
      shows,
    };
    if (!has) all.set(x.id, Object.assign(x, { tried: 0, kept: null }));
    shown(e);
    s.id = x.id;
    for (const who of [...x.people.keys()]) if (!s.people.has(who)) off(x, who);
    for (const who of s.people.keys())
      if (!x.people.has(who)) {
        x.people.set(who, now());
        q.name.run(x.id, who, now());
      }
    Object.assign(x, { why: '', mark: '', left: [] });
    keep(x);
    told(e);
    return { status: 200, id: x.id, failed: r.failed, now: live.state(e), stays: list(e) };
  }
  const stateOf = (x) => {
    const s = sOf(x),
      is = s ? x.shows.state(x.email) : null,
      did = is?.did || [];
    return {
      ...{ id: x.id, board: x.board, title: x.kept?.what.title || s?.title || '', since: x.at },
      cards: is?.cards || [],
      held: is?.held || [],
      left: x.left, // cards that went, were shut or have new code since
      people: [...x.people.keys()].map((who) => ({ who, watching: !!is?.people.find((p) => p.who === who)?.watching })),
      watching: is?.watching || 0,
      did,
      news: did.filter((d) => d.at > x.looked).length,
      writes: is?.writes || {},
      waits: s ? x.shows.waiting(s) : [],
      ...(x.why ? { why: x.why } : {}),
    };
  };
  const list = (email) => ofOwner(email).map(stateOf);
  /** Their own page asked how it stands: they're about. */
  function about(email) {
    for (const x of ofOwner(email))
      if (now() - x.seen > DAY / 24) {
        x.seen = now();
        q.seen.run(x.seen, x.id);
      }
    return list(email);
  }
  const GONE = bad(404, 'That board isn’t shared any more.');
  /** From the window, about one of them: { share, do, … }. It never allows more. */
  function change(email, id, b) {
    const x = one(email, id);
    if (!x) return GONE;
    const s = sOf(x);
    const says = (more = {}) => ({ status: 200, now: live.state(email), stays: list(email), ...more });
    if (b.do === 'end') end(x, 'stopped');
    else if (b.do === 'off') off(x, low(b.person));
    else if (b.do === 'looked') {
      x.looked = now();
      q.looked.run(x.looked, x.id);
    } else if (!s) return bad(409, x.why || 'It’s being opened. Try again in a moment.');
    else if (b.do === 'less') {
      x.shows.less(x.email, { cards: b.cards || [], writes: b.writes || [] });
      if (!sOf(x)) end(x, 'no-cards');
      else keep(x);
    } else if (b.do === 'back') {
      const { now: _, ...r } = x.shows.back(x.email, low(b.person), b.n || 0);
      keep(x);
      return r.status === 200 ? says({ back: r.back }) : r;
    } else if (b.do === 'keep') {
      s.did = s.did.filter((d) => d.who !== low(b.person)); // it stays as it is, and leaves the list
      keep(x);
    } else return bad(400, 'Not like that.');
    return says();
  }
  /** Its owner looked at what's new in a note, so friends may see it. */
  async function show(email, piece) {
    for (const x of ofOwner(email)) if (sOf(x)) await x.shows.noteSaved(email, piece);
    return { status: 200, now: live.state(email), stays: list(email) };
  }

  // ---------- whom it's shared with ----------
  const ready = (x) => !!sOf(x) && !paused(x);
  /** What's shared with this person, for their own Hetu: { id, title, by, ready }. who: whom their sign-in says they are. */
  const shared = (who) =>
    isIn(who)
      ? [...all.values()]
          .filter((x) => x.people.has(low(who)))
          .map((x) => ({ id: x.id, title: x.kept.what.title, by: x.kept.what.by || x.email, ready: ready(x) }))
      : [];
  /** A way in, once. still(): whether the sign-in it's asked with goes on. */
  function enter(who, id, still) {
    const x = all.get(id),
      w = low(who);
    if (!x?.people.has(w) || !isIn(w)) return bad(404, 'That isn’t shared with you any more.');
    if (!ready(x)) return bad(409, 'It can’t be opened just now. Whoever shares it has to look at it first.');
    return { status: 200, link: x.shows.ticket(sOf(x), w, still) };
  }

  // ---------- the friends' page ----------
  const engines = () => [live, ...[...all.values()].map((x) => x.shows)];
  function of(cookie) {
    const me = live.of(cookie);
    if (me || !cookie) return me && { ...me, at: live };
    for (const x of all.values()) {
      const got = !paused(x) && x.shows.of(cookie);
      if (got) return { ...got, at: x.shows };
    }
    return null;
  }
  async function knock(token) {
    let r;
    for (const e of engines()) {
      r = await e.knock(token);
      if (r.status !== 404) return r;
    }
    return r;
  }
  function canWatch(me) {
    if (me.at !== live && [...all.values()].reduce((n, x) => n + (sOf(x)?.streams.count() || 0), 0) >= STREAMS)
      return 'Too many people are watching just now.';
    return me.at.canWatch(me);
  }
  /** Whether a note may be written in is asked each time, not only when it was ticked. */
  function write(me, b) {
    const piece = me.s.cards.find((c) => c.id === b.card)?.piece;
    if (piece && b.do !== 'done' && !me.guest.owner && elsewhere(me.s.email, piece, me.s.people.keys(), me.at))
      return bad(403, `${me.s.by || 'Its owner'} shares this note with others too, so it can’t be written in now.`, {});
    return me.at.write(me, b);
  }

  /** Somebody is cut off: they're out of every board at once, not only when tick next looks. */
  function cutOff(who) {
    live.forget?.(who);
    for (const x of [...all.values()]) if (x.people.has(low(who))) off(x, low(who), 'cut-off');
  }
  /** Whether friends may see this board or this card: 'now' in today's show, 'stays' on a board that stays shared, also while it's paused, or ''. */
  function seenBy(email, board, card = '') {
    const s = live.state(email);
    if (s && (s.board === board || s.cards?.includes(card))) return 'now';
    return ofOwner(email).some((x) => x.board === board || x.kept?.what.cards.includes(card)) ? 'stays' : '';
  }

  /** The boards of this owner that friends may see: today's show and all that stay shared, also one that's paused or held. */
  const shownBoards = (email) => [live.state(email)?.board, ...ofOwner(email).map((x) => x.board)].filter(Boolean);

  // ---------- by itself ----------
  function tick(ended) {
    live.tick(ended);
    const since = sharing.letIn();
    for (const x of [...all.values()]) {
      // Cut off, or not invited any more, and also whoever was invited anew since: they were named under the invitation before.
      for (const [who, at] of [...x.people]) if (!(since.get(who) <= at)) off(x, who, 'cut-off');
      if (all.get(x.id) !== x) continue;
      const s = sOf(x);
      if (!s) {
        void open(x);
        continue;
      }
      if (paused(x)) {
        s.streams.end(undefined, { end: true });
        continue;
      }
      const day = Math.floor(now() / DAY);
      if (s.day !== day) {
        Object.assign(s, { day, added: 0, bytes: 0 });
        s.adds.clear();
      }
      if (s.did[0]?.at < now() - KEEPS) s.did = s.did.filter((d) => d.at >= now() - KEEPS);
      x.shows.tick();
      keep(x);
    }
  }
  desk.onChange((email) => {
    for (const x of ofOwner(email)) x.shows.changed(email);
  }, 'acts');
  const pen = async (email, piece, what) => {
    const got = await Promise.all([live, ...ofOwner(email).map((x) => x.shows)].map((e) => e.pen(email, piece, what)));
    return { ...got.find((r) => r.version), ...got.find((r) => r.lost), status: 200 };
  };
  return {
    ...live,
    ...Object.fromEntries(PAGE.map((k) => [k, (me, ...a) => me.at[k](me, ...a)])),
    ...{ offer, start, of, knock, canWatch, write, pen, tick, seenBy, shownBoards, forget: cutOff },
    /** The page a friend gets, as a preview: the show's own, which ends by itself. */
    preview: (email, w, still) => live.preview(email, { ...w, stays: false }, still),
    /** The names of the files that are shown on any board. */
    files: () => engines().flatMap((e) => e.files()),
    noteSaved: (email, piece) => {
      for (const e of [live, ...ofOwner(email).map((x) => x.shows)]) e.noteSaved(email, piece);
    },
    stays: { list, about, change, show, shared, enter, open: () => Promise.all([...all.values()].map(open)) },
  };
}
