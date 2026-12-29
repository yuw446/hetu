// What the AIs connected to someone's Hetu are doing now, for the desk's top bar and the Connected AIs card (desk/agents/ais.js).
//
// The trail (trail.js) is the record; this is only the newest of it, in memory, and a restart forgets it. It's fed by the same reports
// (trail-calls.js), after they're written down. It holds names, times and how a call ended, never what was said.
// A person hears only of their own calls: the ones the graph took with a token of theirs.

const HOUR = 3600_000,
  MINUTE = 60_000,
  KEEP = 50,
  SHOWN = 30,
  STUCK = 5 * MINUTE,
  MOST_PAGES = 20,
  MOST_CONNS = 40,
  TOGETHER = 150,
  NEAR = 5 * MINUTE;
const CONTROL = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu;
/** Someone else's words, for a line of text: a program's name is what the program says, a tool's title what its app says. */
export const plain = (v, max) =>
  typeof v === 'string' ? v.replace(CONTROL, ' ').replace(/\s+/g, ' ').trim().slice(0, max) : '';
/** A name for a program that gave none, from what it calls itself on each call. */
const guess = (says) => (/^claude-code\b/i.test(says) ? 'Claude Code' : /^claude\b/i.test(says) ? 'Claude' : '');
/** Which picture stands for it (desk/agents/who.js), by what the program calls itself. */
const kindOf = (name) => (/^claude[ -]code\b/i.test(name) ? 'code' : /^claude\b/i.test(name) ? 'claude' : 'other');
/** A program's own name goes beside Hetu's words on the desk, so it can't be Hetu's or theirs. */
const notOurs = (name) => (/^[^\p{L}\p{N}]*(hetu|河[图圖]|fran|you(?!\p{L}))/iu.test(name) ? '' : name);
/** The signs a program's name keeps: letters, numbers and a few more, and none that looks like a quote mark. */
const REST =
  /[^\p{L}\p{M}\p{N} .,:;!?()/&+%#·…–-]|\p{Default_Ignorable_Code_Point}|[\u02b0-\u02ff\u07f4\u07f5\ua78b\ua78c\u1426\u144a]/gu;
const word = (name) => {
  const n = [
    ...String(name || '')
      .normalize('NFKC')
      .replace(REST, ' ')
      .replace(/\s+/g, ' ')
      .trim(),
  ]
    .slice(0, 30)
    .join('')
    .trim();
  return /[\p{L}\p{N}]/u.test(n) ? n : '';
};
/** What each AI is called on the desk. The names they gave come first and are kept as they are. Any other is the program's own word, so it's in
 *  quotes: one that looks like Hetu's name or one of theirs still can't pass for it. Two alike get a number. */
function namesOf(all) {
  const used = new Set(),
    names = new Map();
  const take = (conn, name) => {
    let n = 1,
      is = name;
    while (used.has(is)) is = `${name} ${++n}`;
    used.add(is);
    names.set(conn, is);
  };
  for (const x of all) if (x.label) take(x.conn, x.label);
  for (const x of all)
    if (!x.label) {
      const its = notOurs(x.its);
      take(x.conn, its ? `“${its}”` : 'AI');
    }
  return names;
}
/** This only shows things. Whatever goes wrong in it is logged, and the call, the other pages and the sign-in go on. */
export function safely(go) {
  try {
    return go();
  } catch (e) {
    console.error('live:', String(e?.message || e));
    return undefined;
  }
}
export const NO_LIVE = {
  begin() {},
  end() {},
  look() {},
  refused() {},
  poke() {},
  touched() {},
  wrote() {},
  saved() {},
};

/**
 * connections(email): what may call as this person: [{ conn, name, since }], oldest first. waiting(email): the questions that wait for
 * their yes: [{ conn }]. rules(email): what they set for each (ai-rules.js). others(email): apps an AI is connected to directly, which Hetu doesn't see.
 * more(email): the limits that agents ran into and ask to go past, which wait too (more.js).
 * access(email): what they ask leave for (access.js).
 * apps(): the connected apps (apps.js): what they want to send to one, or to do after reading from one, which sessions are on and until when YOLO mode is.
 * gate(email): the changes to boards they suggest, and whether they have to (board-gate.js).
 * presses(email): the harmless controls that agents press, which an open page does (harmless.js).
 * code(email): whether they may read Hetu's own code, { on }, or null where that isn't theirs to say (code-reading.js).
 * sent(email): the boards they sent, which wait for a look (sent.js).
 * asked(email): whom these want to let in, which waits too (asked.js). quiet(email): those that can't ask that any more. computers(email): their own: [{ id, name, on, cards, line, recent, day, pending }], cards being those it answers now, the rest what it has to do (workload.js). lent(email): computers lent to them, as [loan, whether they agreed, pictures left today]. nameOf(email): what the desk calls them.
 * doing(email): the lists of what the agents have to do (doing.js).
 * outs(): what the card gives other cards (ai-outs.js): { called(email, call), waits(email, conn), state(email) }.
 */
export function makeLive({
  connections = () => [],
  waiting = () => [],
  asked = () => [],
  quiet = () => [],
  rules = () => ({}),
  others = () => [],
  computers = () => [],
  lent = () => [],
  nameOf = () => '',
  more = () => [],
  sent = () => [],
  access = () => [],
  apps = () => null,
  gate = () => null,
  presses = () => null,
  outs = null,
  halted = () => 0,
  code = () => null,
  doing = () => [],
  now = Date.now,
  together = TOGETHER,
} = {}) {
  const people = new Map(),
    started = now(),
    asking = new Map(); // asking: email → the connections that wait for a yes. people: email → { calls: newest first, conns: Map(conn → { minutes, says, at }), notes: Map(a note that an agent changed → when), pages: Map(tell → { id, on }), timer }
  let count = 0,
    pageCount = 0;
  const of = (who) => {
    const e = String(who).toLowerCase();
    if (!people.has(e))
      people.set(e, { email: e, calls: [], conns: new Map(), notes: new Map(), pages: new Map(), timer: null });
    return people.get(e);
  };
  /** Tell the pages that are open, once for several changes at a time. */
  function poke(email) {
    if (outs) begins(String(email).toLowerCase());
    const P = people.get(String(email).toLowerCase());
    if (!P?.pages.size || P.timer) return;
    P.timer = setTimeout(() => {
      P.timer = null;
      const x = safely(() => state(P.email));
      if (x) for (const [tell, page] of [...P.pages]) safely(() => tell({ ...x, me: page.id }));
    }, together);
    P.timer.unref?.();
  }
  /** Those that began to wait for a yes since the last look. */
  function begins(e) {
    const asks = new Set(safely(() => waiting(e).map((x) => x.conn)) || []),
      had = asking.get(e);
    if (asks.size) asking.set(e, asks);
    else asking.delete(e);
    for (const conn of asks) if (!had?.has(conn)) after(() => outs().waits(e, conn));
  }
  /** Once the call that brought it here is answered: other cards never hold one up. */
  const after = (go) => setImmediate(() => safely(go));
  const over = (P, c) => {
    if (outs && c && c.state !== 'refused')
      after(() => outs().called(P.email, { conn: c.conn, title: c.title, effect: c.effect, state: c.state }));
  };
  /** Turned away: it isn't counted, and one that goes on trying takes one line. */
  function refused(call) {
    const P = of(call.who),
      last = P.calls.find((c) => c.conn === call.conn);
    if (last?.state === 'refused') {
      Object.assign(last, { title: plain(call.title, 60), at: now() });
      return poke(P.email);
    }
    add(call, 'refused');
  }
  function connIn(P, conn) {
    let c = P.conns.get(conn);
    if (!c) {
      if (P.conns.size >= MOST_CONNS) P.conns.delete(P.conns.keys().next().value);
      P.conns.set(conn, (c = { minutes: new Map(), says: '', at: null }));
    }
    return c;
  }
  /** A connection did something on this board, or with this card of it: that's where the desk shows it for a while. */
  function touched(who, conn, { board, card = '' }) {
    const P = of(who);
    connIn(P, conn).at = { board, card, t: now() };
    poke(P.email);
  }
  /** An agent changed this note: the open pages read it anew where a card shows it. */
  function wrote(who, note) {
    const P = of(who),
      t = now();
    for (const [id, at] of P.notes) if (t - at > HOUR) P.notes.delete(id);
    P.notes.set(note, t);
    poke(P.email);
  }
  /** Boards of theirs were saved: the open pages hear which versions there are now, once for several saves in a row, and ask for what they don't have (desk/boards/hearing.js). stamps(): [{ id, version }]. */
  function saved(who, stamps) {
    const P = people.get(String(who).toLowerCase());
    if (!P?.pages.size || P.saves) return;
    P.saves = true;
    after(() => {
      P.saves = false;
      const all = Object.fromEntries(stamps().map((b) => [b.id, b.version]));
      for (const tell of [...P.pages.keys()]) safely(() => tell(all, 'saved'));
    });
  }
  function add(call, state) {
    if (!call.who) return;
    const P = of(call.who),
      t = now(),
      minute = Math.floor(t / MINUTE),
      c = connIn(P, call.conn);
    c.says = plain(call.says, 80) || c.says;
    if (state !== 'refused') c.minutes.set(minute, (c.minutes.get(minute) || 0) + 1);
    for (const m of c.minutes.keys()) if (m <= minute - 60) c.minutes.delete(m);
    P.calls.unshift({
      n: ++count,
      id: call.id,
      conn: call.conn,
      title: plain(call.title, 60),
      effect: call.effect,
      state,
      at: t,
    });
    P.calls.length = Math.min(P.calls.length, KEEP);
    poke(P.email);
  }
  const begin = (call) => add(call, 'running');
  const look = (call) => {
    if (!call.who) return;
    add(call, call.ended || 'done');
    const P = of(call.who);
    over(P, P.calls[0]);
  };
  /** The end of one names no one: its id is enough, and random. */
  function end({ id, ended }) {
    for (const P of people.values()) {
      const c = P.calls.find((x) => x.id === id && x.state === 'running');
      if (c) {
        c.state = ended || 'done';
        c.done = now();
        over(P, c);
        return poke(P.email);
      }
    }
  }

  /** What a person's pages show. Two connections of one program are told apart by a number, in the order they were made. */
  function state(email) {
    const e = String(email).toLowerCase(),
      P = people.get(e),
      t = now(),
      minute = Math.floor(t / MINUTE),
      known = connections(e),
      asks = new Set(waiting(e).map((x) => x.conn)),
      set = rules(e),
      apart = others(e);
    // A connection that was ended may still call until its last pass runs out, within the hour. One from before connections had ids has none here.
    const ids = [...new Set([...known.map((k) => k.conn), ...(P ? P.conns.keys() : [])])],
      itsOf = (conn) => word(known.find((k) => k.conn === conn)?.name) || guess(P?.conns.get(conn)?.says || '');
    const names = namesOf(ids.map((conn) => ({ conn, label: set[conn]?.label, its: itsOf(conn) })));
    const list = ids
      .map((conn) => {
        const k = known.find((x) => x.conn === conn),
          c = P?.conns.get(conn),
          mine = set[conn] || {};
        return {
          conn,
          name: names.get(conn),
          ...(mine.label ? { label: mine.label } : {}),
          kind: kindOf(itsOf(conn)),
          ...(c?.at && t - c.at.t < NEAR ? { at: { board: c.at.board, card: c.at.card, until: c.at.t + NEAR } } : {}),
          hour: [...(c?.minutes || [])].reduce((sum, [m, x]) => sum + (m > minute - 60 ? x : 0), 0),
          ...(k ? { since: k.since } : { ended: true }),
          ...(mine.paused ? { paused: mine.paused } : {}),
          ...(mine.perHour ? { perHour: mine.perHour } : {}),
          ...(mine.next ? { next: mine.next } : {}),
          ...(asks.has(conn) ? { waiting: true } : {}),
        };
      })
      .filter(
        (x) => !x.ended || x.hour || x.waiting || (P?.calls || []).some((k) => k.conn === x.conn && t - k.at < HOUR),
      );
    const calls = (P?.calls || [])
      .filter((c) => list.some((x) => x.conn === c.conn))
      .slice(0, SHOWN)
      .map(({ id, ...c }) => ({ ...c, state: c.state === 'running' && t - c.at > STUCK ? 'unknown' : c.state }));
    return {
      now: t,
      ...(t - started < HOUR ? { from: started } : {}),
      connections: list,
      calls,
      ...(P?.notes.size ? { notes: Object.fromEntries(P.notes) } : {}),
      ...(halted(e) ? { halted: halted(e) } : {}),
      name: nameOf(e),
      pages: [...(P?.pages.values() || [])],
      computers: computers(e),
      ...((l) => (l.length ? { lent: l } : {}))(safely(() => lent(e)) || []),
      asked: asked(e).map(({ at, ...a }) => a),
      quiet: quiet(e),
      more: more(e),
      access: access(e),
      apps: apps()?.asks(e) ?? [],
      appSessions: apps()?.sessions(e) ?? [],
      appSkips: apps()?.skips(e) ?? [],
      yolo: apps()?.yoloUntil(e) ?? 0,
      gate: safely(() => gate(e)) ?? null,
      presses: safely(() => presses(e)) ?? null,
      code: safely(() => code(e)) ?? null,
      doing: safely(() => doing(e)) ?? [],
      sent: sent(e).map(({ at, ...s }) => s),
      ...(apart.length ? { others: apart } : {}),
      ...(outs ? { outs: safely(() => outs().state(e)) || {} } : {}),
    };
  }
  /** Hear of every change, beginning with how it is now. on: the kind of device the page is on. Answers how to stop, or null when too many pages listen. */
  function watch(email, tell, on = '') {
    const P = of(email);
    if (P.pages.size >= MOST_PAGES) return null;
    const page = { id: ++pageCount, on };
    P.pages.set(tell, page);
    tell({ ...state(P.email), me: page.id });
    if (P.pages.size > 1) poke(P.email); // their other pages show this one
    const stop = () => {
      P.pages.delete(tell);
      poke(P.email);
      if (!P.pages.size) {
        clearTimeout(P.timer);
        P.timer = null;
      }
    };
    stop.again = () => tell({ ...state(P.email), me: page.id });
    return stop;
  }
  /** What an AI is called where its name may leave Hetu: the one the person gave it, or a number. Never the program's own. */
  function calledBy(email, conn) {
    const e = String(email).toLowerCase(),
      n = connections(e).findIndex((k) => k.conn === conn) + 1;
    return rules(e)[conn]?.label || (n ? `AI ${n}` : 'An AI');
  }
  /** The connections that can be let into something, by the names the desk has for them. */
  const callable = (email) =>
    state(email)
      .connections.filter((c) => !c.ended && /^c-/.test(c.conn))
      .map(({ conn, name }) => ({ conn, name }));
  return { calledBy, callable, begin, look, end, refused, poke, touched, wrote, saved, state, watch };
}

/** The kind of device a page is on, by what its browser says. One of these words, never the browser's own. */
export function deviceOf(agent) {
  const a = String(agent || '');
  return /iPhone/.test(a)
    ? 'iPhone'
    : /iPad/.test(a)
      ? 'iPad'
      : /Android/.test(a)
        ? 'Android'
        : /Macintosh/.test(a)
          ? 'Mac'
          : /Windows/.test(a)
            ? 'Windows'
            : /Linux|CrOS/.test(a)
              ? 'Linux'
              : '';
}
