// What a suggestion for a board would do: its steps, done one after another by the MCP's own functions, and told in Hetu's words. For what a Work
// chat's agent suggests (board-offers.js) and for the AIs on the MCP (board-gate.js).
import crypto from 'node:crypto';
import { actingAs } from '../boards/seal.js';
import { sense } from '../boards/locks.js';
import { makeBoardLines, shown } from './board-lines.js';
import { STEP_TOOLS } from './board-tools.js';

const SLOW = 500; // everything else on the server waits while steps are tried out
/** What can't be done, in words for whoever asked. */
export class No extends Error {}
/** They take too long to try out just now, which says nothing against them: the server may be busy. */
export class Slow extends No {}
const SLOW_STEPS =
    'Hetu took too long to check these steps just now, so nothing was suggested and nothing changed. That says nothing against them. Call again with fewer steps at once.',
  SLOW_ONE =
    'Hetu was too slow to check this just now, so nothing was suggested and nothing changed. That says nothing against it. Call again with the same in a moment. If that fails too, tell Fran that Hetu was too slow for this change, and to ask you again later. Don’t give Fran the change to make by hand.';
export const BUSY = 'Hetu is too busy to check this just now, so nothing was done. Try again in a moment.';
/** Lines by their ids alone: a name on a card may be a closed one's. */
export const plainly = (lines) =>
  lines.map((l) => ({
    step: l.step,
    [l.do]:
      l.cord || (l.do === 'give' && Object.fromEntries(l.rows.map((x) => [x.name, x.as]))) || l.card || l.n || true,
  }));

