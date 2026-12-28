// The card an agent is working on: the desk draws a ring round it with what's being done (desk/agents/working.js). The card goes on as it was,
// on its last version. A mark allows nothing, and it never holds up Fran.
//
// The marks are also the list of who works on what, and whose turn it is. One agent at a time changes a custom card's code, and the turn is for
// the code, so for every copy of the card. Whoever has a mark there has the turn. Another agent's new code is refused meanwhile (refuses), and
// it stands in line. The next one has a minute to come for its turn before anyone else may take it. An agent of ours, a Work chat (agent.js),
// hears of it by itself; one that's connected from outside can't be called, and has to ask again. All chats of one AI app share a connection, so
// they can't be told apart here: from_version is what keeps those from undoing each other's work.
//
// Hetu marks a custom card by itself (starts), so no agent has to remember to: when an agent reads its code to change it (artifact_get asks
// what the reading is for), tests new code for it, or puts new code in. Those marks say so in Hetu's own words. With card_working
// (../../src/boards.js) an agent marks any other card, or says it in words of its own.
//
// A mark goes with the agent's update of the card, unless the new code had a problem to fix, when the agent says it's done, when Fran
// clears it, or by itself after ten minutes without a sign of work. In memory only: a restart forgets it.
import crypto from 'node:crypto';

const LASTS = 10 * 60_000,
  QUIET = 60_000,
  MOST = 8,
  KEPT_FREE = 60_000, // for the next in line
  MOST_IN_LINE = 8,
  CARD = /^[\w-]{1,64}$/,
  MAX_DOING = 60;
