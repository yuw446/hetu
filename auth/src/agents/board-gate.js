// The gate for the AIs on Hetu's MCP: what one would change on a board becomes a suggestion, and nothing on the board changes until the owner applies it.
//
// - It's off until the owner turns it on, and then every connection asks, but those with Auto allow. Only the desk's page sets either
//   (routes/api/ais.js), and no tool reads them. Auto allow belongs to one connection: it ends with it, when it's paused, and when everything is stopped.
//   For a day after a connection read from a connected app (app-after.js) its changes ask all the same.
// - A call becomes a step, tried out at once (board-play.js), so the MCP's rules answer it as ever. The steps for one board gather in one suggestion.
//   A card that a step makes goes by "step3" in the calls after it, also once it's applied.
// - An Apply is for the steps that were on the screen: those that came since wait on as the next suggestion. The stamp says what was read.
// - A new custom card is made off the board, and what's suggested is to put it there. New code for a card on a board waits on that card, with the
//   "Use it" there is (made-drafts.js). What makes a new board changes nothing that's there, so it goes through, and so does whatever isn't about boards.
// - What the owner said yes to by itself (access.js) isn't asked for again: that one call goes through.
import crypto from 'node:crypto';
import { NO_TRAIL } from '../system/trail.js';
import { BUSY, No, Slow, makeBoardPlay, plainly } from './board-play.js';
import { STEP_TOOLS } from './board-tools.js';
import { makeStepKinds } from './step-kinds.js';
import { makeBounds } from './own-gate.js';
import { ALL } from '../../desk/agents/user-levels.js';
import { makeBoardUsers } from './board-users.js';

const DAY = 86_400_000,
  WAITS = 7 * DAY,
  STEPS = 20,
  SIZE = 60_000,
  EACH = 3,
  MOST = 10;
const CONN = /^c-[0-9a-f]{16}$/,
  ANY = 'mcp'; // a call that doesn't say whose it is
const CHANGED = 'The board changed since, so nothing was done. Look at the list again.';

