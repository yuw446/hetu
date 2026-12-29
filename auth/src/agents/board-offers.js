// Changes to a board that the Claude Code in a card's Work chat suggests: a list of steps, each one a call of a tool of Hetu's MCP. Nothing on the
// board changes until the owner presses Apply, and then all of it does, or nothing.
//
// - A step goes through the very function the MCP's call goes through (made.tool), so the MCP's rules are the rules here. To know what the
//   steps would do, they're done on the board as it is now and taken back at once (desk.trying). Nobody else hears of that.
// - What the owner reads is worked out from the board before and after each step, in Hetu's words, so a step that undoes an earlier one shows
//   too. Of the agent there's only its reason, which stands apart.
// - Apply carries a stamp of what was read, and of the cards it touches: their code, what feeds them, whether they're closed to agents. The
//   steps are tried anew first, in the same turn, and when anything of that is different by now, or they can't be done, nothing happens and
//   the owner reads the new list. So an Apply never covers more than what was on the screen.
// - An Apply is no other yes: the change is the agent's in the versions, and it opens no code, starts no chain and answers no question.
// - What the MCP has to ask the owner for by itself (access.js) isn't carried by an Apply: such a step can't be suggested here.
// - Steps can go with new code that the owner hasn't used yet, for the chat's card or, in a board's chat, for cards of it: cords to sockets that
//   only the new code has. They're tried out as if it were used, and can't be applied before all of it is (after), but for code that an Apply may take
//   itself (board-codes.js). When the owner leaves any of that code, they go with it. It can also be only code, of cards that go together (together.js).
// - Settings can go along from one card to another (../custom/made-moves.js). Those always wait for the press, whatever is let through.
// - One waits for each chat, and another takes its place. It goes after a week, with its card, with the computer the agent ran on, and when
//   everything is stopped (halt.js).
import crypto from 'node:crypto';
import { NO_TRAIL } from '../system/trail.js';
import { CONN } from './agent.js';
import { lined, sentences } from './board-lines.js';
import { makeBoardCodes } from './board-codes.js';
import { BUSY, No, Slow, makeBoardPlay, plainly } from './board-play.js';
import { STEP_TOOLS } from './board-tools.js';
import { makeHeard } from './heard.js';
import { makeBoardAuto } from './board-auto.js';
import { makeBoardDone } from './board-done.js';
import { makeNoteOffers } from './note-offers.js';
import { makePlans } from './plans.js';
import { makeTogether } from './together.js';
import { makeWhyWaits } from './why-waits.js';
import { makeReadFrom } from './read-from.js';
import { makeMoves } from '../custom/made-moves.js';
import { makePaste } from '../custom/made-paste.js';

const DAY = 86_400_000,
  STEPS = 20,
  SIZE = 20_000,
  WHY = 600;
export const WAITS = 7 * DAY,
  MOST = 10; // for one person
const CHANGED = 'The board changed since, so nothing was done. Look at the list again.';