/** What a mark Hetu puts there says, after the agent's name. */
const SAYS = {
  change: 'is changing this card',
  test: 'is testing new code for this card',
  update: 'is putting new code in this card',
  fix: 'is fixing this card',
};
/** What makes a new version of an artifact (made.js). */
const NEW_CODE = ['code', 'restore_version', 'inlets', 'outlets', 'hosts'];
class No extends Error {}
/** Cards where Fran gives a yes: an agent's words don't belong beside that question. */
const YES = ['ask', 'key', 'send'];
// The desk shows an agent's words in quotes, so nothing that looks like a quote mark may be in them, or they could seem to end there and
// go on as Hetu's own. Only what's listed gets through: letters that show, digits, simple signs and pictures.
const REST =
  /[^\p{L}\p{M}\p{N}\p{Extended_Pictographic} .,:;!?()/&+%#·…–-]|\p{Default_Ignorable_Code_Point}|[\u02b0-\u02ff\u07f4\u07f5\ua78b\ua78c\u1426\u144a]/gu;
const whole = new Intl.Segmenter('en', { granularity: 'grapheme' });
/** An agent's words, for one line on the desk. */
export function words(v) {
  if (typeof v !== 'string') return '';
  // An apostrophe inside a word goes without leaving a gap; the rest leaves one. A mark stays only on a letter (by itself some look like a quote), three at most.
  const t = v
    .slice(0, 2000)
    .normalize('NFC')
    .replace(/(\p{L})['’](?=\p{L})/gu, '$1')
    .replace(REST, ' ')
    .replace(/(?<![\p{L}\p{M}])\p{M}+/gu, '')
    .replace(/(\p{M}{3})\p{M}+/gu, '$1')
    .replace(/\s+/g, ' ')
    .trim();
  let out = '';
  for (const { segment } of whole.segment(t)) {
    if (out.length + segment.length > MAX_DOING) break;
    out += segment;
  }
  return /[\p{L}\p{N}]/u.test(out) ? out.trim() : '';
}

export function makeWorking({ desk, now = Date.now }) {
  // email → Map(card → { doing, own, conn, at, cleared, made, who, job, since }). own: doing is Hetu's words, not the agent's. made: the custom card's code.
  // who: whose turn that is, the connection, or one Work chat of ours. job: the piece of work, which its changes remember (jobs.js).
  const people = new Map(),
    lines = new Map(), // email → Map(code → { line: [{ who, conn, at }], freed: when the last turn ended })
    hears = [];
  const lineOf = (email, made, make = false) => {
    const e = String(email).toLowerCase();
    if (!lines.has(e)) lines.set(e, new Map());
    const all = lines.get(e);
    for (const [k, x] of all) {
      x.line = x.line.filter((w) => now() - w.at <= LASTS);
      if (!x.line.length) all.delete(k);
    }
    if (make && !all.has(made)) all.set(made, { line: [], freed: 0 });
    return all.get(made);
  };
  /** A mark goes, and with an artifact's last one its turn: whoever is next hears of it. */
  function drop(email, all, card, when = now()) {
    const { made } = all.get(card);
    all.delete(card);
    freed(email, all, made, when);
  }
  function freed(email, all, made, when) {
    const l = made && lineOf(email, made);
    if (!l || [...all.values()].some((m) => m.made === made && !m.cleared)) return;
    l.freed = when;
    for (const fn of hears) setImmediate(fn, String(email).toLowerCase());
  }
  const of = (email) => {
    const e = String(email).toLowerCase();
    if (!people.has(e)) people.set(e, new Map());
    const all = people.get(e);
    for (const [card, m] of all) {
      if (now() - (m.cleared || m.at) <= LASTS) continue;
      if (m.cleared) all.delete(card);
      else drop(email, all, card, m.at + LASTS);
    }
    return all;
  };
  /** What the desk shows: [{ card, doing, own, conn, made, waits }]. conn: which AI, for its icon (desk/agents/who.js). made: its code, when it's a
   *  custom card. waits: the AIs in line for it, the next one first. */
  const marks = (email) =>
    [...of(email)]
      .filter(([, m]) => !m.cleared)
      .map(([card, m]) => {
        const waits = (m.made && lineOf(email, m.made)?.line) || [];
        return {
          card,
          doing: m.doing,
          ...(m.own ? { own: true } : {}),
          conn: m.conn,
          ...(m.made ? { made: m.made } : {}),
          ...(waits.length ? { waits: waits.map((w) => w.conn) } : {}),
        };
      });
  /** Fran cleared this agent's mark on the card a moment ago, so it should ask. For another agent the card is free. */
  const justCleared = (m, conn) => !!m?.cleared && m.conn === conn && now() - m.cleared <= QUIET;

  // ---------- turns ----------
  const holder = (all, made) => [...all.values()].find((m) => m.made === made && !m.cleared);
  /** Whether somebody else has the turn, or is next and still has time to come for it. */
  function taken(email, made, who) {
    const h = holder(of(email), made);
    if (h) return h.who !== who;
    const l = lineOf(email, made);
    return !!l && l.line[0].who !== who && now() - l.freed < KEPT_FREE;
  }
  /** Stand in line, or stay there. Answers the place, from 1, or 0 when the line is full. */
  function wait(email, made, who, conn) {
    const l = lineOf(email, made, true),
      had = l.line.find((w) => w.who === who);
    if (had) had.at = now();
    else if (l.line.length < MOST_IN_LINE) l.line.push({ who, conn, at: now() });
    return l.line.findIndex((w) => w.who === who) + 1;
  }
  function leave(email, made, who) {
    const l = lineOf(email, made);
    if (l) l.line = l.line.filter((w) => w.who !== who);
  }
  const waitsNote = (place) =>
    `Another agent is changing this card now, and one at a time does. ${place ? `You’re number ${place} in line` : 'The line is full'}. Hetu refuses new code from you until it’s your turn, so do something else and read the card again with for: "change" in a few minutes. If you don’t need it any more, call card_working with done: true. Fran can end the other’s turn with the cross on the card’s mark.`;
  /** For a Work chat of ours, before it begins on a custom card: whether it has to wait, and then it's in line. */
  function mustWait(email, made, who, conn) {
    if (!taken(email, made, who)) return false;
    wait(email, made, who, conn);
    return true;
  }
  /** Why an agent's new code isn't taken now, or ''. Asked after starts, which gives it the turn when that's free. */
  const refuses = (email, name, args, conn = '') => {
    const made = work(name, args) === 'update' ? idOf(args) : '';
    return made && cardsOf(email, made).length && taken(email, made, conn)
      ? `Nothing was saved. ${waitsNote(wait(email, made, conn, conn))}`
      : '';
  };
  /** What a mark on a custom card says of its turn. */
  const turnOf = (had, made, who, job) =>
    made
      ? {
          made,
          who,
          job: had?.who === who && had.job ? had.job : job || `j-${crypto.randomBytes(8).toString('hex')}`,
          since: had?.who === who && had.since ? had.since : now(),
        }
      : {};
  /** The piece of work an agent has under way on this code: its id, or ''. */
  const jobOf = (email, made, who) => {
    const h = holder(of(email), made);
    return h?.who === who ? h.job : '';
  };
  const CLEARED = 'Fran just cleared the mark on this card. Leave it off, and ask Fran before you change the card.',
    OTHERS = 'Another agent has marked this card as being worked on. Ask Fran before you change it.';
  const count = (all, conn) => [...all.values()].filter((m) => m.conn === conn && !m.cleared).length;

  function mark(email, a, conn, who, job) {
    const id = String(a.card ?? ''),
      all = of(email),
      b = CARD.test(id) && desk.list(email).find((x) => x.layout.panes.some((p) => p.id === id));
    if (!b || desk.isLocked(email, b.id))
      throw new No('There’s no card by that id on Fran’s boards. board_get shows them.');
    if (YES.includes(b.layout.panes.find((p) => p.id === id).app))
      throw new No('Fran gives a yes on this card, so it can’t be marked.');
    const had = all.get(id),
      p = b.layout.panes.find((x) => x.id === id),
      made = p.app === 'made' ? p.made : '',
      mine = had && had.conn === conn;
    if (a.done === true) {
      if (made) leave(email, made, who);
      // With the turn over, its marks on the copies go too.
      if (mine && !had.cleared)
        for (const [card, m] of [...all])
          if (card === id || (made && m.made === made && m.who === who && !m.cleared)) drop(email, all, card);
      return { card: id, working: false };
    }
    const doing = words(a.doing);
    if (!doing)
      throw new No('doing is needed: a few plain words on what you’re changing, for Fran to read on the card.');
    if (justCleared(had, conn)) return { card: id, working: false, next: CLEARED };
    if (made && taken(email, made, who))
      return { card: id, working: false, next: waitsNote(wait(email, made, who, conn)) };
    if (had && !had.cleared && !mine) return { card: id, working: false, next: OTHERS };
    if ((!had || had.cleared) && count(all, conn) >= MOST)
      throw new No(`${MOST} cards at a time. Mark the ones you’re changing now.`);
    all.set(id, { doing, conn, at: now(), cleared: 0, ...turnOf(holder(all, made), made, who, job) });
    if (made) leave(email, made, who);
    return {
      card: id,
      working: true,
      next: 'The desk shows it within a few seconds. It goes when you update the card’s code, or after ten minutes. Call again if you need longer, and with done: true if you stop.',
    };
  }
  /** card_working, as this person. conn: the agent's connection. who, job: for a Work chat of ours, which one, and what for.
   *  Answers { status, ...result } or { status, message }. */
  function tool(email, args, conn = '', who = conn, job = '') {
    try {
      return { status: 200, ...mark(email, args && typeof args === 'object' ? args : {}, conn, who, job) };
    } catch (e) {
      if (e instanceof No) return { status: 400, message: e.message };
      throw e;
    }
  }
  const idOf = (args) => (typeof args?.artifact === 'string' ? args.artifact.trim() : '');
  /** The cards of an artifact, on every board that isn't locked. */
  const cardsOf = (email, artifact) =>
    desk
      .list(email)
      .filter((b) => !desk.isLocked(email, b.id))
      .flatMap((b) => b.layout.panes)
      .filter((p) => p.app === 'made' && p.made === artifact)
      .map((p) => p.id);
  /** What an agent's tool is about to do to a custom card's code, as in SAYS, or ''. */
  const work = (name, a) =>
    !idOf(a)
      ? ''
      : name === 'artifact_get' && a.for === 'change'
        ? 'change'
        : name === 'artifact_test' && a.code !== undefined && a.test === undefined
          ? 'test'
          : name === 'artifact_update' && NEW_CODE.some((k) => a[k] !== undefined)
            ? 'update'
            : '';
  /** An agent's tool is about to run. When it's work on a custom card, its cards are marked, all of them, since a change goes to all.
   *  A mark the agent has there keeps its words. After Fran cleared one, Hetu puts none back for ten minutes. Answers what the agent
   *  should know before it goes on, or ''. */
  function starts(email, name, args, conn = '') {
    const a = args && typeof args === 'object' ? args : {},
      artifact = idOf(a);
    const is = work(name, a);
    if (!is) return '';
    const all = of(email),
      its = is === 'change' ? words(a.doing) : '';
    const cards = cardsOf(email, artifact);
    if (cards.some((card) => justCleared(all.get(card), conn))) return CLEARED;
    if (taken(email, artifact, conn))
      return is === 'test' ? OTHERS : is === 'update' ? '' : waitsNote(wait(email, artifact, conn, conn));
    const turn = turnOf(holder(all, artifact), artifact, conn);
    for (const card of cards) {
      const had = all.get(card);
      if (had?.cleared && had.conn === conn) continue;
      if ((!had || had.cleared) && count(all, conn) >= MOST) continue;
      all.set(
        card,
        had && !had.cleared && !its
          ? { ...had, ...turn, at: now() }
          : { ...(its ? { doing: its } : { doing: SAYS[is], own: is }), conn, at: now(), cleared: 0, ...turn },
      );
      leave(email, artifact, conn);
    }
    return '';
  }
  /** An agent's tool ran. A change to a card, or taking it off, ends that agent's marks on it, unless its new code had a problem that the
   *  agent may go on to fix (broken.js). A mark that was only for putting code in goes too when Hetu didn't take the code. */
  function did(email, name, r, conn = '', args = null) {
    if (!['artifact_update', 'board_set_card', 'board_swap_card', 'board_remove_card'].includes(name)) return;
    const all = of(email),
      ok = r.status === 200,
      fix = ok && !!r.problem && !r.ask_first;
    const cards =
      name === 'artifact_update'
        ? cardsOf(email, ok ? r.artifact : idOf(args))
        : [ok && (name === 'board_remove_card' ? r.removed : r.card)];
    for (const card of cards) {
      const m = all.get(card);
      if (!m || m.conn !== conn || m.cleared || (!ok && m.own !== 'update')) continue;
      if (fix) all.set(card, { ...m, doing: SAYS.fix, own: 'fix', at: now() });
      else drop(email, all, card);
    }
  }
  /** Fran clears a card's mark on the desk, and with it the agent's turn, so the marks on its copies go too. That agent can't put it back for a
   *  minute, nor Hetu by itself for ten. */
  function clear(email, card) {
    const all = of(email),
      m = all.get(String(card));
    if (m && !m.cleared) {
      for (const x of all.values())
        if (x === m || (m.made && x.made === m.made && x.who === m.who)) x.cleared ||= now();
      freed(email, all, m.made, now());
    }
    return { status: 200, working: marks(email) };
  }
  /** fn(email): somebody's turn ended while others wait. */
  const onFree = (fn) => hears.push(fn);
  return { tool, starts, refuses, did, clear, marks, cardsOf, taken, mustWait, jobOf, onFree };
}
