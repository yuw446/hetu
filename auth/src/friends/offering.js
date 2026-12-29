// What the owner's window shows before anything goes to friends (shows.js): the cards that can go, what goes with each, and the stamp that a press of Show live has to match.
import { feeders } from '../../desk/agents/uses.js';
import { joined } from '../../desk/boards/nest.js';
import { isFolder } from '../../desk/boards/folder.js';
import { stacksOf } from './stacks.js';
import { CARRIED } from '../cards/site-board.js';
import { No } from '../site/text.js';
import { oneAddress } from '../people/mail.js';
import { sha } from './door.js';
import { inWords, outOf } from './words.js';
import { isResult, moreFor, whyNot } from './kinds.js';

export const HOURS = [1, 2, 8, 24],
  MAX_PEOPLE = 10;
const FOLLOWS = new Set([...CARRIED, 'touch', 'light']);
export const low = (s) =>
    String(s ?? '')
      .trim()
      .toLowerCase(),
  bad = (status, error) => ({ status, error });
/** shows: email → what they show. state(email): how it stands. results: what cards came to (results.js). last: what things were called the last time (last-time.js). */
export function makeOffering({ desk, boards, writing, results, origin, levels = null, last = null, shows, state }) {
  const behindOf = (e) => {
    const all = joined(desk.list(e), true);
    return (id) => feeders(all, id).map((x) => x.pane.id);
  };
  const tried = async (fn) => {
    try {
      return await fn();
    } catch (x) {
      if (x instanceof No) return bad(409, inWords(x.message));
      throw x;
    }
  };
  /** What each friend may do from the start, where the window said so: { address: 'edit' or 'look' }. One who has a line of their own on this board keeps that (agents/board-people.js). */
  const levelsFor = (w) =>
    (w.together || w.stays) && levels
      ? Object.fromEntries(
          (w.people || []).map(low).flatMap((who) => {
            if (w.levels?.[who]) return [[who, w.levels[who]]];
            const own = levels.state(w.email, w.board).persons.find((x) => x.who === `p:${who}`)?.line;
            return own ? [] : [[who, 'edit']];
          }),
        )
      : {};
  /** What was asked, with only what counts: { board, behind, cards, writes, saved, knew, title, by, people, key, hours, copy, wishes }. */
  const asked = (w) => ({
    ...w,
    title: w.title || `${w.by || 'A friend'}’s board`,
    spread: false,
    people: [...new Set((w.people || []).map(low))].filter(Boolean),
    hours: HOURS.includes(w.hours) ? w.hours : 2,
    copy: w.copy !== false,
    pointers: w.pointers !== false,
    key: w.key === true && w.stays !== true, // never for one that stays
    wishes: w.wishes !== false,
    together: w.together === true || w.stays === true,
    stays: w.stays === true,
    levels: levelsFor(w),
    writes: (w.writes || []).filter((id) => w.cards?.includes(id)),
  });
  /** What the check is for: just these cards at these versions, these people, with or without the key, and this long, and the notes they may write in. */
  const stampOf = (w, parts, saved, knew, stacks) =>
    sha(
      JSON.stringify([
        w.board,
        w.title,
        w.by,
        w.people.toSorted(),
        w.hours,
        w.copy,
        w.key,
        w.wishes,
        w.together,
        w.stays,
        Object.entries(w.levels).sort(),
        w.together && levels ? levels.stamp(w.email, w.board, w.people) : '',
        w.writes.toSorted(),
        stacks.map((x) => [x.real, x.name]),
        parts.map((k) => [k.card, k.stamp, saved[k.card] ?? null, (knew.get(k.card) || []).toSorted()]),
      ]),
    );
  const choose = async (e, w) => {
    const b = desk.list(e).find((x) => x.id === w.board);
    for (const p of (b && w.cards.map((id) => b.layout.panes.find((x) => x.id === id) || {})) || []) {
      const no = whyNot(p, w.together);
      if (no) throw new No(no);
    }
    const got = await boards.pick(e, w, {
      ...{ carried: FOLLOWS, behind: behindOf(e), words: writing.wordsOf, more: moreFor(w.together) },
    });
    const shut = desk.locks.list(e);
    got.stacks = w.together
      ? stacksOf(
          b.layout,
          w.cards.filter((id) => !shut.includes(id)),
          (p) => writing.titleOf(e, p),
        )
      : [];
    got.results = new Map();
    for (const [i, { p, name }] of got.go.entries()) {
      if (!isResult(p.app)) continue;
      const r = await results.load(e, p);
      if (!r) throw new No(`“${name}” can’t be read just now. Try again in a moment.`);
      if (r.no) throw new No(`“${name}”: ${r.no}`);
      got.results.set(p.id, r);
      // On a board that stays shared friends keep what was there when this was pressed, also after a restart.
      if (w.stays) got.parts[i].stamp = `result ${r.key}`;
    }
    return { ...got, stamp: stampOf(w, got.parts, got.saved, got.feeders, got.stacks) };
  };

  /** What the window shows: the board's cards, those ticked, what goes with each, and how it stands. */
  const offer = (email, what) =>
    tried(async () => {
      const e = low(email),
        on = shows.get(e),
        same = on && !on.preview && on.board === what.board ? on : null,
        before = same && !what.cards ? same.what : last?.names(e, what.board) || {},
        w = asked({ email: e, ...before, ...what }),
        list = desk.list(e),
        b = list.find((x) => x.id === w.board);
      if (!b) return bad(409, 'That board isn’t saved yet.');
      const at = new Map(b.layout.panes.map((p) => [p.id, p])),
        fits = new Set(b.layout.panes.filter((p) => !whyNot(p, w.together)).map((p) => p.id)),
        whyOf = (c) => whyNot(at.get(c.id), w.together) || came.get(c.id)?.no || inWords(c.why),
        note = new Map(b.layout.panes.filter((p) => p.app === 'note').map((p) => [p.id, p])),
        /** How many boards have this note: what a friend writes shows on all of them. */
        boardsWith = (piece) => list.filter((x) => x.layout.panes.some((p) => p.piece === piece)).length;
      const set = await boards.offer(
          e,
          w.cards ? { ...w, cards: w.cards.filter((id) => fits.has(id)) } : w,
          behindOf(e),
          writing.wordsOf,
          moreFor(w.together),
        ),
        came = new Map();
      for (const c of set.cards)
        if (c.on && c.result) {
          const r = await results.load(e, at.get(c.id));
          if (r?.no) fits.delete(c.id);
          came.set(c.id, r);
        }
      const shut = new Set(desk.locks.list(e)),
        stacks = w.together
          ? b.layout.panes.filter(isFolder).map((p) => ({
              ...{ id: p.id, name: writing.titleOf(e, p) || 'Stack', kind: 'Stack', stack: true, near: true },
              ...(shut.has(p.id)
                ? { why: 'It’s marked as sensitive.', out: 'private' }
                : { on: !!w.cards?.includes(p.id) }),
            }))
          : [];
      const cards = set.cards.map((c) =>
          c.why || !fits.has(c.id)
            ? {
                id: c.id,
                name: c.name,
                kind: c.kind,
                near: c.near,
                why: whyOf(c),
                out: outOf(at.get(c.id).app, whyOf(c)),
              }
            : note.has(c.id)
              ? {
                  ...c,
                  note: true,
                  // Working together, friends get this very title. Else it's for the owner alone: friends get none that the note gave itself.
                  title: w.together
                    ? writing.titleOf(e, note.get(c.id)) || 'Note'
                    : note.get(c.id).name || note.get(c.id).title || c.name,
                  writes: !!c.on && w.writes.includes(c.id),
                  boards: boardsWith(note.get(c.id).piece),
                }
              : c.result
                ? { ...c, is: at.get(c.id).app, words: came.get(c.id)?.out?.text ?? null, empty: !came.get(c.id)?.out }
                : c,
        ),
        all = [...cards, ...stacks],
        chosen = { ...w, cards: all.filter((c) => c.on).map((c) => c.id) };
      chosen.writes = chosen.writes.filter((id) => chosen.cards.includes(id) && note.has(id));
      const here = {
        status: 200,
        host: new URL(origin).host,
        cards: all,
        title: w.title,
        by: w.by || '',
        chosen,
        now: state(e),
        ...(levels ? { people: levels.state(e, w.board) } : {}),
      };
      const wrong = w.people.find((x) => !oneAddress(x));
      if (wrong) return { ...here, hold: `“${wrong.slice(0, 60)}” isn’t an email address.` };
      if (w.people.length > MAX_PEOPLE) return { ...here, hold: `At most ${MAX_PEOPLE} friends at once.` };
      try {
        return { ...here, stamp: (await choose(e, chosen)).stamp };
      } catch (x) {
        if (!(x instanceof No)) throw x;
        return { ...here, hold: inWords(x.message) };
      }
    });
  return { asked, tried, choose, offer };
}
