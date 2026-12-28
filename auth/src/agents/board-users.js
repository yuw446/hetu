// Who may do what on one board: a line for all of a person's agents, and one for each agent that has its own. For now a board's users are its owner's
// own agents. What there is to allow is in desk/agents/user-levels.js, and which tool takes what in tool-kinds.js. The window is desk/agents/board-users.js.
//
// - Without a line everything is as it was: "Ask before AIs change my boards", Auto allow and the rest. A line counts before those two.
// - An agent's own line counts before the group's. It belongs to its connection. A new connection of a program that has a stricter line here
//   takes that one over, until it's given one itself, so connecting again is no way out. A looser one never goes along. The same for a copy of a board.
// - Nothing else is loosened: a private or locked card, a closed board, a pause and Stop everything hold whatever a line says.
// - A call that doesn't say whose it is gets the least that any line here allows.
// - It's looked at as a call begins (around), and again where a board is saved (atSave), since a call can take a while.
// - The line for ALL boards counts where a board has none, before those two switches. An agent's own one there also holds where a board has only the group's.
//   An AI that was connected after the group's was set asks first, until it's given a line or that one is set again.
// - The other half of a line is what a step may lead to (step-leads.js). A line from before there was one has none, and then that's as it was.
// - No tool reads or sets a line. The desk's page does, with a fresh check for that board, that user and that level each time it allows more.
import { AsyncLocalStorage } from 'node:async_hooks';
import { ALL, GROUP, MAY, least } from '../../desk/agents/user-levels.js';
import { notesOf } from '../../desk/cards/open-rules.js';
import { SYSTEM } from '../../desk/cards/system-rules.js';
import { NO_TRAIL } from '../system/trail.js';
import { makeOrigins } from '../boards/origin.js';
import { CONN as CHATS } from './agent.js';
import { STEP_TOOLS } from './board-tools.js';
import { makeChatReaders } from './chat-readers.js';
import { ASKING, KEYS, lineFor, lineIn, more, ruleOf, strictest, word } from './board-rules.js';
import { saysNo } from './step-kinds.js';
import { CANT_WAIT, makeStepLeads } from './step-leads.js';
import { doesOf } from './tool-kinds.js';

const CONN = /^c-[0-9a-f]{16}$/,
  CAN_WAIT = new Set([...STEP_TOOLS, 'artifact_make', 'artifact_update', 'board_move_cards']), // what board-gate.js can keep until it's applied
  NOT = {
    chats: 'write in the chats of',
    use: 'use the cards of',
    notes: 'write in the notes of',
    change: 'change the cards and cords of',
    add: 'add cards to',
  };

/** still(email, conn): whether it's connected and not paused. usual(email, conn): 'ask' or 'yes', what counts for changes where no line is; conn '' for agents in all, Work chats too: 'ask' as soon as one kind has to.
 *  program(email, conn): what its program calls itself. onWish(email, id): { board, card } of a message, or null. lowered(email, board, conns): it allows less there now.
 *  since(email, conn): when it was connected. kindsOf(email, tool, args): what a step may lead to (step-kinds.js). */
