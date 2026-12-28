// Choosing who runs the AI (desk/agents/board-ai.js): on one board, or everywhere. Only the desk page asks for either; no tool does.
import { KINDS, aiKind, asRun, follow, keepOwn, safeAi } from '../../desk/agents/board-ai.js';
import { MODEL } from '../../desk/boards/layout.js';

export function makeAiBoards({ desk, who, album, painters, minds, usual, loopsOn, trail, lookIn }) {
  const bad = (status, error, more = {}) => ({ status, error, ...more });
  /** Why this can't be chosen, or null. to: '' for no choice. */
  function wrong(e, kind, to, model) {
    if (!KINDS.includes(kind)) return bad(400, 'Say for words or for pictures.');
    if (kind === 'pictures' && !album) return bad(403, 'Picture cards aren’t set up here.');
    if (!to) return null;
    if (to === 'lent') return bad(400, 'A computer that’s lent to you is chosen on each card.');
    const m = (kind === 'pictures' ? painters(e) : minds(e)).find((x) => x.id === to);
    if (!m) return bad(400, 'That isn’t in Settings any more. Choose another.');
    if (!m.ready && to !== 'client') return bad(400, `Add your ${m.company} API key in Hetu’s settings first.`);
    const known = kind === 'pictures' ? m.models.map((x) => x.id) : m.named?.map((x) => x.id);
    if (known ? !(known.includes(model) || (!model && to !== 'client')) : model ? !MODEL.test(model) : !m.model)
      return bad(400, 'Choose a model first.');
    return null;
  }
  const said = (e, kind, to, model, count) => ({
    do: 'board-ai',
    by: 'person',
    who: e,
    kind,
    ai: to || 'none',
    ...(model ? { model } : {}),
    count,
  });

  /**
   * On one board, for its words or its pictures. b: { kind, who, model, hurry, cards, version }: cards are those that follow it from now on. Every
   * other card keeps what it runs with now, as its own choice. who 'all': what's chosen for everywhere. No who: the board has none any more, and no card changes.
   */
  function setBoard(email, id, b) {
    const e = who(email),
      board = desk.list(e).find((x) => x.id === id),
      kind = b?.kind,
      all = b?.who === 'all',
      from = all ? desk.everywhere.of(e)?.[kind] : b,
      to = String(from?.who || ''),
      model = String(from?.model || '');
    if (!board) return bad(404, 'There’s no board by that id.');
    if (!Array.isArray(b?.cards ?? [])) return bad(400, 'Say for words or for pictures.');
    if (all && !to) return bad(409, 'Nothing is chosen for all of Hetu any more. Choose another.');
    const no = wrong(e, kind, to, model);
    if (no) return no;
    if (Number(b.version) !== board.version)
      return bad(409, 'This board changed meanwhile. Look at it again.', { board });
    if (loopsOn(e, id))
      return bad(409, 'A loop is running these cards with the runs you allowed. Stop it, or let it end, first.');
    const cards = new Set(to ? (b.cards || []).map(String) : []),
      panes = structuredClone(board.layout.panes),
      was = { ...board.ai };
    for (const p of panes)
      if (aiKind(p) === kind) {
        if (cards.has(p.id)) follow(p);
        else keepOwn(p, was, usual('claude'));
      }
    const next = safeAi({ ...was, [kind]: to ? { who: to, model, hurry: from.hurry === true, all } : null });
    return trail.around(
      { ...said(e, kind, to, model, cards.size), board: id },
      () => {
        const r = desk.setAi(e, id, { ...board, ai: next, layout: { ...board.layout, panes } }, usual('claude'));
        if (r.status === 200) lookIn(e);
        return r;
      },
      { kind: 'grant' },
    );
  }

  /** What a choice for everywhere does to the boards: [{ board, ai, panes, runs: whether some card gets another AI }], only those it changes. */
  function changes(e, b) {
    const { kind } = b,
      ticked = new Set((b.boards || []).map(String)),
      copy = b.who && safeAi({ [kind]: { who: b.who, model: b.model, hurry: b.hurry === true, all: true } })?.[kind];
    return desk.list(e).flatMap((board) => {
      const its = board.ai?.[kind],
        cards = board.layout.panes.filter((p) => aiKind(p) === kind),
        takes = !!copy && (cards.length ? ticked.has(board.id) : !!its?.all);
      if (!takes && !its?.all) return [];
      const panes = structuredClone(board.layout.panes),
        ai = safeAi({ ...board.ai, [kind]: takes ? copy : { ...its, all: false } });
      if (takes) for (const p of panes) if (aiKind(p) === kind) follow(p);
      const run = (list, by) => JSON.stringify(list.filter((p) => aiKind(p) === kind).map((p) => asRun(p, by)));
      if (
        JSON.stringify(ai) === JSON.stringify(board.ai) &&
        JSON.stringify(panes) === JSON.stringify(board.layout.panes)
      )
        return [];
      return [{ board, ai, panes, runs: run(panes, ai) !== run(board.layout.panes, board.ai) }];
    });
  }
  const readable = (b) => KINDS.includes(b?.kind) && Array.isArray(b.boards ?? []);
  /** The ids of the boards that this choice changes, for whoever guards some of them. */
  const touched = (email, b) => (readable(b) ? changes(who(email), b).map((x) => x.board.id) : []);

  /**
   * Everywhere, for words or for pictures. b: { kind, who, model, hurry, boards: the ids of those whose cards all follow it from now on, versions: { id: the one
   * the page saw } }. Boards with no such cards yet follow it once they get one. The others keep what they have. All of it is done, or none.
   */
  function setEverywhere(email, b) {
    const e = who(email),
      kind = b?.kind,
      to = String(b?.who || ''),
      model = String(b?.model || '');
    if (!readable(b)) return bad(400, 'Say for words or for pictures.');
    const no = wrong(e, kind, to, model);
    if (no) return no;
    const all = desk.list(e),
      old = all.filter((x) => x.layout.panes.some((p) => aiKind(p) === kind) && b.versions?.[x.id] !== x.version);
    if (old.length) return bad(409, 'A board changed meanwhile. Look again, then press it once more.', { boards: all });
    const news = changes(e, { ...b, who: to, model }),
      busy = news.find((x) => x.runs && loopsOn(e, x.board.id));
    if (busy)
      return bad(
        409,
        `A loop is running on “${busy.board.name}” with the runs you allowed. Stop it, or leave that board out.`,
      );
    return trail.around(
      said(e, kind, to, model, news.length),
      () => {
        let held = null;
        try {
          desk.asOne(e, () => {
            const next = to ? { who: to, model, hurry: b.hurry === true } : null;
            desk.everywhere.set(e, safeAi({ ...desk.everywhere.of(e), [kind]: next }));
            for (const { board, ai, panes } of news) {
              const r = desk.setAi(e, board.id, { ...board, ai, layout: { ...board.layout, panes } }, usual('claude'));
              if (r.status === 200) continue;
              held = { ...r, on: board.name };
              throw held;
            }
          });
        } catch (err) {
          if (err !== held || !held) throw err;
          return held;
        }
        lookIn(e);
        return { status: 200, everywhere: desk.everywhere.of(e), boards: desk.list(e) };
      },
      { kind: 'grant' },
    );
  }
  return { setBoard, setEverywhere, touched };
}