/** desk, made: as in server.js. shut(email): (pane) => whether it's closed to agents. refuses(email): null, or (tool, args, layout) => why a step is refused, or ''. ownCards: own-cards.js, for a Work chat's suggestions, whose card is the chat's. A suggestion is { id, board, steps, why, conn, agent, before, known }, with steps as JSON, and for settings that move (../custom/made-moves.js) with settings, as JSON too, and codes. */
export function makeBoardPlay({
  desk,
  made,
  moves = null,
  shut: shutFor,
  slow = () => SLOW,
  refuses = () => null,
  ownCards = null,
}) {
  const linesOf = makeBoardLines({ made, boardNamed: (e, v) => desk.look(e).find((b) => b.id === v)?.name }),
    boardOf = (e, id) => desk.look(e).find((b) => b.id === id);
  /** The same as it is right now, for all the cards of a board: asked card by card it goes over every board each time. */
  const shutNow = (e) => {
    const shut = shutFor(e);
    return shut.now ?? shut;
  };
  /** What the owner can't see in the lines and an Apply stands for all the same: what the cards in them are, and what feeds them. In the order of nameOf(id), since a card comes to the front with a press. */
  function reach(e, lines, layout, nameOf) {
    const ids = new Set(
        lines.flatMap((l) =>
          l.cord
            ? [l.cord.from, l.cord.to]
            : l.do === 'give'
              ? [l.from.card, l.to.card]
              : [l.card, ...(l.cards || []).map((c) => c.card)],
        ),
      ),
      shut = shutNow(e);
    return layout.panes
      .filter((p) => ids.has(p.id))
      .sort((a, b) => (nameOf(a.id) < nameOf(b.id) ? -1 : 1))
      .map((p) => [
        sense(p),
        (p.made && made.get(e, p.made)?.stamp) || '', // its code and the sites it asks
        !!shut(p),
        layout.cables.filter((c) => c.to === p.id).map((c) => [c.from, c.out, c.in]),
      ]);
  }
  /**
   * Do the steps, for desk.trying or desk.asOne, which take all of it back when one can't be done. Answers { lines, left, stamp, give }: give, the
   * settings that move, isn't done here, and left says which have no place in a card's new code. Throws No, with the
   * tool's own words, but for a step at a card that's closed to agents: those could tell what it holds.
   */
  function play(e, r, taken = []) {
    const since = performance.now(),
      steps = JSON.parse(r.steps),
      lines = [];
    let was = boardOf(e, r.board)?.layout;
    if (!was) throw new No('That board isn’t there any more.');
    const shut = shutFor(e),
      refused = refuses(e),
      closed = was.panes.filter(shutNow(e)).map((p) => p.id);
    // A card that a step made → "step1", by which later steps name it. Its id is another one each time. before: how many steps went before these.
    const fresh = new Map(),
      { before = 0, known: earlier = {} } = r;
    const real = (v) =>
      typeof v === 'string'
        ? ([...fresh].find(([, k]) => k === v)?.[0] ?? (Object.hasOwn(earlier, v) ? earlier[v] : v))
        : Array.isArray(v)
          ? v.map(real)
          : v && typeof v === 'object'
            ? Object.fromEntries(
                Object.entries(v).map(([k, x]) => [k, ['prompt', 'prompt_edits'].includes(k) ? x : real(x)]),
              )
            : v;
    for (const [at, { tool, args: given }] of steps.entries()) {
      const i = before + at;
      const args = real(given);
      if (!STEP_TOOLS.includes(tool)) throw new No(`${shown(tool)} can’t be suggested here.`);
      if (
        args.kind === 'video' ||
        was.panes.some((p) => p.id === args.card && p.app === 'shot' && tool === 'board_set_card')
      )
        throw new No(`Step ${i + 1}: a Video card can’t be filled in from here yet.`); // its pictures are kept apart from the board
      const why = refused?.(tool, args, was);
      if (why) throw new No(`Step ${i + 1}: ${why}`);
      const act = () =>
          actingAs(r.conn, () =>
            made.tool(e, tool, { ...args, board: r.board, author: 'claude', conn: r.conn, agent: r.agent || '' }),
          ),
        got = ownCards ? ownCards.during(e, r.card, r.board, tool, act) : act();
      const text = JSON.stringify(args);
      if (got.status !== 200) {
        const later = was.panes.some(
          (p) => p.made && !taken.includes(p.made) && text.includes(p.id) && made.waitsOn(e, p.made),
        );
        const no = new No(
          closed.some((id) => text.includes(id))
            ? `Step ${i + 1} can’t be done: one of its cards is closed to AIs.`
            : `Step ${i + 1}: ${got.message}${later ? ' New code for one of these cards waits for Fran, and its sockets are there only once Fran uses it. Its cords can go in once Fran has used it.' : ''}`,
        );
        no.step = i + 1;
        throw no;
      }
      const is = boardOf(e, r.board).layout,
        does = linesOf(e, tool, args, was, is, got);
      for (const p of is.panes) if (!was.panes.some((x) => x.id === p.id)) fresh.set(p.id, `step${i + 1}`);
      if (!does.length) throw new No(`Step ${i + 1} changes nothing. Leave it out.`);
      if (does.some((l) => l.do === 'other')) throw new No(`Step ${i + 1} changes more than Hetu can show Fran yet.`);
      lines.push(...does.map((l) => ({ step: i + 1, ...l })));
      was = is;
      if (performance.now() - since > slow()) throw new Slow(steps.length > 1 ? SLOW_STEPS : SLOW_ONE);
    }
    const at = (id) => was.panes.find((p) => p.id === id),
      moved = moves
        ? moves.plan(e, JSON.parse(r.settings || '[]'), r.codes || [], {
            here: (id) => !!at(id),
            shut: (id) => shut(at(id)),
            cardOf: (x) => linesOf.card(e, typeof x === 'string' ? at(x) : x),
          })
        : { lines: [], left: [] };
    lines.push(...moved.lines);
    const known = (x) => [...fresh].reduce((text, [id, as]) => text.replaceAll(id, as), JSON.stringify(x)),
      stamp = crypto
        .createHash('sha256')
        .update(
          JSON.stringify([r.id, r.board, r.steps, r.why]) +
            known([lines, moved.left, reach(e, lines, was, (id) => fresh.get(id) ?? id)]),
        )
        .digest('hex');
    return {
      lines: JSON.parse(known(lines)),
      left: moved.left,
      give: moved.give,
      stamp,
      made: Object.fromEntries([...fresh].map(([id, as]) => [as, id])),
    };
  }
  /** taken: the custom cards whose waiting changes count as used already, for steps that go with them. An Apply never does that. */
  const tryOut = (e, r, taken = []) =>
    taken.length
      ? made.asTaken(e, taken, (no) => {
          if (no) throw new No(no);
          return play(e, r, taken);
        })
      : desk.trying(e, () => play(e, r));
  return { boardOf, play, tryOut, cardOf: linesOf.card };
}