export function makeBoardUsers({
  db,
  desk,
  still,
  usual,
  isOwner = () => false,
  program = () => '',
  since = () => 0,
  kindsOf = () => [],
  onWish = () => null,
  lowered = () => {},
  told = () => {},
  trail = NO_TRAIL,
  now = Date.now,
}) {
  makeOrigins({ db }); // its tables
  /** Which of them may read a board's own chat. Here since it's set in the same window and ends with the rest. */
  const readers = makeChatReaders({ db, desk, still, isOwner, trail, now, told });
  // who: 'agents' or a connection. level: one of LEVELS, or '' and then may says each. name: its program's, for a connection that comes in its place.
  db.exec(`CREATE TABLE IF NOT EXISTS desk_board_users (email TEXT NOT NULL, board TEXT NOT NULL, who TEXT NOT NULL, level TEXT NOT NULL, may TEXT NOT NULL,
    name TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (email, board, who))`);
  // leads: what it may lead to, by kind, or '' for a line from before there was that.
  if (!db.prepare("SELECT 1 FROM pragma_table_info('desk_board_users') WHERE name = 'leads'").get())
    db.exec("ALTER TABLE desk_board_users ADD COLUMN leads TEXT NOT NULL DEFAULT ''");
  const q = {
    any: db.prepare('SELECT 1 FROM desk_board_users WHERE email = ? LIMIT 1'),
    mark: db.prepare('SELECT COUNT(*) AS n, MAX(at) AS at FROM desk_board_users WHERE email = ?'),
    of: db.prepare('SELECT * FROM desk_board_users WHERE email = ? AND board = ? ORDER BY at'),
    all: db.prepare('SELECT * FROM desk_board_users WHERE email = ? ORDER BY at'),
    put: db.prepare('INSERT OR REPLACE INTO desk_board_users VALUES (?, ?, ?, ?, ?, ?, ?, ?)'),
    drop: db.prepare('DELETE FROM desk_board_users WHERE email = ? AND board = ? AND who = ?'),
    from: db.prepare(`SELECT t.id FROM desk_origins o JOIN desk_tags t ON t.email = o.email AND t.kind = 'board' AND t.tag = o.tag
      WHERE o.email = ? AND o.board = ? AND t.id != o.board`),
  };
  const low = (email) => String(email).toLowerCase(),
    calls = new AsyncLocalStorage(); // the call that's under way: { e, conn, kinds, boards, through }
  const read = (r) => ({
      who: r.who,
      at: r.at,
      name: r.name,
      ...(r.level ? { level: r.level } : { may: JSON.parse(r.may) }),
      ...(r.leads ? { leads: JSON.parse(r.leads) } : {}),
    }),
    linesOf = (e, board) => q.of.all(e, String(board)).map(read);

  // ---------- what counts ----------
  /** What this caller may do on a board, each of MAY as no, ask, as or yes, what it may lead to, and whose line says so (skip: as if that one had none): 'own', 'twin', 'copy', 'agents', 'new', or ''. all: it's the line for all boards. */
  function verdict(e, conn, board, seen = new Set(), skip = '') {
    const lines = linesOf(e, board).filter((l) => l.who !== skip),
      from = q.from.all(e, String(board)).map((r) => r.id),
      whole = board === ALL;
    seen.add(String(board));
    if (!conn) {
      const rules = [ruleOf(null), ...lines.map(ruleOf), ...(whole ? [] : [verdict(e, conn, ALL)])];
      for (const b of from) if (!seen.has(b)) rules.push(verdict(e, conn, b, seen));
      return { ...strictest(...rules), by: lines.length ? 'agents' : '' };
    }
    const own = lines.find((l) => l.who === conn);
    if (own) return { ...ruleOf(own), by: 'own' };
    const group = lines.find((l) => l.who === GROUP) || null,
      wide = whole ? null : verdict(e, conn, ALL);
    let is = group || !wide ? { ...ruleOf(group), by: group ? 'agents' : '' } : { ...wide, all: true };
    const tighten = (other, how) => {
      const next = strictest(is, other);
      if (more(is, next)) is = { ...next, by: how };
    };
    if (group && wide && ['own', 'twin'].includes(wide.by)) tighten(wide, 'wide');
    if (whole && group && conn !== GROUP && since(e, conn) > group.at) tighten(ASKING, 'new');
    const name = program(e, conn);
    if (name) for (const l of lines) if (l.who !== GROUP && l.name === name) tighten(ruleOf(l), 'twin');
    if (!group) for (const b of from) if (!seen.has(b)) tighten(verdict(e, conn, b, seen), 'copy');
    return is;
  }
  const leads = makeStepLeads({ kindsOf, leadsAt: (e, conn, board) => verdict(e, conn, board).leads });
  /** The same with 'as' said out: what it comes to today. */
  const plainly = (e, conn, may) =>
    Object.fromEntries(
      KEYS.map((k) => [k, may[k] !== 'as' ? may[k] : MAY[k].asks ? usual(e, conn === GROUP ? '' : conn) : 'yes']),
    );
  /** What counts for this one without its line, for as long as a line lasts: 'as' where something else says that can change any day, the switches elsewhere or
   *  the group's line. So an agent's own yes is more than that, also while those allow the same. Seeing to chats, cards and notes is a yes unless a line says no. */
  const without = (e, board, who) => {
      const is = verdict(e, who, board, new Set(), who);
      return { may: lasting(is.may, who !== GROUP || board !== ALL), leads: is.leads };
    },
    lasting = (may, lent) =>
      Object.fromEntries(
        KEYS.map((k) => [
          k,
          !MAY[k].asks && may[k] === 'as' ? 'yes' : MAY[k].asks && lent && may[k] === 'yes' ? 'as' : may[k],
        ]),
      );

  // ---------- which boards a call is about ----------
  /** Every text in the arguments that could be an id. */
  function texts(v, out = new Set(), deep = 0) {
    if (typeof v === 'string') {
      const t = v.trim();
      if (t.length <= 100) for (const x of [t, ...t.split('.')]) out.add(x);
    } else if (v && typeof v === 'object' && deep < 6) for (const x of Object.values(v)) texts(x, out, deep + 1);
    return out;
  }
  /** Boards that this card's cords lead into, through the cards that stand for them. */
  function inside(all, b, card) {
    const seen = new Set([card]),
      out = [];
    for (const id of seen) {
      const p = b.layout.panes.find((x) => x.id === id),
        into = p?.board && all.find((x) => x.id === p.board);
      if (into && !out.includes(into)) out.push(into);
      for (const c of b.layout.cables) if (c.from === id) seen.add(c.to);
    }
    return out;
  }
  function boardsOf(e, tool, a, does, boardOf) {
    const all = desk.all(e),
      ids = texts(a),
      out = new Set(),
      named = does.on === 'board' || a.board !== undefined ? boardOf(e, a.board) : null;
    if (named) out.add(named.id);
    const other = does.to && a.to !== undefined ? boardOf(e, a.to) : null;
    if (other) out.add(other.id);
    for (const id of ['wish', 'message'].map((k) => a[k]).filter((x) => typeof x === 'string')) {
      const at = onWish(e, id);
      if (at) out.add(at.board);
    }
    const here = named && all.find((b) => b.id === named.id),
      on = (b) => b.layout.panes.filter((p) => ids.has(p.id));
    // Two boards may have a card by the same id: then it's the one on the board that was named.
    const mine = new Set(here ? on(here).map((p) => p.id) : []);
    for (const b of all) {
      const cards = on(b).filter((p) => b === here || !mine.has(p.id));
      if (cards.length) out.add(b.id);
      if (does.kinds.includes('change') && b.layout.panes.some((p) => p.made && ids.has(p.made)) && !does.on)
        out.add(b.id);
      if (does.kinds.includes('use') || tool === 'board_cords')
        for (const p of cards) for (const x of inside(all, b, p.id)) out.add(x.id);
    }
    return [...out];
  }

  // ---------- for a call ----------
  const nameOf = (e, board) => desk.all(e).find((b) => b.id === board)?.name || board,
    says = (e, board, kind) =>
      `Fran doesn’t let you ${NOT[kind]} the board “${nameOf(e, board)}”, so nothing was done. Only Fran changes that, on the desk (the board’s shield, Users). Say what you’d do there, and go on without it.`;
  /** Why this call isn't let through, or ''. */
  function stops(e, conn, does, boards) {
    for (const b of boards) {
      const { may } = verdict(e, conn, b);
      for (const k of does.kinds) if (may[k] === 'no') return says(e, b, k);
    }
    return '';
  }
  /** What counts for a step on this board: 'ask', 'yes', or 'as' where nothing was set. The strictest of what the tool takes. */
  const wants = (email, conn, tool, a, board) => {
    const { may } = verdict(low(email), whose(conn), board),
      { is } = leads.held(low(email), whose(conn), tool, a, [board]);
    return least(...doesOf(tool, a).kinds.map((k) => may[k]), is || 'yes');
  };
  /** What a call takes and where: { no, does, boards, ask }. no: why it isn't let through, or ''. ask: the kind of thing it could lead to that wants a yes, where it can't wait as a change to a board. boardOf(email, want): the board a call means. */
  function weigh(e, conn, tool, a, boardOf) {
    const does = q.any.get(e) ? doesOf(tool, a) : { kinds: [] };
    if (!q.any.get(e)) return { no: '', does, boards: [], ask: '' };
    const boards = does.kinds.length ? boardsOf(e, tool, a, does, boardOf) : [],
      { is, kind } = leads.held(e, conn, tool, a, boards),
      no = stops(e, conn, does, boards) || (is === 'no' ? saysNo(kind) : '');
    if (no || does.soft || CAN_WAIT.has(tool)) return { no, does, boards, ask: '' };
    const b = boards.find((x) => does.kinds.some((k) => verdict(e, conn, x).may[k] === 'ask'));
    return {
      no: b
        ? `Fran wants to see changes to the board “${nameOf(e, b)}” first, and this one can’t wait for a yes, so nothing was done. Say what you’d do, and go on without it.`
        : '',
      does,
      boards,
      ask: is === 'ask' ? kind : '',
    };
  }
  const plain = (args) => (args && typeof args === 'object' ? args : {}),
    whose = (conn) => (CONN.test(conn ?? '') ? conn : '');
  /** Why this call isn't let through, or ''. */
  const stopped = (email, conn, tool, args, boardOf) => weigh(low(email), whose(conn), tool, plain(args), boardOf).no;
  /** The kind of thing this call could lead to that wants a yes first, or '' (app-tools.js puts the question). */
  const mustAsk = (email, conn, tool, args, boardOf) => weigh(low(email), whose(conn), tool, plain(args), boardOf).ask;
  /** The same, and then go() makes the call. */
  function around(email, conn, tool, args, boardOf, go) {
    const e = low(email),
      a = plain(args),
      { no, does, boards } = weigh(e, whose(conn), tool, a, boardOf);
    if (no) return { status: 403, message: no };
    return q.any.get(e) ? calls.run({ e, conn: whose(conn), kinds: does.kinds, boards, tool, a }, go) : go();
  }
  /** What's done in fn was seen by its owner, or is only tried out. */
  const through = (fn) => calls.run({ ...(calls.getStore() || { kinds: [] }), through: true }, fn);
  /** Just before an agent's change to a board is kept: why not, or ''. It may be a while since the call began. */
  function atSave(email, board) {
    const c = calls.getStore();
    if (!c?.e || c.e !== low(email)) return '';
    const { may } = verdict(c.e, c.conn, board);
    for (const k of c.kinds) if (may[k] === 'no' || (may[k] === 'ask' && !c.through)) return says(c.e, board, k);
    return ledTo(c, [board]);
  }
  /** Why a call that's under way may not go on, by what it could lead to now. */
  function ledTo(c, boards) {
    if (!c.tool) return '';
    const { is, kind } = leads.held(c.e, c.conn, c.tool, c.a, boards);
    return is === 'no' ? saysNo(kind) : is === 'ask' && !c.through && CAN_WAIT.has(c.tool) ? CANT_WAIT : '';
  }
  /** The same for all the boards that the call was about, right before a tool does its work: what it fetched first can have taken a while. */
  function again() {
    const c = calls.getStore();
    return c?.e ? stops(c.e, c.conn, { kinds: c.kinds }, c.boards) || ledTo({ ...c, through: true }, c.boards) : '';
  }
  /** What Work chats may do to a board: they're agents of the owner's too, on their own computer, so the group's line counts for them (board-offers.js). */
  const ofChats = (email, board, steps = []) => {
    const e = low(email),
      { may } = verdict(e, GROUP, board),
      led = steps.map((s) => leads.held(e, GROUP, s.tool, s.args, [board]).is || 'yes');
    return least(may.change, may.add, ...led);
  };
  /** Why one of these steps may not be done on a board any more, by its owner's yes either, or ''. */
  function stepsStop(email, conn, board, steps) {
    const e = low(email);
    if (!q.any.get(e)) return '';
    for (const s of steps) {
      const no = stops(e, conn, doesOf(s.tool, s.args), [board]),
        { is, kind } = leads.held(e, conn, s.tool, s.args, [board]);
      if (no || is === 'no') return no || saysNo(kind);
    }
    return '';
  }
  /** Whether Work chats may suggest changes to a note: not where a board that has it says no to notes. Each of them waits for a press anyway (note-offers.js). */
  const noteOfChats = (email, note) =>
    !q.any.get(low(email)) ||
    desk
      .all(low(email))
      .filter((b) => b.layout.panes.some((p) => notesOf(p).includes(note)))
      .every((b) => verdict(low(email), GROUP, b.id).may.notes !== 'no');
  /** Whether new code for this artifact waits for a press whatever else lets it in: a board it's on is set so for who wrote it, a connection or a Work chat. */
  function codeWaits(email, conn, made) {
    const e = low(email);
    if (!q.any.get(e)) return false;
    return desk
      .all(e)
      .filter((b) => b.layout.panes.some((p) => p.made === made))
      .some((b) =>
        ['no', 'ask'].includes(
          conn === CHATS
            ? ofChats(e, b.id, [{ tool: 'artifact_update', args: { artifact: made, code: '' } }])
            : wants(e, conn, 'artifact_update', { artifact: made, code: '' }, b.id),
        ),
      );
  }
  /** Changes with every line that's set or taken away, so that open pages hear of it. */
  const linesMark = (email) => {
    const { n, at } = q.mark.get(low(email));
    return n ? `${n}.${at}` : undefined;
  };
  const mark = (email) => [linesMark(email), readers.mark(email)].filter(Boolean).join() || undefined;
  /** What Work chats may do where that was set, for the page: { card or board: no, ask or yes }. */
  function chatLevels(email) {
    const e = low(email),
      out = {};
    if (!q.any.get(e)) return out;
    for (const b of desk.list(e)) {
      const is = ofChats(e, b.id);
      if (is !== 'as') for (const id of [b.id, ...b.layout.panes.map((p) => p.id)]) out[id] = is;
    }
    return out;
  }
  /** Who has a line for all boards, which counts before the two switches: 'agents' or a connection each. */
  const wide = (email) => linesOf(low(email), ALL).map((l) => l.who);
  /** When the group's line on a board was set, or 0. */
  const setAt = (email, board) =>
    [board, ALL].map((b) => linesOf(low(email), b).find((l) => l.who === GROUP)?.at).find(Boolean) || 0;
  /** A change to a note, which goes to the notes' own service. on: the ids in the call. Why not, or ''. */
  function noteStops(email, conn, tool, on) {
    const e = low(email);
    if (!q.any.get(e) || !doesOf(tool).kinds.includes('notes')) return '';
    const its = new Set((Array.isArray(on) ? on : []).map(String)),
      boards = desk.all(e).filter((b) => b.layout.panes.some((p) => notesOf(p).some((n) => its.has(n))));
    const at = boards.map((b) => b.id),
      no = stops(e, whose(conn), { kinds: ['notes'] }, at),
      { is, kind } = no || !at.length ? { is: '' } : leads.held(e, whose(conn), tool, { id: [...its] }, at);
    return no || (is === 'no' ? saysNo(kind) : is ? CANT_WAIT : '');
  }
  /** A tool of another app or for people, before the graph makes the call (step-leads.js). Why not, or ''. */
  const elsewhere = (email, conn, tool, args, ask) =>
    q.any.get(low(email)) ? leads.elsewhere(low(email), whose(conn), tool, args, ask) : '';
  /** What counts for connected apps, which are on no board: by kind (app-tools.js). */
  const leadsOff = (email, conn) => verdict(low(email), whose(conn), ALL).leads;
  /** What an agent hears of itself with a board: { you_may }, or nothing where nothing was set. */
  function forAgent(email, conn, board) {
    const e = low(email),
      { may, by } = verdict(e, whose(conn), board);
    if (!by) return {};
    const is = plainly(e, conn || '', may),
      SAY = { no: 'no', ask: 'waits for a yes', yes: 'yes' };
    return { you_may: Object.fromEntries(KEYS.map((k) => [MAY[k].name.toLowerCase(), SAY[is[k]]])) };
  }

  // ---------- for the desk ----------
  const valid = (e, board, who) =>
    board !== SYSTEM &&
    (board === ALL || desk.list(e).some((b) => b.id === board)) &&
    (who === GROUP || (CONN.test(who) && still(e, who)));
  const was = (e, board, who) => linesOf(e, board).find((l) => l.who === who) || null;
  const isNow = (e, board, who) => ((line) => (line ? ruleOf(line) : without(e, board, who)))(was(e, board, who));
  const wouldBe = (e, board, who, line) => (line ? ruleOf(line) : without(e, board, who));
  /** Whether this change allows more than now, and so needs a check that it's them. */
  function loosens(email, b) {
    const e = low(email),
      line = lineIn(b);
    return line !== undefined && more(wouldBe(e, b.board, b.who, line), isNow(e, b.board, b.who));
  }
  /** What the check is for: this board or all of them, this user and this very line, row by row. */
  const ofCheck = (b) => `${b?.board} ${b?.who} ${word(lineIn(b) ?? null)}`;
  function keep(e, board, who, line) {
    if (line)
      q.put.run(
        e,
        board,
        who,
        line.level || '',
        line.may ? JSON.stringify(line.may) : '{}',
        who === GROUP ? '' : program(e, who),
        now(),
        line.leads ? JSON.stringify(line.leads) : '',
      );
    else q.drop.run(e, board, who);
  }
  /** { board, who: 'agents' or a connection, level or may }. level null takes the line away. */
  function set(email, b, checked = {}) {
    const e = low(email),
      line = lineIn(b);
    if (line === undefined) return { status: 400, error: 'That isn’t a level.' };
    if (!valid(e, b.board, b.who))
      return { status: 409, error: 'This board or this agent isn’t here any more, or the agent is paused.' };
    const before = isNow(e, b.board, b.who),
      after = wouldBe(e, b.board, b.who, line),
      entry = {
        do: 'board-users',
        who: e,
        board: b.board,
        whose: b.who,
        was: word(was(e, b.board, b.who), true),
        is: word(line, true),
      };
    const comes = () => {
        const { may, leads: led } = verdict(e, b.who, b.board);
        return { may: plainly(e, b.who, may), leads: led };
      },
      was_ = comes();
    if (more(after, before)) trail.act({ ...entry, ...checked }, 'grant');
    else trail.tell(entry, 'grant');
    keep(e, b.board, b.who, line);
    if (more(was_, comes())) lowered(e, b.board, b.who === GROUP ? null : b.who);
    told(e);
    return { status: 200 };
  }
  /** The lines of a board as the window shows them. from: how it comes that one counts for an agent without a line of its own. */
  function state(email, board, conns) {
    const e = low(email);
    if (!valid(e, board, GROUP)) return null;
    const lines = linesOf(e, board);
    return {
      usual: usual(e, ''),
      group: verdict(e, GROUP, board), // as: what counts elsewhere says
      lines: lines.filter((l) => l.who === GROUP || conns.includes(l.who)).map(({ name, ...l }) => l),
      agents: conns.map((conn) => {
        const { may, leads: led, by, all } = verdict(e, conn, board);
        return { conn, by, ...(all ? { all } : {}), may: plainly(e, conn, may), leads: led };
      }),
    };
  }

  // ---------- what ends ----------
  /** A line that allows more than there'd be without it goes down to that, and what it forbids stays. */
  function lower(e, board, who, why) {
    const line = was(e, board, who);
    if (!line) return;
    const base = without(e, board, who),
      now_ = ruleOf(line);
    if (!more(now_, base)) return;
    const least_ = strictest(now_, base),
      none = !more(base, least_), // nothing it forbids is left, so it needs no line
      may = Object.fromEntries(KEYS.map((k) => [k, least_.may[k] === 'as' ? 'ask' : least_.may[k]])),
      next = none ? null : lineFor({ may, leads: least_.leads });
    keep(e, board, who, next);
    trail.tell(
      { do: 'board-users', who: e, board, whose: who, was: word(line, true), is: word(next, true), why },
      'grant',
    );
    lowered(e, board, who === GROUP ? null : who);
    told(e);
  }
  /** What lines allow beyond what counts elsewhere, for the list of what's allowed: [{ board, who, at }]. */
  const beyond = (email) => {
    const e = low(email),
      boards = new Map([[ALL, ''], ...desk.list(e).map((b) => [b.id, b.name])]);
    return q.all
      .all(e)
      .flatMap((r) =>
        boards.has(r.board) && (r.who === GROUP || still(e, r.who)) && more(ruleOf(read(r)), without(e, r.board, r.who))
          ? [{ board: r.board, name: boards.get(r.board), who: r.who, at: r.at }]
          : [],
      );
  };
  const takeBack = (email, board, who, why = 'person') => lower(low(email), board, who, why);
  /** An agent was paused or disconnected, or with conn undefined everything was stopped: nothing it was given counts on. */
  function endFor(email, conn) {
    const e = low(email);
    // The ones for all boards and the group's first: the others are held against them.
    const wide = (r) => 2 * (r.board === ALL) + (r.who === GROUP);
    for (const r of q.all.all(e).sort((a, b) => wide(b) - wide(a)))
      if (conn === undefined || r.who === conn) lower(e, r.board, r.who, conn ? 'ended' : 'stopped');
    readers.endFor(e, conn);
  }
  return {
    stopped,
    around,
    through,
    atSave,
    again,
    mustAsk,
    elsewhere,
    leadsOff,
    stepsStop,
    wants,
    ofChats,
    noteOfChats,
    codeWaits,
    setAt,
    chatLevels,
    wide,
    mark,
    noteStops,
    forAgent,
    set,
    loosens,
    ofCheck,
    state,
    beyond,
    takeBack,
    endFor,
    readers,
  };
}
