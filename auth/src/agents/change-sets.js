// New code of several cards that an AI on Hetu's MCP says goes together (goes_with in artifact_update), with the cords between them: nothing of it is
// used before all of it is there, and then all of it is, or none, with one Undo. For what our own chats make, together.js does this.
//
// - Each part is a call of its own, so it passes all that a change to one card passes: levels, limits, tests, whose turn it is, code open in the editor.
//   It's kept on its card as a change that waits (made-drafts.js), with the cards it goes with said beside it, and the owner can use it by itself there.
// - Once the last part has come, all of it goes in at once if each part would have, sent alone, and the cords too. Else it's one suggestion of that AI's,
//   beside those of board-gate.js: the same bar, and the same press from under any of the cards.
// - What one Apply may take is what board-codes.js lets it take. New sites, rows and someone else's code keep their own press on the card, and Apply waits.
// - An AI that read text from outside Hetu lately gets no such Apply either: each card has its own press then.
// - The cards are on one board, each artifact on one card. An AI has one set for the same cards: a part that's sent again takes the place of the one before, and leaves the set only with goes_with: [].
import crypto from 'node:crypto';
import { NO_TRAIL } from '../system/trail.js';
import { makeBoardGate } from './board-gate.js';
import { makeBoardCodes } from './board-codes.js';
import { makeStore } from './change-set-store.js';
import { BUSY, No, Slow, makeBoardPlay } from './board-play.js';

const MINUTE = 60_000,
  DAY = 1440 * MINUTE,
  WAITS = 7 * DAY,
  LATE = 30 * MINUTE, // without the other parts for so long, their AI isn't at work on them any more
  MOST = 4, // cards
  CORDS = 20,
  EACH = 3; // sets that wait, for one AI
const CONN = /^c-[0-9a-f]{16}$/,
  CODE = ['code', 'inlets', 'outlets', 'hosts', 'restore_version'];
const CHANGED = 'Something of it changed since, so nothing was done. Look at the list again.',
  SINCE = 'Something of it was changed since. The cards’ and the board’s versions are still there.';
const refuse = (message) => ({ status: 400, message });

/**
 * gate: board-gate.js, which this goes round. talks: talks.js. held(email, conn): whether that AI read from a connected app lately.
 * keeps(email, artifact): whether the card keeps tests that a press has to look at. letsIn(email, artifact, conn): whether the owner lets this new version in at once.
 */