/** still(email, conn): whether that connection is there and not paused. held(email, conn): whether it read from a connected app lately. without(fn): of asks.js. told(email): something changed for an open page. isOwner(email): someone else's AIs have limits of their own (own-gate.js). */
export function makeBoardGate({
  db,
  desk,
  made,
  shut,
  still,
  held = () => false,
  without = (fn) => ({ r: fn(), yes: false }),
  halted,
  told = () => {},
  isOwner,
  program,
  onWish,
  since,
  kindsOf = makeStepKinds({ desk, reach: made.reach }),
  chatsGo = () => false, // (email): whether what Work chats suggest is applied at once (board-auto.js)
  lowered = () => {},
  trail = NO_TRAIL,
  now = Date.now,
  slow,
}) {
  // state: waits, applied, cancelled, gone. known: the cards that steps before these made, by their steps. heard: whether the AI knows what came of it.
  db.exec(`CREATE TABLE IF NOT EXISTS desk_board_gate (email TEXT PRIMARY KEY, at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS desk_board_gate_auto (email TEXT NOT NULL, conn TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (email, conn));
    CREATE TABLE IF NOT EXISTS desk_board_gated (id TEXT PRIMARY KEY, email TEXT NOT NULL, conn TEXT NOT NULL, board TEXT NOT NULL, agent TEXT NOT NULL DEFAULT '', steps TEXT NOT NULL,
      before INTEGER NOT NULL DEFAULT 0, known TEXT NOT NULL DEFAULT '{}', state TEXT NOT NULL DEFAULT 'waits', did TEXT NOT NULL DEFAULT '', heard INTEGER NOT NULL DEFAULT 0, at INTEGER NOT NULL);
    CREATE INDEX IF NOT EXISTS desk_board_gated_email ON desk_board_gated(email, state);`);
  const q = {
    on: db.prepare('SELECT 1 FROM desk_board_gate WHERE email = ?'),
    setOn: db.prepare('INSERT OR REPLACE INTO desk_board_gate (email, at) VALUES (?, ?)'),
    setOff: db.prepare('DELETE FROM desk_board_gate WHERE email = ?'),
    autos: db.prepare('SELECT conn, at FROM desk_board_gate_auto WHERE email = ?'),
    allow: db.prepare('INSERT OR REPLACE INTO desk_board_gate_auto (email, conn, at) VALUES (?, ?, ?)'),
    ask: db.prepare('DELETE FROM desk_board_gate_auto WHERE email = ? AND conn = ?'),
    askAll: db.prepare('DELETE FROM desk_board_gate_auto WHERE email = ?'),
    put: db.prepare(
      'INSERT OR REPLACE INTO desk_board_gated (id, email, conn, board, agent, steps, before, known, at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
    ),
    waiting: db.prepare("SELECT * FROM desk_board_gated WHERE email = ? AND state = 'waits' ORDER BY at"),
    byId: db.prepare('SELECT * FROM desk_board_gated WHERE email = ? AND id = ?'),
    last: db.prepare(
      "SELECT * FROM desk_board_gated WHERE email = ? AND conn = ? AND board = ? AND state != 'waits' ORDER BY at DESC, rowid DESC LIMIT 1",
    ),
    end: db.prepare(
      "UPDATE desk_board_gated SET state = ?, steps = ?, known = ?, did = ?, at = ? WHERE id = ? AND state = 'waits'",
    ),
    did: db.prepare('UPDATE desk_board_gated SET did = ? WHERE id = ?'),
    done: db.prepare("SELECT * FROM desk_board_gated WHERE email = ? AND state = 'applied' AND did != '' AND at > ?"),
    news: db.prepare("SELECT * FROM desk_board_gated WHERE email = ? AND conn = ? AND state != 'waits' AND heard = 0"),
    heard: db.prepare('UPDATE desk_board_gated SET heard = 1 WHERE id = ?'),
    old: db.prepare('DELETE FROM desk_board_gated WHERE at < ?'),
  };
  const bounds = makeBounds({ isOwner, now });
  const lower = (email) => String(email).toLowerCase(),
    tried = new Map(), // id → { version, steps, at, is }: what the page was told last
    { boardOf, play, ...plays } = makeBoardPlay({ desk, made, shut, slow, refuses: (e) => bounds(e)?.refuses }),
    tryOut = (e, r) => users.through(() => without(() => plays.tryOut(e, r)).r); // a trial uses up no yes
  const parsed = (r) => ({ ...r, why: '', known: JSON.parse(r.known) }),
    count = (r) => JSON.parse(r.steps).length,
    versionOf = (e, board) => desk.history.newest(e, board);

  // ---------- who asks ----------
  const isOn = (email) => !!q.on.get(lower(email)),
    given = (email) => q.autos.all(lower(email)).filter((r) => still(lower(email), r.conn)), // [{ conn, at }], for allowed.js too
    autos = (email) => given(email).map((r) => r.conn);
  const usual = (e, conn) => ((isOn(e) && !autos(e).includes(conn)) || (!conn && !chatsGo(e)) ? 'ask' : 'yes');
  /** What each agent may do on one board (board-users.js), which counts before the two above. */
  const users = makeBoardUsers({
    ...{ db, desk, still, isOwner, usual, program, onWish, since, kindsOf, trail, now, told },
    lowered(e, board, conn) {
      for (const r of q.waiting.all(e).map(parsed))
        if ((r.board === board || board === ALL) && (!conn || r.conn === conn)) end(r, 'gone');
      lowered(e, board, conn, board === ALL);
    },
  });
  /** Whether what this call does to that board waits for a yes. */
  function asks(e, conn, tool, a, board) {
    const line = users.wants(e, conn, tool, a, board);
    return (
      line === 'ask' ||
      (line === 'yes' ? isOn(e) && held(e, conn) : isOn(e) && (!autos(e).includes(conn) || held(e, conn)))
    );
  }
  /** The owner turns the gate on or off, or lets one connection's changes through. loosens: whether that needs a check that it's them. */
  const loosens = (b) => (b?.conn ? b.auto === true : b?.on !== true);
  function set(email, b, checked = {}) {
    const e = lower(email),
      conn = b?.conn;
    if (conn !== undefined && (!CONN.test(conn) || !still(e, conn)))
      return { status: 409, error: 'This AI isn’t connected any more, or it’s paused.' };
    const entry = conn
      ? { do: 'board-auto', phase: b.auto === true ? 'on' : 'off', who: e, conn }
      : { do: 'board-gate', phase: b?.on === true ? 'on' : 'off', who: e };
    if (loosens(b)) trail.act({ ...entry, ...checked }, 'grant');
    else trail.tell(entry, 'grant');
    if (conn) b.auto === true ? q.allow.run(e, conn, now()) : q.ask.run(e, conn);
    else b?.on === true ? q.setOn.run(e, now()) : q.setOff.run(e);
    told(e);
    return { status: 200 };
  }

  // ---------- what waits ----------
  const end = (r, state, more = {}) =>
    q.end.run(state, more.steps ?? r.steps, JSON.stringify(more.known ?? r.known), more.did ?? '', now(), r.id);
  /** Whether one still stands: the AI and the board are there, and neither is shut. Else it's gone for good. */
  function stands(e, r) {
    if (now() - r.at <= WAITS && still(e, r.conn) && !halted.at(e) && boardOf(e, r.board) && !desk.isLocked(e, r.board))
      return true;
    end(r, 'gone');
    return false;
  }
  const waiting = (e) =>
    q.waiting
      .all(e)
      .map(parsed)
      .filter((r) => stands(e, r));
  /** One as the desk shows it, without a stamp when it can't be done any more, or slow: can't be tried out just now. */
  function view(e, r, fresh = false) {
    const b = boardOf(e, r.board),
      had = tried.get(r.id);
    if (
      !fresh &&
      had?.version === b.version &&
      had.steps === r.steps &&
      now() - had.at < (had.is.slow ? 10_000 : 30_000)
    )
      return had.is;
    const about = { id: r.id, conn: r.conn, board: r.board, name: b.name, n: count(r), at: r.at };
    let is;
    try {
      const { lines, stamp } = tryOut(e, r);
      is = { ...about, lines, stamp };
    } catch (err) {
      if (!(err instanceof No)) throw err;
      is = { ...about, lines: [], ...(err instanceof Slow ? { slow: true } : {}) };
    }
    tried.set(r.id, { version: b.version, steps: r.steps, at: now(), is });
    return is;
  }

  // ---------- for the AI ----------
  /** One more step for this board. Answers what the AI hears, or { pass: true } for one the owner said yes to already. */
  function step(e, conn, agent, board, tool, given) {
    const { board: here, conn: c, author, agent: a, ...args } = given; // whose call it is isn't for the AI to say
    const all = waiting(e),
      had = all.find((r) => r.conn === conn && r.board === board),
      last = had ? null : q.last.get(e, conn, board);
    const is = had && view(e, had); // as it was tried last, while the board is the same: a call holds the server up
    if (is?.slow) return { status: 503, message: `${BUSY} What you suggested before still waits.` };
    if (is && !is.stamp) {
      end(had, 'gone');
      told(e);
      return {
        status: 409,
        message:
          'The board changed, and what you had suggested for it can’t be done any more. None of it was done, and it’s gone. Read the board again and suggest what’s still needed.',
      };
    }
    const steps = [...(had ? JSON.parse(had.steps) : []), { tool, args }],
      r = {
        id: had?.id ?? crypto.randomBytes(12).toString('hex'),
        board,
        conn,
        agent,
        why: '',
        steps: JSON.stringify(steps),
        before: had?.before ?? (last ? last.before + count(last) : 0),
        known: had?.known ?? (last ? JSON.parse(last.known) : {}),
      };
    const no = (message) => ({ status: 400, message });
    if (steps.length > (bounds(e)?.steps ?? STEPS) || r.steps.length > SIZE)
      return no('That’s as much as one suggestion holds. Tell Fran what waits, and go on once it’s applied.');
    if (!had && (all.length >= MOST || all.filter((x) => x.conn === conn).length >= EACH))
      return no('Too many suggestions wait for Fran already. Ask Fran to look at them first.');
    let does;
    const version = versionOf(e, board);
    try {
      const { r: out, yes } = without(() => {
        try {
          return tryOut(e, r);
        } catch (err) {
          if (err instanceof No) return err;
          throw err;
        }
      });
      // Only when it's this call the owner said yes to, and not a step that waits.
      if (yes && out instanceof No && out.step === r.before + steps.length) return { pass: true };
      if (out instanceof No) throw out;
      if (tryOut(e, r).stamp !== out.stamp)
        throw new No('That comes out different each time, so Fran couldn’t say yes to it.');
      does = out;
    } catch (err) {
      if (err instanceof Slow && had)
        return no(
          'With this one, your changes take too long to try out together, so it wasn’t added. What you suggested before still waits: ask Fran to look at that, and go on once it’s applied.',
        );
      if (err instanceof No) return no(err.message);
      throw err;
    }
    const n = r.before + steps.length;
    trail.act({ do: 'board-suggested', who: e, conn, board, id: r.id, n });
    q.put.run(r.id, e, conn, board, agent, r.steps, r.before, JSON.stringify(r.known), now());
    // The page and the next step see what was just tried out, and don't try it again.
    const { lines, stamp } = does;
    tried.set(r.id, {
      version,
      steps: r.steps,
      at: now(),
      is: { id: r.id, conn, board, name: boardOf(e, board).name, n: steps.length, at: now(), lines, stamp },
    });
    told(e);
    return {
      status: 200,
      suggested: true,
      ...(does.made[`step${n}`] ? { card: `step${n}` } : {}),
      it_would: plainly(does.lines.filter((l) => l.step === n)),
      steps_waiting: steps.length,
      next: `Nothing on the board changed yet. Fran sees this on the desk with your other changes to that board, and applies or cancels them together. Go on as if it were done${does.made[`step${n}`] ? `: in the board tools, this card goes by "step${n}"` : ''}. When you’re finished, tell Fran that your changes wait on the desk.`,
    };
  }
  const FULL =
    'Your changes took a lot of time to try out, so no more can be suggested for now. What you suggested still waits. Try again in an hour.';
  /** A step, within the time there is for this person's AIs. */
  function bounded(e, ...a) {
    const b = bounds(e);
    if (!b) return step(e, ...a);
    return b.room() ? b.timed(() => step(e, ...a)) : { status: 429, message: FULL };
  }
  const nothing = (v) => v && typeof v === 'object' && !Array.isArray(v);
  /** A tool of an AI on the MCP. go(tool, args): do it for real. Answers what go does, or what the AI hears instead. */
  async function around(email, tool, args, from, agent, go) {
    const e = lower(email),
      conn = from?.conn || ANY,
      a = nothing(args) ? args : {};
    if (tool === 'artifact_update') {
      const id = String(a.artifact ?? '').trim(),
        placed = desk.look(e).some((b) => b.layout.panes.some((p) => p.made === id) && asks(e, conn, tool, a, b.id));
      return go(tool, placed ? { ...a, only_suggest: true } : args);
    }
    // It's about two boards, and a suggestion is for one: so it has a question of its own (the rule 'move' in access.js).
    // Once Fran said yes to that, or neither board asks, it goes on.
    if (tool === 'board_move_cards') {
      const both = [a.board, a.to ?? ''].map((x) => made.boardOf(e, x));
      const ask_first = both.some((x) => (x ? asks(e, conn, tool, a, x.id) : isOn(e)));
      return ask_first ? users.through(() => go(tool, { ...a, ask_first })) : go(tool, args);
    }
    const makes = tool === 'artifact_make' && a.place !== false;
    if (!makes && !STEP_TOOLS.includes(tool)) return go(tool, args);
    const b = made.boardOf(e, a.board);
    if (!b)
      return isOn(e)
        ? { status: 400, message: 'There’s no board by that name or id. board_get lists them.' }
        : go(tool, args);
    if (!asks(e, conn, tool, a, b.id)) return go(tool, args);
    if (conn === ANY)
      return {
        status: 409,
        message:
          'Fran wants to see changes to boards first, and Hetu can’t tell which AI this is, so it can’t show whose they are. Nothing was changed. Ask Fran to connect you to Hetu again.',
      };
    if (!makes) {
      const { pass, ...r } = bounded(e, conn, agent, b.id, tool, a);
      return pass ? users.through(() => go(tool, args)) : r;
    }
    const { board, cords, at, icon, colour, ...rest } = a,
      r = await go('artifact_make', { ...rest, place: false });
    if (r.status !== 200 || !r.artifact) return r; // or it was shown the cards that are close (find.js)
    const put = Object.fromEntries(
        Object.entries({ kind: 'artifact', artifact: r.artifact, cords, at, icon, colour }).filter(
          ([, v]) => v !== undefined,
        ),
      ),
      { status, message, pass, ...said } = bounded(e, conn, agent, b.id, 'board_add_card', put);
    return status === 200
      ? { ...r, ...said }
      : { ...r, next: `It’s made, but isn’t on a board: ${message || 'try board_add_card.'}` };
  }
  /** What an AI hears beside an answer: what came of its suggestions since, once, and with a board what waits there. */
  function forAgent(email, conn, board = '') {
    const e = lower(email),
      its = conn || ANY,
      over = q.news.all(e, its);
    for (const r of over) q.heard.run(r.id);
    const mine = board ? waiting(e).find((r) => r.conn === its && r.board === board) : null;
    const would = () => {
      const b = bounds(e),
        it = () => ({ it_would: plainly(view(e, mine).lines) });
      return !b ? it() : b.room() ? b.timed(it) : {};
    };
    const SAYS = {
      applied: 'Fran applied it.',
      cancelled: 'Fran cancelled it, so nothing changed. Don’t suggest it again unless Fran asks.',
      gone: 'It can’t be done any more, and nothing changed.',
    };
    return {
      ...(over.length
        ? {
            your_suggestions: over.map((r) => ({
              board: r.board,
              now: SAYS[r.state],
              ...(r.state === 'applied' && r.known !== '{}' ? { cards: JSON.parse(r.known) } : {}),
            })),
          }
        : {}),
      ...(mine
        ? {
            you_suggested: {
              waits_for_fran: true,
              ...would(),
              first_step: mine.before + 1,
            },
          }
        : {}),
    };
  }

  // ---------- for the desk ----------
  /** What waits, and what was applied in the last day with whether it can be undone. */
  const list = (email) => {
    const e = lower(email);
    return waiting(e).map((r) => view(e, r));
  };
  const done = (e) =>
    q.done.all(e, now() - DAY).flatMap((r) => {
      const b = boardOf(e, r.board),
        { n, is } = JSON.parse(r.did);
      return b
        ? [{ id: r.id, conn: r.conn, board: r.board, name: b.name, n, at: r.at, undo: versionOf(e, r.board) === is }]
        : [];
    });
  /** Whose suggestions wait, for the mark on their icon. */
  const waits = (email) => waiting(lower(email)).map(({ id, conn }) => ({ id, conn }));
  const state = (email) => ({
    on: isOn(email),
    auto: autos(email),
    wide: users.wide(email),
    offers: list(email),
    done: done(lower(email)),
  });
  const refuse = (e, r, error) => {
    if (r) tried.delete(r.id);
    told(e);
    return { status: 409, error };
  };
  /** The first n steps, when they still do what this stamp stands for. What came after them waits on. */
  function apply(e, whole, { stamp, n }) {
    const all = JSON.parse(whole.steps),
      shuts = users.stepsStop(e, whole.conn, whole.board, all.slice(0, n));
    if (shuts)
      return refuse(
        e,
        whole,
        'What you set for this AI doesn’t let it do that any more. Cancel it, or change its level behind the board’s shield.',
      );
    if (!Number.isInteger(n) || n < 1 || n > all.length) return refuse(e, whole, CHANGED);
    const r = { ...whole, why: '', steps: JSON.stringify(all.slice(0, n)) };
    const busy = { status: 503, error: BUSY };
    let is = null;
    try {
      is = tryOut(e, r);
    } catch (err) {
      if (err instanceof Slow) return busy;
      if (!(err instanceof No)) throw err;
    }
    if (!is || is.stamp !== stamp) return refuse(e, whole, CHANGED);
    let entry;
    try {
      entry = trail.act({
        do: 'board-applied',
        phase: 'begin',
        who: e,
        conn: r.conn,
        board: r.board,
        of: r.id,
        n: is.lines.length,
      });
    } catch (err) {
      if (err.unwritten) return { status: 503, error: err.message };
      throw err;
    }
    let ended = 'failed';
    try {
      desk.asOne(e, () => {
        const was = versionOf(e, r.board),
          got = without(() => play(e, r)).r; // Apply is for the board, and stands for no other yes
        if (got.stamp !== stamp) throw new No(CHANGED);
        const known = { ...r.known, ...got.made },
          did = JSON.stringify({ n: got.lines.length, was, is: versionOf(e, r.board) });
        end(r, 'applied', { steps: r.steps, known, did });
        if (n < all.length)
          q.put.run(
            crypto.randomBytes(12).toString('hex'),
            e,
            r.conn,
            r.board,
            r.agent,
            JSON.stringify(all.slice(n)),
            r.before + n,
            JSON.stringify(known),
            now(),
          );
      });
      ended = 'done';
    } catch (err) {
      if (err instanceof Slow) return busy;
      if (!(err instanceof No)) throw err;
      return refuse(e, whole, CHANGED);
    } finally {
      trail.tell({ id: entry, do: 'board-applied', phase: 'end', ended });
    }
    tried.delete(r.id);
    told(e);
    return { status: 200 };
  }
  function undo(e, r) {
    const did = r?.state === 'applied' && r.did && JSON.parse(r.did);
    if (!did || versionOf(e, r.board) !== did.is)
      return { status: 409, error: 'The board was changed since. Its versions are in the board’s settings.' };
    const back = desk.goBack(e, r.board, did.was);
    if (back.status !== 200) return { status: back.status, error: back.error };
    q.did.run('', r.id);
    trail.tell({ do: 'board-undone', who: e, conn: r.conn, board: r.board, id: r.id });
    told(e);
    return { status: 200 };
  }
  /** The owner's press: { do: 'apply', id, stamp, n }, { do: 'cancel', id } or { do: 'undo', id }. The first answer counts. */
  function answer(email, a) {
    const e = lower(email),
      row = q.byId.get(e, String(a?.id ?? '')),
      r = row && parsed(row);
    if (a?.do === 'undo') return undo(e, r);
    if (r?.state !== 'waits' || !stands(e, r)) return refuse(e, r, 'That doesn’t wait any more.');
    if (a.do === 'apply') return apply(e, r, a);
    if (a.do !== 'cancel') return { status: 400, error: 'Apply or cancel?' };
    end(r, 'cancelled');
    trail.tell({ do: 'board-cancelled', who: e, conn: r.conn, board: r.board, id: r.id });
    told(e);
    return { status: 200 };
  }
  /** That AI was paused, disconnected or stopped: what it suggested goes, and it asks again. */
  function stopFor(email, conn) {
    const e = lower(email);
    q.ask.run(e, conn);
    users.endFor(e, conn);
    for (const r of q.waiting.all(e).map(parsed)) if (r.conn === conn) end(r, 'gone');
    told(e);
    return 0;
  }
  /** Everything was stopped. */
  function drop(email) {
    const e = lower(email);
    q.askAll.run(e);
    users.endFor(e);
    for (const r of q.waiting.all(e).map(parsed)) end(r, 'gone');
    told(e);
  }
  function tidy() {
    q.old.run(now() - 2 * WAITS);
    tried.clear();
    users.readers.tidy();
  }
  return { users, asks, around, forAgent, set, given, loosens, state, list, waits, answer, stopFor, drop, tidy };
}