/** desk, made, talks, trail, clients: as in server.js. halted: from makeHalted (halt.js). outside: as in heard.js. pastes: made-paste.js. editNote, wrote: edit and wrote of note-offers.js. ownCards: own-cards.js. */
export function makeBoardOffers({
  db,
  desk,
  made,
  talks,
  trail = NO_TRAIL,
  clients,
  halted,
  pastes = makePaste({ db, desk, made }),
  outside,
  ownCards = null,
  editNote = null,
  wrote = () => {},
  now = Date.now,
  slow,
  may = () => 'as', // (email, board, steps): what agents may do to it, and with these steps (board-users.js)
  mayNote, // (email, note): whether they may suggest changes to that note
  setAt,
  prompts = null, // prompt-chat.js
}) {
  // state: waits, applied, cancelled. One row for a chat, so that its agent hears what came of the last one.
  db.exec(`CREATE TABLE IF NOT EXISTS desk_board_offers (email TEXT NOT NULL, card TEXT NOT NULL, id TEXT NOT NULL, board TEXT NOT NULL, computer TEXT NOT NULL,
      steps TEXT NOT NULL, why TEXT NOT NULL DEFAULT '', state TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (email, card))`);
  // did: not used any more (board-done.js).
  // after: the new code it goes with, as { codes: [{ card, id, version }], auto }: the artifacts with the version there was then, and whether changes were let through.
  // settings: what goes from card to card with it, as made-moves.js keeps it.
  for (const name of ['did', 'after', 'settings'])
    if (!db.prepare("SELECT 1 FROM pragma_table_info('desk_board_offers') WHERE name = ?").get(name))
      db.exec(`ALTER TABLE desk_board_offers ADD COLUMN ${name} TEXT NOT NULL DEFAULT ''`);
  const q = {
    put: db.prepare(
      "INSERT OR REPLACE INTO desk_board_offers (email, card, id, board, computer, steps, why, after, settings, state, at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'waits', ?)",
    ),
    of: db.prepare('SELECT * FROM desk_board_offers WHERE email = ? AND card = ?'),
    waiting: db.prepare("SELECT * FROM desk_board_offers WHERE email = ? AND state = 'waits' ORDER BY at"),
    byId: db.prepare('SELECT * FROM desk_board_offers WHERE email = ? AND id = ?'),
    end: db.prepare("UPDATE desk_board_offers SET state = ?, at = ? WHERE email = ? AND id = ? AND state = 'waits'"),
    drop: db.prepare('DELETE FROM desk_board_offers WHERE email = ? AND id = ?'),
    old: db.prepare('DELETE FROM desk_board_offers WHERE at < ?'),
  };
  const lower = (email) => String(email).toLowerCase(),
    tried = new Map(); // id → { version, at, is }: what the page was told last, so that it isn't tried out for every look
  const heard = makeHeard({
    ...{ db, talks, outside, now },
    waits: (e, card) =>
      q.of.get(e, card)?.state === 'waits' || made.waitsOn(e, talks.at(e, card)?.p.made)?.conn === CONN,
  });
  const { fromOf, codeFrom } = makeReadFrom({ desk, made, talks, heard });
  let told = () => {};
  const switched = makeBoardAuto({ db, clients, trail, conn: CONN, told: (e) => told(e), now, may, setAt }),
    { auto, lets: goesAtOnce } = switched;
  const notes = makeNoteOffers({
    ...{ db, desk, talks, trail, clients, halted, fromOf, wrote, now, mayNote },
    edit: editNote,
    waits: WAITS,
    told: (e) => told(e),
  });
  const plans = makePlans({ db, talks, made, trail, clients, halted, heard, waits: WAITS, told: (e) => told(e), now });
  const asks = makeWhyWaits({ ...{ made, switched, may, setAt, heard }, nameOf: (e, id) => clients.nameOf(e, id) });
  const moves = makeMoves({ desk, made, pastes, No }),
    run = makeBoardPlay({ desk, made, moves, shut: talks.shut, slow, ownCards }),
    { boardOf } = run,
    code = makeBoardCodes({ made, talks, heard, trail, cardOf: run.cardOf }),
    ours = (e, r) => ({ codes: codesOf(e, r), ...r, conn: CONN }),
    play = (e, r, taken) => run.play(e, ours(e, r), taken),
    tryOut = (e, r, taken) => run.tryOut(e, ours(e, r), taken);
  /** An artifact as it is: { version, waits }. waits: the change on it that the owner hasn't answered, or ''. */
  const { codesOf, couldNeed, nameOf } = code;
  const versionOf = (e, board) => desk.history.newest(e, board),
    done = makeBoardDone({ ...{ db, desk, talks, trail, conn: CONN, moves, code, No, now }, told: (e) => told(e) });

  // ---------- what the steps do ----------
  const onlyCode = (r) => r.steps === '[]' && !r.settings;
  /** Whether one still stands: its card is where it was and open to agents, and the computer it came from is there. Else it's gone for good. */
  function stands(e, r) {
    const at = talks.at(e, r.card),
      codes = codesOf(e, r);
    if (
      !codes.some((c) => c.left) &&
      (!onlyCode(r) || codes.some((c) => c.waits)) &&
      at &&
      !at.closed &&
      at.b.id === r.board &&
      now() - r.at <= WAITS &&
      clients.has(e, r.computer) &&
      may(e, r.board, JSON.parse(r.steps)) !== 'no' &&
      !halted.at(e)
    )
      return true;
    q.drop.run(e, r.id);
    return false;
  }
  /** The code that one goes with, as it waits: { codes, free, its }. free: what an Apply takes itself. its: what the owner uses first. */
  const withCode = (e, r) => code.split(e, r);
  /** One that waits, as the desk shows it: { id, card, board, lines, why, stamp }, without a stamp when it can't be done any more. fresh: tried out anew. */
  function view(e, r, fresh = false) {
    const { codes, free, its, lines: news } = withCode(e, r),
      version = [
        boardOf(e, r.board)?.version,
        ...codes.flatMap((c) => [c.version, c.waits]),
        free.length,
        news.length,
      ].join(),
      had = tried.get(r.id);
    if (!fresh && had?.version === version && now() - had.at < (had.is.slow ? 10_000 : 30_000)) return had.is;
    const about = { id: r.id, card: r.card, ...(r.why ? { why: lined(r.why) } : {}) };
    let is;
    try {
      const { lines, left, stamp } = tryOut(
        e,
        r,
        codes.filter((c) => c.waits).map((c) => c.id),
      );
      const others = its
        .filter((c) => c.card !== r.card)
        .map((c) => ({ card: c.card, name: nameOf(e, c), ...(c.open ? { open: true } : {}) }));
      is = {
        ...about,
        lines: [...news, ...lines],
        ...(left.length ? { left } : {}),
        ...(its.length
          ? { after: true, ...(others.length ? { its: others } : {}), ...(goesOn(e, r) ? { then: true } : {}) }
          : { stamp: code.stampWith(stamp, free), ...prompts?.go.can(e, r) }),
      };
    } catch (err) {
      if (!(err instanceof No)) throw err;
      is = { ...about, lines: [], ...(err instanceof Slow ? { slow: true } : {}) };
    }
    tried.set(r.id, { version, at: now(), is });
    return is;
  }

  const put = (e, r) => q.put.run(e, r.card, r.id, r.board, r.computer, r.steps, r.why, r.after, r.settings, now()),
    together = makeTogether({
      ...{ db, made, talks, code, put, view, may, now },
      waiting: (e) => q.waiting.all(e).filter((r) => stands(e, r)),
    });

  // ---------- for the agent ----------
  /** Steps as they're kept: only tools that may be one, and only this board. */
  function stepsOf(board, v) {
    if (!Array.isArray(v) || !v.length || v.length > STEPS)
      throw new No(`board is a list of 1 to ${STEPS} steps, each { tool, args }.`);
    const steps = v.map((s) => {
      const args = s?.args;
      if (!STEP_TOOLS.includes(s?.tool)) throw new No(`A step’s tool is one of: ${STEP_TOOLS.join(', ')}.`);
      if (!args || typeof args !== 'object' || Array.isArray(args))
        throw new No('Each step needs its args, an object.');
      if (args.board !== undefined && args.board !== board)
        throw new No('You can only suggest changes to the board this card is on. Leave board out of args.');
      const { board: here, conn, author, agent, ...rest } = args; // whose call it is isn't for the agent to say
      return { tool: s.tool, args: rest };
    });
    if (JSON.stringify(steps).length > SIZE) throw new No('That’s too much for one suggestion. Suggest fewer steps.');
    return steps;
  }
  /** Try them as the board is, or else as if the changes in codes, that wait, were used. first: only the latter. Answers { lines, stamp, taken }. */
  function tryEither(e, r, codes, first) {
    const all = codes.map((c) => c.id);
    const twice = (taken) => {
      const got = tryOut(e, r, taken);
      if (tryOut(e, r, taken).stamp !== got.stamp)
        throw new No('That comes out different each time, so Fran couldn’t say yes to it.');
      return { ...got, taken: taken.length > 0 };
    };
    if (first) return twice(all);
    try {
      return twice([]);
    } catch (err) {
      if (!(err instanceof No) || err instanceof Slow || !all.length) throw err;
      return twice(all);
    }
  }
  /** The agent on this computer suggests steps from the chat of the card at { p, b }. isNew: the card is empty until its first code is used. parts: what came of the work it handed out, [{ card, how }]. Answers { lines } or { problem }, with slow when Hetu only took too long over it. */
  function suggest(email, at, { board: list, settings, why }, computer, wary = false, isNew = false, parts = []) {
    const e = lower(email);
    try {
      if (may(e, at.b.id) === 'no')
        throw new No('Fran doesn’t let agents change this board. Say what you’d do instead.');
      const r = {
        id: crypto.randomBytes(12).toString('hex'),
        card: at.p.id,
        board: at.b.id,
        steps: JSON.stringify(list === undefined && settings ? [] : stepsOf(at.b.id, list)),
        settings: settings === undefined ? '' : JSON.stringify(moves.check(settings)),
        why: sentences(why, WHY),
      };
      if (may(e, r.board, JSON.parse(r.steps)) === 'no')
        throw new No(
          'That could lead to something Fran doesn’t let agents do on this board. Say what you’d do instead.',
        );
      const set = together.codesOf(e, parts), // all of what was handed out goes in with it, also where no step names the card
        codes = [...couldNeed(e, at, r.steps + r.settings).filter((c) => !set.some((x) => x.id === c.id)), ...set];
      const { lines, left, stamp, taken } = tryEither(
          e,
          { ...r, codes: codes.map((c) => ({ ...c, had: c.version, waits: true })) },
          codes,
          isNew || set.length > 0 || (!!r.settings && codes.length > 0),
        ),
        lets = goesAtOnce(e, computer, r.board, JSON.parse(r.steps)) !== null && !r.settings; // the MCP can't move what a card saved, so that always waits for a press
      if (q.waiting.all(e).filter((x) => x.card !== at.p.id && stands(e, x)).length >= MOST)
        throw new No(`${MOST} suggestions wait for Fran already.`);
      trail.act({
        do: 'board-suggested',
        who: e,
        conn: CONN,
        card: at.p.id,
        board: r.board,
        id: r.id,
        n: lines.length,
      });
      const after = taken ? { codes: code.kept(e, at.p.id, codes, parts), auto: lets && !wary } : null;
      put(e, { ...r, computer, after: after ? JSON.stringify(after) : '' });
      if (wary === 'itself') asks.byItself(r.id);
      told(e);
      const does = {
        lines: plainly(lines),
        ...(left.length ? { left } : {}),
        ...(taken ? { after: true, codes: codes.map((c) => c.card) } : {}),
      };
      if (!lets) return does;
      if (wary)
        return {
          ...does,
          held: `Fran lets your changes through, but ${wary === 'itself' ? 'this run began by itself' : 'this chat has read text from outside Hetu'}, so this one waits.`,
        };
      if (taken) return { ...does, then: true };
      return { ...does, ...putIn(e, { id: r.id, stamp }) };
    } catch (err) {
      if (err instanceof No) return { problem: err.message, ...(err instanceof Slow ? { slow: true } : {}) };
      throw err;
    }
  }
  /** Do one that the owner lets through. When that can't be just now it still waits, so its agent hears that, and never that nothing came of it: it would
   *  suggest the same once more, and the owner's Apply on this one makes it twice. busy: for again(). */
  function putIn(e, { id, stamp }) {
    const went = apply(e, q.byId.get(e, id), stamp, true),
      is = went.status === 200 ? null : q.byId.get(e, id);
    if (!is) return went.status === 200 ? { applied: true } : { problem: went.error };
    return {
      held: 'Fran lets your changes through, but Hetu couldn’t put this one in just now, so it waits for Fran’s Apply. It isn’t lost: don’t suggest it again.',
      ...(went.status === 503 ? { busy: { id, stamp } } : {}),
    };
  }
  /** Try once more to put in one that found Hetu busy. Answers as putIn. The owner may have answered it meanwhile, or let nothing through any more. */
  function again(email, { id, stamp }) {
    const e = lower(email),
      r = q.byId.get(e, id);
    if (r?.state === 'applied') return { applied: true };
    if (r?.state !== 'waits' || !stands(e, r))
      return { problem: 'Fran cancelled that, or it can’t be done any more. Nothing was changed.' };
    if (goesAtOnce(e, r.computer, r.board, JSON.parse(r.steps)) === null || heard.has(e, r.card))
      return { held: 'It waits for Fran’s Apply. Don’t suggest it again.' };
    return putIn(e, { id, stamp });
  }
  /** What became of the last one from this chat, for its agent: only the steps, which are its own words. */
  function forAgent(email, card) {
    const r = q.of.get(lower(email), card);
    if (!r || now() - r.at > WAITS) return {};
    return {
      suggested_for_the_board: {
        steps: JSON.parse(r.steps),
        ...(r.settings ? { settings: 'and settings from card to card' } : {}),
        now: {
          waits: r.after ? 'It waits for Fran, with the new code it goes with.' : 'It still waits for Fran.',
          applied: 'Fran applied it.',
          cancelled: 'Fran cancelled it. Don’t suggest it again unless Fran asks.',
        }[r.state],
      },
    };
  }

  // ---------- for the desk ----------
  /** Those that wait, with what they'd do to the board as it is now. */
  const list = (email) => {
    const e = lower(email);
    return q.waiting
      .all(e)
      .filter((r) => stands(e, r))
      .map((r) => ({
        ...view(e, r),
        asks: asks.ofBoard(e, r, withCode(e, r).free.length > 0),
        ...fromOf(e, r.card),
        ...(goesAtOnce(e, r.computer, r.board, JSON.parse(r.steps)) !== null && heard.has(e, r.card)
          ? { held: true }
          : {}),
      }))
      .concat(done.list(e));
  };
  /** Which code that a suggestion goes with is open in the editor now: Apply is away as long, so the desk asks anew when it changes. */
  const openNow = (e) => {
    const ids = q.waiting.all(e).flatMap((r) => (r.after ? JSON.parse(r.after).codes.map((c) => c.id) : []));
    if (!ids.length) return '';
    const open = made.offered(e).filter((o) => o.open && ids.includes(o.id));
    return open.map((o) => `-${o.id}`).join('');
  };
  const no = (e, r, error) => {
    if (r) tried.delete(r.id);
    told(e);
    return { status: 409, error };
  };
  /** Do one, when it still does what this stamp stands for. by: whether the owner lets it through without a press. ready: what the code that it uses loads is here.
   *  Without that, and with such code, the answer comes after a while. */
  function apply(e, r, stamp, by = false, ready = false, go = false) {
    const about = { who: e, conn: CONN, card: r.card, board: r.board },
      is = view(e, r, true),
      { codes, free } = withCode(e, r);
    if (is.slow) return { status: 503, error: BUSY };
    if (!is.stamp || is.stamp !== stamp || (by && free.length) || (go && !is.go)) return no(e, r, CHANGED);
    if (free.length && !ready)
      return code.ready(e, free).then((why) => {
        if (why) return no(e, r, why);
        const same = q.byId.get(e, r.id);
        return same?.state === 'waits' && stands(e, same) ? apply(e, same, stamp, by, true, go) : no(e, r, CHANGED);
      });
    let entry;
    try {
      entry = trail.act({
        do: 'board-applied',
        phase: 'begin',
        ...about,
        of: r.id,
        n: is.lines.length,
        ...(by ? { auto: true } : {}),
      });
    } catch (err) {
      if (err.unwritten) return { status: 503, error: err.message };
      throw err;
    }
    let ended = 'failed',
      took = [];
    try {
      desk.asOne(e, () => {
        const was = versionOf(e, r.board),
          then = prompts?.go.before(e, r);
        took = code.take(e, free);
        // With the code as it was read of, waiting, so that it comes out as it was shown.
        const does = play(
          e,
          { ...r, codes },
          free.map((c) => c.id),
        );
        if (code.stampWith(does.stamp, free) !== is.stamp) throw new No(CHANGED);
        const gave = moves.put(e, does.give);
        const no = then?.(go);
        if (no) throw new No(no);
        prompts?.seen.applied(e, r.card, JSON.parse(r.steps));
        q.end.run('applied', now(), e, r.id);
        done.put(e, r, {
          lines: go ? is.lines.filter((l) => l.do !== 'wait') : is.lines,
          left: is.left,
          was,
          is: versionOf(e, r.board),
          auto: by,
          gave,
          codes: took,
        });
      });
      ended = 'done';
    } catch (err) {
      if (err instanceof Slow) return { status: 503, error: BUSY };
      if (!(err instanceof No)) throw err;
      return no(e, r, err.says ? err.message : CHANGED);
    } finally {
      trail.tell({ id: entry, do: 'board-applied', phase: 'end', ended });
    }
    tried.delete(r.id);
    code.taken(e, took);
    told(e);
    return { status: 200 };
  }
  /** Whether that is done by itself once the code it goes with is used: changes were let through when it was suggested, ever since, and nothing from outside was read. */
  const goesOn = (e, r) =>
    !!r.after &&
    JSON.parse(r.after).auto &&
    (goesAtOnce(e, r.computer, r.board, JSON.parse(r.steps)) ?? Infinity) <= r.at &&
    ![r.card, ...codesOf(e, r).map((c) => c.card)].some((card) => heard.has(e, card));
  /** The owner used the change that waited on this artifact. What was suggested to go with it is done now, if changes were let through then and are still. */
  function used(email, id) {
    const e = lower(email);
    for (const r of q.waiting.all(e)) {
      if (!goesOn(e, r) || !codesOf(e, r).some((c) => c.id === id) || !stands(e, r)) continue;
      const { stamp } = view(e, r, true);
      if (stamp && !withCode(e, r).free.length) apply(e, r, stamp, true);
    }
    told(e);
  }
  /** The owner's press: { do: 'apply', id, stamp, go: true to let the card run too }, { do: 'cancel', id } or { do: 'undo', id }. The first answer counts. A promise when there's code to get. */
  function answer(email, a) {
    const e = lower(email),
      r = q.byId.get(e, String(a?.id ?? ''));
    if (['go', 'leave'].includes(a.do)) return plans.answer(e, a);
    if (notes.has(e, a.id)) return notes.answer(e, a);
    if (a.do === 'undo') return done.undo(e, String(a.id));
    if (a.do === 'away') return done.away(e, String(a.id));
    if (r?.state !== 'waits' || !stands(e, r)) return no(e, r, 'That doesn’t wait any more.');
    if (a.do === 'apply') return apply(e, r, a.stamp, false, false, a.go === true);
    if (onlyCode(r)) code.leave(e, codesOf(e, r)); // else the cards would go on asking
    q.end.run('cancelled', now(), e, r.id);
    trail.tell({ do: 'board-cancelled', who: e, conn: CONN, card: r.card, board: r.board, id: r.id });
    told(e);
    return { status: 200 };
  }
  /** Everything was stopped: what waits goes, and changes are asked for again. */
  function drop(email) {
    const e = lower(email);
    switched.off(e);
    for (const r of q.waiting.all(e)) q.drop.run(e, r.id);
    plans.drop(e);
    notes.drop(e);
    told(e);
  }
  function tidy() {
    plans.tidy();
    done.tidy();
    prompts?.tidy();
    notes.tidy();
    together.tidy();
    q.old.run(now() - 2 * WAITS);
    tried.clear();
  }
  return {
    suggest,
    again,
    forAgent,
    list,
    used,
    answer,
    auto,
    given: switched.given,
    allow: switched.allow,
    heard,
    codeFrom,
    plans,
    notes,
    codes: code,
    together,
    openNow,
    asks,
    prompts,
    cleared: (e, card) => (prompts?.seen.cleared(e, card), done.cleared(e, card)),
    drop,
    tidy,
    /** fn(email): something changed for an open page. */
    hears: (fn) => {
      told = fn;
    },
  };
}