export function withChangeSets(
  gate,
  {
    db,
    desk,
    made,
    talks,
    still,
    halted,
    isOwner,
    held = () => false,
    keeps = () => '',
    letsIn = () => false,
    trail = NO_TRAIL,
    told = () => {},
    slow,
    now = Date.now,
  },
) {
  const { q, read, keep, end } = makeStore(db, now);
  const lower = (email) => String(email).toLowerCase(),
    tried = new Map(), // id → { key, at, is }: what the page was told last
    run = makeBoardPlay({ desk, made, shut: talks.shut, slow }),
    code = makeBoardCodes({
      ...{ made, talks, trail, cardOf: run.cardOf },
      heard: { has: (e, x) => CONN.test(x) && held(e, x) }, // a set stands for the AI's own chat, so its card is the connection
    }),
    { users } = gate,
    versionOf = (e, board) => desk.history.newest(e, board);
  /** A set as board-play.js and board-codes.js take a suggestion. */
  function asOffer(r) {
    const plug = r.parts.flatMap((p) => p.cords);
    return {
      ...{ id: r.id, board: r.board, conn: r.conn, agent: r.agent, card: r.conn, why: '' },
      steps: JSON.stringify(plug.length ? [{ tool: 'board_cords', args: { plug } }] : []),
      after: JSON.stringify({ codes: r.parts.map(({ id, card, offer, version }) => ({ id, card, offer, version })) }),
    };
  }
  const tryOut = (e, o, codes) =>
      users.through(() =>
        run.tryOut(
          e,
          o,
          codes.filter((c) => c.waits).map((c) => c.id),
        ),
      ),
    cordsOf = (o) => JSON.parse(o.steps);

  // ---------- which ones still stand ----------
  function stands(e, r) {
    const b = run.boardOf(e, r.board);
    if (b && !desk.isLocked(e, r.board) && still(e, r.conn) && !halted.at(e) && now() - r.at <= WAITS) {
      if (r.state === 'on') {
        if (r.parts.some((p) => made.waitsOn(e, p.id)?.id === p.offer)) return true;
      } else {
        const codes = code.codesOf(e, asOffer(r));
        if (codes.some((c) => c.waits) && codes.every((c) => !c.left && (!c.waits || c.waits === c.offer))) return true;
      }
    }
    end(r, 'gone', { heard: r.state === 'on' ? 1 : 0 });
    return false;
  }
  const open = (email) => {
      const e = lower(email);
      return q.open
        .all(e)
        .map(read)
        .filter((r) => stands(e, r));
    },
    waiting = (e) => open(e).filter((r) => r.state === 'waits');

  // ---------- for the desk ----------
  /** One that waits, as board-gate.js shows its own, with its new code among the lines. its: the cards whose code the owner uses first, on the card. */
  function view(e, r, fresh = false) {
    const o = asOffer(r),
      { codes, free, its, lines: news } = code.split(e, o),
      b = run.boardOf(e, r.board),
      key = JSON.stringify([b.version, codes.map((c) => [c.version, c.waits]), free, news]),
      had = tried.get(r.id);
    if (!fresh && had?.key === key && now() - had.at < (had.is.slow ? 10_000 : 30_000)) return had.is;
    const n = news.length + r.parts.flatMap((p) => p.cords).length,
      about = { id: r.id, conn: r.conn, board: r.board, name: b.name, n, at: r.at, set: true };
    let is;
    try {
      const { lines, stamp } = tryOut(e, o, codes);
      is = {
        ...about,
        lines: [...news, ...lines],
        ...(its.length
          ? { its: its.map((c) => ({ card: c.card, name: code.nameOf(e, c), ...(c.open ? { open: true } : {}) })) }
          : { stamp: code.stampWith(stamp, free) }),
      };
    } catch (err) {
      if (!(err instanceof No)) throw err;
      is = { ...about, lines: [], ...(err instanceof Slow ? { slow: true } : {}) };
    }
    tried.set(r.id, { key, at: now(), is });
    return is;
  }
  /** For what each card says (together.js): the lists that miss a part, and the suggestions that have all of theirs. */
  const forCards = {
    lists: (e) =>
      open(e).map((r) => ({
        state: 'done',
        parts: r.ids.map((id) => {
          const p = r.parts.find((x) => x.id === id);
          return p
            ? { card: p.card, state: 'done', offer: p.offer, version: p.version }
            : { card: made.cardsOf(e, id)[0]?.card, state: now() - r.at > LATE ? 'failed' : 'on' };
        }),
      })),
    whole: (e) =>
      waiting(e).map((r) => {
        const is = view(e, r);
        return {
          codes: code.codesOf(e, asOffer(r)).filter((c) => c.waits),
          is,
          all: {
            ...{ id: r.id, gate: true },
            ...(is.stamp ? { stamp: is.stamp } : {}),
            ...(r.parts.some((p) => p.cords.length) ? { more: true } : {}),
          },
        };
      }),
  };
  const done = (e) =>
    q.done
      .all(e, now() - DAY)
      .map(read)
      .flatMap((r) => {
        const b = run.boardOf(e, r.board),
          { n, is, codes } = JSON.parse(r.did);
        return b
          ? [
              {
                ...{ id: r.id, conn: r.conn, board: r.board, name: b.name, n, at: r.at },
                undo: versionOf(e, r.board) === is && code.asLeft(e, codes),
              },
            ]
          : [];
      });

  // ---------- the press ----------
  const no = (e, r, error, status = 409) => {
    tried.delete(r?.id);
    told(e);
    return { status, error };
  };
  /** Do one, when it still does what this stamp stands for. by: no press was needed. ready: what its code loads is here. */
  function apply(e, r, stamp, by = false, ready = false) {
    const o = asOffer(r),
      shuts = users.stepsStop(e, r.conn, r.board, [...cordsOf(o), ...codeSteps(r)]);
    if (shuts)
      return no(e, r, 'What you set for this AI doesn’t let it do that any more. Cancel it, or change its level.');
    const is = view(e, r, true),
      { codes, free } = code.split(e, o);
    if (is.slow) return { status: 503, error: BUSY };
    if (!is.stamp || is.stamp !== stamp) return no(e, r, CHANGED);
    if (!ready)
      return code.ready(e, free).then((why) => {
        if (why) return no(e, r, why);
        const same = read(q.byId.get(e, r.id));
        return same?.state === 'waits' && stands(e, same) ? apply(e, same, stamp, by, true) : no(e, r, CHANGED);
      });
    const about = { who: e, conn: r.conn, board: r.board };
    let entry;
    try {
      const n = is.lines.length;
      entry = trail.act({ do: 'board-applied', phase: 'begin', ...about, of: r.id, n, ...(by ? { auto: true } : {}) });
    } catch (err) {
      if (err.unwritten) return { status: 503, error: err.message };
      throw err;
    }
    let ended = 'failed',
      took = [];
    try {
      desk.asOne(e, () => {
        const was = versionOf(e, r.board);
        took = code.take(e, free);
        const does = users.through(() =>
          run.play(
            e,
            { ...o, codes },
            free.map((c) => c.id),
          ),
        );
        if (code.stampWith(does.stamp, free) !== is.stamp) throw new No(CHANGED);
        const did = { n: is.lines.length, was, is: versionOf(e, r.board), codes: took };
        end(r, 'applied', { did: JSON.stringify(did), heard: by ? 1 : 0 });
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
    return { status: 200, took };
  }
  const codeSteps = (r) => r.parts.map((p) => ({ tool: 'artifact_update', args: { artifact: p.id, code: '' } }));
  /** All of it back, while the cards and the board are as it left them. */
  function undo(e, r) {
    const did = r.did && JSON.parse(r.did),
      asLeft = () =>
        read(q.byId.get(e, r.id))?.did === r.did && versionOf(e, r.board) === did.is && code.asLeft(e, did.codes);
    if (!did || !asLeft()) return { status: 409, error: SINCE };
    return code.readyBack(e, did.codes).then((why) => {
      if (why || !asLeft()) return { status: 409, error: why || SINCE };
      let then = () => {};
      try {
        desk.asOne(e, () => {
          then = code.back(e, did.codes);
          const back = versionOf(e, r.board) === did.was ? { status: 200 } : desk.goBack(e, r.board, did.was);
          if (back.status !== 200 && !back.same) throw new No(back.error);
          end(r, 'applied', { heard: 1 });
        });
      } catch (err) {
        if (!(err instanceof No)) throw err;
        return { status: 409, error: err.message };
      }
      trail.tell({ do: 'board-undone', who: e, conn: r.conn, board: r.board, id: r.id });
      then();
      told(e);
      return { status: 200 };
    });
  }
  /** The owner's press, as in board-gate.js, which has the ones that aren't here. */
  function answer(email, a) {
    const e = lower(email),
      r = read(q.byId.get(e, String(a?.id ?? '')));
    if (!r) return gate.answer(email, a);
    if (a.do === 'undo') return undo(e, r);
    if (r.state !== 'waits' || !stands(e, r)) return no(e, r, 'That doesn’t wait any more.');
    if (a.do === 'apply') {
      const is = apply(e, r, a.stamp),
        bare = ({ took: _, ...x }) => x;
      return is.then ? is.then(bare) : bare(is);
    }
    if (a.do !== 'cancel') return { status: 400, error: 'Apply or cancel?' };
    code.leave(e, code.codesOf(e, asOffer(r)));
    end(r, 'cancelled');
    trail.tell({ do: 'board-cancelled', who: e, conn: r.conn, board: r.board, id: r.id });
    told(e);
    return { status: 200 };
  }

  // ---------- for the AI ----------
  /** The board that all of these are on, each on one card that agents may work on: { board, cards } or { problem }. */
  function placeOf(e, ids) {
    const at = ids.map((id) => {
      const all = made.cardsOf(e, id);
      return all.length === 1 ? talks.at(e, all[0].card) : null;
    });
    const off = ids.filter((_, i) => !at[i] || at[i].closed || at[i].b.id !== at.find(Boolean)?.b.id);
    return off.length
      ? {
          problem: `These can’t go in as one: ${off.join(', ')}. goes_with takes artifacts that each have one card, all on the same board, and open to AIs. Nothing was saved. Send the others with goes_with, or each by itself.`,
        }
      : { board: at[0].b.id };
  }
  /** The set of this AI's that a call belongs to: one that has this artifact, or one that it names. */
  const setFor = (e, conn, ids) => open(e).find((r) => r.conn === conn && r.ids.some((id) => ids.includes(id)));

  /** One part. go(tool, args): do the call for real. */
  async function part(e, conn, agent, a, go) {
    const { goes_with: given = [], cords = [], ...args } = a,
      id = String(a.artifact ?? '').trim();
    if (!Array.isArray(given) || given.some((x) => typeof x !== 'string' || !x.trim()))
      return refuse('goes_with is a list of artifacts’ ids.');
    if (!Array.isArray(cords) || cords.length > CORDS)
      return refuse(`cords is a list of ${CORDS} cords at most, each { from, out, to, in }.`);
    if (!CODE.some((k) => a[k] !== undefined))
      return refuse('goes_with and cords go with new code, inlets or outlets of this artifact. Nothing was saved.');
    const named = [...new Set([id, ...given.map((x) => x.trim())])],
      idsNow = () => [...new Set([...named, ...(setFor(e, conn, named)?.ids ?? [])])];
    const ids = idsNow();
    if (ids.length < 2) return refuse('goes_with names the other artifacts, not only this one.');
    if (ids.length > MOST) return refuse(`At most ${MOST} cards change as one. Nothing was saved.`);
    const place = placeOf(e, ids);
    if (place.problem) return refuse(place.problem);
    if (!setFor(e, conn, named) && open(e).filter((r) => r.conn === conn).length >= EACH)
      return refuse('Too many of your changes wait for their other parts, or for Fran. Finish those first.');
    const plug = cords.length ? [{ tool: 'board_cords', args: { plug: cords } }] : [],
      stops = users.stepsStop(e, conn, place.board, plug);
    if (stops) return { status: 403, message: stops };
    const before = setFor(e, conn, named), // a set that had all its parts doesn't stand any more once one of them is new
      first = !made.waitsOn(e, id) || !!before?.parts.some((p) => p.id === id && p.alone);
    const r = await go('artifact_update', { ...args, only_suggest: true, as_one: true });
    if (r.status !== 200 || !r.suggested) return r;
    const o = made.offered(e).find((x) => x.id === id),
      w = made.waitsOn(e, id);
    if (!o || !w || w.conn !== conn) return r;
    // Getting what the code loads took a while, so other parts may have come.
    const had = setFor(e, conn, named) ?? before,
      others = (had?.parts ?? []).filter((p) => p.id !== id),
      lost = others.filter((p) => made.waitsOn(e, p.id)?.id !== p.offer);
    if (lost.length) {
      end(had, 'gone', { heard: 1 });
      told(e);
      return {
        ...r,
        next: `This waits on its card by itself, since the change you sent before for ${lost.map((p) => p.id).join(', ')} was used, left or replaced meanwhile. Read that artifact again and tell Fran how it stands.`,
      };
    }
    const s = {
      ...{ id: crypto.randomBytes(12).toString('hex'), email: e, conn, board: place.board, agent, state: 'on' },
      ids: [...new Set([...named, ...(had?.ids ?? [])])],
      parts: [
        ...others,
        {
          ...{ id, card: made.cardsOf(e, id)[0].card, offer: w.id, version: made.get(e, id).version, cords },
          alone:
            first && o.whole && !o.reach && !keeps(e, id) && !gate.asks(e, conn, 'artifact_update', args, place.board),
        },
      ],
      at: now(),
    };
    if (had) {
      end(had, 'gone', { heard: 1 });
      tried.delete(had.id);
    }
    const missing = s.ids.filter((x) => !s.parts.some((p) => p.id === x));
    keep(s);
    told(e);
    if (missing.length)
      return {
        ...r,
        waits_for: missing,
        next: `Checked and kept, but not in use yet: it goes in together with the new code of ${missing.join(', ')}. Send that now with artifact_update. Until it’s there Fran sees on the card that it’s half of a change. If it isn’t needed after all, send this one again with goes_with: [], and say so.`,
      };
    return whole(e, s, id, r);
  }
  /** The last part has come. */
  async function whole(e, s, id, r) {
    const o = asOffer(s),
      codes = code.codesOf(e, o);
    try {
      const stamp = () => tryOut(e, o, codes).stamp;
      if (stamp() !== stamp()) throw new No('That comes out different each time.');
    } catch (err) {
      if (!(err instanceof No)) throw err;
      // The code stays, half of a change as before, so only what's wrong is sent again.
      keep({ ...s, parts: s.parts.filter((p) => p.id !== id) });
      code.leave(
        e,
        codes.filter((c) => c.id === id),
      );
      told(e);
      return refuse(
        `This part wasn’t kept, and none of it is in use. ${err.message.replace(/^Step 1: /, 'The cords can’t go in: ')} The parts you sent before still wait. Send this one again, or first the one whose sockets or cords are wrong.`,
      );
    }
    const is = { ...s, state: 'waits' };
    trail.act({ do: 'board-suggested', who: e, conn: s.conn, board: s.board, id: s.id, n: codes.length });
    keep(is);
    told(e);
    const asks = cordsOf(o).some((x) => gate.asks(e, s.conn, x.tool, x.args, s.board)),
      free = s.parts.every((p) => p.alone || letsIn(e, p.id, s.conn)) && !asks,
      shows = view(e, is, true);
    if (free && shows.stamp) {
      const did = await apply(e, is, shows.stamp, true);
      if (did.status === 200) {
        const { suggested: _, ...rest } = r;
        return {
          ...rest,
          version: did.took.find((x) => x.id === id).to,
          together: did.took.map((x) => ({ artifact: x.id, version: x.to })),
          next: 'All of it is in use now, put in at once. Nobody has seen it run yet: read each with artifact_get in a moment, which says whether its code had a problem. Fran can undo all of it as one.',
        };
      }
    }
    return {
      ...r,
      together: s.ids,
      next: `${
        shows.its
          ? 'All parts are there. Some need a press of their own on the card first (a new site, rows, or code open in the editor), and the rest waits for that.'
          : 'All parts are there, and wait for Fran as one change: one press uses all of it, from under any of the cards or from the bar on the board.'
      } Nothing is in use yet. Tell Fran in a sentence what the whole does.`,
    };
  }
  /** As in board-gate.js, for a call that's a part of a set. New code for an artifact that others wait for is one, too, when it doesn't say so. */
  async function around(email, tool, args, from, agent, go) {
    const e = lower(email),
      conn = from?.conn ?? '';
    if (tool !== 'artifact_update' || !args || typeof args !== 'object' || !isOwner(e))
      return gate.around(email, tool, args, from, agent, go);
    const { goes_with, cords, ...plain } = args,
      set = CONN.test(conn) && setFor(e, conn, [String(args.artifact ?? '').trim()]),
      has = CODE.some((k) => args[k] !== undefined),
      alone = Array.isArray(goes_with) && !goes_with.length && !cords?.length;
    if (alone && set && has) end(set, 'gone', { heard: 1 }); // the others don't wait for it any more
    if (alone || (goes_with === undefined && cords === undefined && !(set && has)))
      return gate.around(email, tool, plain, from, agent, go);
    if (!CONN.test(conn))
      return refuse('Hetu can’t tell which AI this is, so changes can’t go together. Ask Fran to connect you again.');
    return part(e, conn, agent, args, go);
  }
  function forAgent(email, conn, board = '') {
    const is = gate.forAgent(email, conn, board),
      over = q.news.all(lower(email), conn || '');
    for (const r of over) q.heard.run(r.id);
    const SAYS = {
      applied: 'Fran applied it.',
      cancelled: 'Fran cancelled it, so nothing changed. Don’t suggest it again unless Fran asks.',
      gone: 'It doesn’t wait as one change any more. Read the artifacts to see how each stands.',
    };
    return over.length
      ? {
          ...is,
          your_suggestions: [
            ...(is.your_suggestions ?? []),
            ...over.map((r) => ({ board: r.board, artifacts: JSON.parse(r.ids), now: SAYS[r.state] })),
          ],
        }
      : is;
  }

  // ---------- along with the gate ----------
  const list = (email) => waiting(lower(email)).map((r) => view(lower(email), r));
  /** What waits goes as a whole. Its code stays on the cards, as any change does whose AI is gone. */
  function drop(email, conn = '') {
    for (const r of q.open.all(lower(email))) if (!conn || r.conn === conn) end(r, 'gone', { heard: 1 });
  }
  return {
    ...gate,
    around,
    forAgent,
    answer,
    forCards,
    codes: code,
    list: (email) => [...gate.list(email), ...list(email)],
    waits: (email) => [...gate.waits(email), ...waiting(lower(email)).map(({ id, conn }) => ({ id, conn }))],
    state: (email) => {
      const is = gate.state(email);
      return { ...is, offers: [...is.offers, ...list(email)], done: [...is.done, ...done(lower(email))] };
    },
    stopFor(email, conn) {
      drop(email, conn);
      return gate.stopFor(email, conn);
    },
    drop(email) {
      drop(email);
      return gate.drop(email);
    },
    tidy() {
      gate.tidy();
      q.old.run(now() - 2 * WAITS);
      tried.clear();
    },
  };
}
/** The gate for AIs on the MCP with this round it. o: what both take. */
export const makeGates = (o) => withChangeSets(makeBoardGate(o), o);
