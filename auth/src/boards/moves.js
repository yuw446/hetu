// Moving cards to another board (desk/boards/move.js has the rules). Both boards are saved together or neither is, so no card is ever lost or left on two.
//
// What's kept by a card's id goes on: what it holds, its versions, whether it's sensitive, and what that card itself was allowed. What was allowed on the
// old board stays there: a yes for a Key card's cord is kept by its board (keycards.js), and so is a sensitive card's unlocking (check.js).
// Nothing starts: a move presses no Start (wait stays), and a card in a chain has only the cords that came along.
import { SYSTEM, homeOnly } from '../../desk/cards/system-rules.js';
import crypto from 'node:crypto';
import { aiKind, keepOwn } from '../../desk/agents/board-ai.js';
import { MAX_BOARDS } from '../../desk/boards/layout.js';
import { goesRound, isBoardCard } from '../../desk/boards/nest.js';
import { moved } from '../../desk/boards/move.js';

/** usual: Claude's usual model, which a card without a choice of its own is asked with. strict(email, board): whether that board lets its cards ask fewer sites than usual (custom/board-sites.js). */
export function makeMoves({ db, desk, made, usual = () => null, strict = () => false }) {
  const bad = (error, status = 400) => ({ status, error }),
    same = (a, b) => JSON.stringify(a || null) === JSON.stringify(b || null);

  /** body: { board, cards, to: a board's id, or name for a new one, version, toVersion }. by: 'claude' for an agent (custom/made-carry.js), between boards
   *  there are, which may move less (changeBoth in desk.js). Answers { from, to: both boards as saved, cards, tops, cut }. */
  function move(email, body, by = 'you') {
    const e = String(email).toLowerCase(),
      all = desk.list(e),
      b = all.find((x) => x.id === String(body?.board ?? '')),
      asked = Array.isArray(body?.cards) ? body.cards.map(String) : [];
    const old = body?.to === undefined ? null : all.find((x) => x.id === String(body.to));
    if (!b) return bad('That board isn’t here any more.', 404);
    if (body?.to !== undefined && !old) return bad('The board to move them to isn’t here any more.', 404);
    if (old === b) return bad('They’re on that board already.');
    if (by !== 'you' && strict(e, b.id))
      return bad(
        'That board has rules of its own for which sites its cards may ask, so only Fran moves cards off it, on the desk.',
      );
    if (!old && all.length >= MAX_BOARDS) return bad(`${MAX_BOARDS} boards is the most.`);
    // Made on a page that hadn't heard of a change elsewhere yet: it takes that in first.
    if (Number(body.version) !== b.version || (old && Number(body.toVersion) !== old.version))
      return bad('A board changed meanwhile. Try again in a moment.', 409);
    const to = old || {
      id: `b-${crypto.randomBytes(8).toString('hex')}`,
      name:
        String(body?.name ?? '')
          .trim()
          .slice(0, 60) || 'New board',
      position: Math.min(1000, Math.max(0, ...all.map((x) => x.position)) + 1),
      version: 0,
      ...(b.ai ? { ai: structuredClone(b.ai) } : {}),
      layout: { v: b.layout.v, camera: { x: 0, y: 0, scale: 1 }, panes: [], deck: [], cables: [] },
    };
    const r = moved(b.layout, asked, to.layout),
      went = new Set(r.cards);
    if (r.problem) return bad(r.problem);
    if (b.layout.panes.some((p) => went.has(p.id) && isBoardCard(p) && goesRound(all, to.id, p.board)))
      return bad('One of them is that board, or has it inside, so it can’t go there.');
    if (to.id !== SYSTEM && b.layout.panes.some((p) => went.has(p.id) && homeOnly(p)))
      return bad('The Trusted agents card stays on the System board, so no agent is told whom you trust.');
    // The same AI goes on answering a card that followed its old board's choice, whatever the new board's is.
    if (!same(b.ai, desk.everywhere.settle(e, to.ai, to.layout.panes)))
      for (const p of r.to.panes) if (went.has(p.id) && aiKind(p)) keepOwn(p, b.ai, usual());
    const theirs = desk.given(
      e,
      new Set(
        made
          .list(e)
          .filter((a) => a.given)
          .map((a) => a.id),
      ),
    );
    const save = () => saved(e, b, to, r, theirs, went, by);
    return by === 'you'
      ? save()
      : desk.changeBoth(
          e,
          [b, to],
          [
            { ...b, layout: r.from },
            { ...to, layout: r.to },
          ],
          save,
        );
  }
  /** Both boards as they are now. */
  function saved(e, b, to, r, theirs, went, by) {
    db.exec('SAVEPOINT moves');
    try {
      desk.markGiven(
        e,
        b.layout.panes.filter((p) => went.has(p.id) && theirs.card(p, b)).map((p) => p.id),
      ); // a stranger's, also away from the board that came in a file
      // The new place first, so the cards are always on a board: what's kept for one ends when it's on none.
      const size = (layout) => Buffer.byteLength(JSON.stringify(layout)),
        freed = Math.max(0, size(b.layout) - size(r.from)); // for a moment they're on both
      const put = desk.put(e, to.id, { ...to, layout: r.to }, by, null, '', freed),
        left = put.status === 200 ? desk.put(e, b.id, { ...b, layout: r.from }, by) : put;
      if (left.status !== 200) {
        db.exec('ROLLBACK TO moves; RELEASE moves');
        return left.board ? bad('A board changed meanwhile. Try again in a moment.', 409) : left;
      }
      db.exec('RELEASE moves');
      return { status: 200, from: left.board, to: put.board, cards: r.cards, tops: r.tops, cut: r.cut };
    } catch (err) {
      db.exec('ROLLBACK TO moves; RELEASE moves');
      throw err;
    }
  }
  return { move };
}
