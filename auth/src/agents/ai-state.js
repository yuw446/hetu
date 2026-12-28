import { stepsOf, ASKS } from '../../desk/agents/why.js';
import { FROZEN } from '../../desk/cards/frozen-rules.js';
import { PAINTER } from '../cards/painters.js';
import { WAITS, asksOne, watches } from '../../desk/cords/patch.js';
import { askedOf } from '../../desk/cords/switch-rules.js';
import { SOURCES } from '../../desk/cards/source-rules.js';
// What the desk is told of a board's AI cards and chains: how each stands, and why one can't run.

export function makeAiState(ai) {
  const {
    GIVES,
    keysNow,
    hasKey,
    clients,
    album,
    tickets,
    sends,
    jobs,
    feeds,
    searches,
    isOwner,
    now,
    usage,
    q,
    chains,
    who,
    allowed24,
    left,
    moreRuns,
    layoutOf,
    loopState,
    apiState,
    painters,
    desk,
    notFor,
    minds,
    reading,
    queued,
    lacksFor,
    takes,
  } = ai;
  /** What a Source card read last. Nothing, once it's set to read something else. */
  function sourceState(e, p) {
    const may = isOwner(e) || !!SOURCES[p.from]?.all,
      r = may && feeds?.last(e, p);
    return {
      answer: r?.text || '',
      answeredAt: r?.changedAt || null,
      news: r?.news || '',
      checkedAt: r?.checkedAt || null,
      ...(may ? feeds?.about(e, p) : {}),
    };
  }
  /** What its AI can't take of what's plugged in (ai-takes.js), and how many of a style's pictures it gets and of its tools on a plan, each only if there is any. */
  const takenIn = (e, layout, p) => {
    const { leaves, looks, kit } = takes(e, layout, p);
    return { ...(leaves.length ? { leaves } : {}), ...(looks ? { looks } : {}), ...(kit ? { kit } : {}) };
  };
  /** Every Semantic and arrival card of a board: what it holds, and whether it's waiting or running, with what it has written so far. */
  function state(email, board) {
    const e = who(email),
      layout = layoutOf(e, board),
      mine = chains.filter((c) => c.email === e && c.board === board);
    if (!layout) return { status: 404, error: 'There’s no board by that id.' };
    const search = searches?.look(e);
    let seen; // one look at the boards for all the cards: this is asked for often
    const cards = layout.panes
      .filter((p) => GIVES.has(p.app))
      .map((p) => {
        const { id } = p,
          keyNo = ['ai', 'paint', 'route'].includes(p.app) ? notFor(e, p, undefined, (seen ??= keysNow(e))) : '';
        const r = q.get.get(e, id),
          on =
            mine.findLast((c) => c.running.has(id))?.running.get(id) ||
            (mine.some((c) => c.loops.has(id)) ? { partial: '' } : null),
          off = mine.find((c) => c.away.has(id))?.away.get(id).on,
          lack = off && !on ? lacksFor(e, p) : null,
          since = lack ? mine.find((c) => c.away.has(id)).away.get(id).at : 0;
        return {
          card: id,
          ask: r?.ask || '',
          answer: p.app === 'paint' && !album?.has(e, r?.answer) ? '' : r?.answer || '',
          answeredAt: r?.answered_at || null,
          by: r?.who || '',
          problem: r?.problem || '',
          ...(keyNo ? { keyNo } : {}),
          ...takenIn(e, layout, p),
          ...(['route', 'chain', 'loop'].includes(p.app) ? { way: r?.way || '' } : {}),
          ...(p.app === 'route' && p.by === 'model' ? { sure: r?.sure ?? null } : {}),
          // The options it last chose from, which may have changed since.
          ...(asksOne(p) && r?.way
            ? { chose: q.history.all(e, id, 5).find((x) => x.ended && !x.problem)?.ask || '' }
            : {}),
          ...(p.app === 'loop' ? { loop: loopState(e, layout, p, mine) } : {}),
          ...(['ask', 'loop'].includes(p.app)
            ? {
                asking: mine
                  .filter((c) => c.held.has(id))
                  .map((c) => ({
                    chain: c.id,
                    at: c.held.get(id).at,
                    text: c.held.get(id).text,
                    ...(c.ticket ? { ticket: tickets?.original(c.ticket) || null } : {}),
                  })),
              }
            : {}),
          ...(p.app === 'send'
            ? {
                to: sends?.info(e, id) || null,
                asking: mine
                  .filter((c) => c.held.has(id))
                  .map((c) => {
                    const h = c.held.get(id);
                    return { chain: c.id, at: h.at, text: h.text, n: h.n, to: h.to, each: h.each };
                  }),
              }
            : {}),
          ...(p.app === 'job' ? { job: jobs()?.info(e, id) || null } : {}),
          ...(p.app === 'source' ? sourceState(e, p) : p.app === 'api' ? apiState(e, p) : {}),
          ...(p.app === 'ai' && search ? { search: search(id) } : {}),
          ...(p.evolve
            ? { saying: mine.filter((c) => c.from === id && c.say && !c.running.size).map((c) => c.say) }
            : {}),
          state: on ? 'running' : mine.some((c) => c.waiting.has(id) && !queued(c)) || off ? 'waiting' : 'idle',
          ...(off && !on
            ? {
                waitsFor: lack?.on || off,
                ...(lack?.app ? { waitsApp: lack.app, ...(lack.needs ? { waitsNeeds: lack.needs } : {}) } : {}),
                ...(since ? { since } : {}),
              }
            : {}),
          ...(r?.problem ? { problemAt: failedAt(e, id, r), ...(r.fix ? { fix: r.fix } : {}) } : {}),
          ...(on
            ? {
                partial: on.partial,
                run: on.run,
                ...(on.at ? { began: on.at } : {}),
                ...(on.steps ? { steps: on.steps } : {}),
                ...(on.wants ? { wants: on.wantsFrom } : {}),
              }
            : {}),
        };
      });
    // When each timer last went off, and its schedule then, so the open page can set off the custom cards plugged into it.
    const on = new Set(layout.panes.filter((p) => p.app === 'timer').map((p) => p.id));
    const went = Object.fromEntries(
      q.timers
        .all()
        .filter((r) => r.email === e && on.has(r.pane))
        .map((r) => [r.pane, [r.since, r.what]]),
    );
    // How many runs are waiting their turn, by the card that set them off.
    const line = {};
    for (const c of mine) if (queued(c)) line[c.from] = (line[c.from] || 0) + 1;
    // The cards those will run first, and how many runs go before.
    const behind = {};
    for (const c of mine)
      if (queued(c))
        for (const id of c.waiting.keys()) behind[id] ??= mine.filter((o) => o.id < c.id && o.from === c.from).length;
    // Where all that holds them up is a yes: the card that waits for it, by those same cards and by the one that set them off.
    const held = {};
    for (const c of mine) {
      const first = queued(c) && mine.find((o) => o.from === c.from && !o.beside);
      if (!first || first.running.size || first.away.size || [...first.waiting.keys()].length) continue;
      const card = [...first.held.keys()].find(
        (id) => !first.held.get(id).job && layout.panes.some((p) => p.id === id),
      );
      if (card) for (const id of [c.from, ...c.waiting.keys()]) held[id] ??= card;
    }
    // How many chains wait for a yes, on every board.
    const asking = {};
    for (const c of chains)
      if (c.email === e && c.held.size) {
        const l = layoutOf(e, c.board),
          n = [...c.held.keys()].filter((id) => !c.held.get(id).job && l?.panes.some((p) => p.id === id)).length;
        if (n) asking[c.board] = (asking[c.board] || 0) + n;
      }
    const meters = Object.fromEntries(
      layout.panes
        .filter((p) => p.app === 'usage')
        .map((p) => {
          const was = p.on ? q.meterOf.get(e, p.id) : null,
            mark = was?.what === watches(p) ? was : null;
          return [
            p.id,
            {
              value: reading(e, board, p),
              ...(p.what === 'cost' ? { plan: usage.lately(e, p.of === 'all' ? null : board).plan } : {}),
              set: watches(p),
              firedAt: mark?.fired_at || null,
              over: !!mark?.over,
              owed: !!mark?.owed,
            },
          ];
        }),
    );
    return {
      status: 200,
      cards,
      went,
      queued: line,
      behind,
      held,
      asking,
      left: left(e),
      moreRuns: moreRuns(e),
      hasKey: !!hasKey(e, 'anthropic'),
      minds: minds(e),
      everywhere: desk.everywhere.of(e),
      ...(album ? { painters: painters(e) } : {}),
      usage: usage.of(e, board),
      meters,
    };
  }
  /** When a card's problem came: with its last run, or without one, as when it had no key to run with. */
  const failedAt = (e, id, r) => {
    const last = q.history.get(e, id, 1);
    return last?.problem === r.problem && last.ended ? last.ended : r.updated_at;
  };
  /** How far a run of this card gets, step by step (desk/agents/why.js). It only looks: nothing is asked, spent or changed. */
  function check(email, board, card) {
    const e = who(email),
      layout = layoutOf(e, board),
      pane = layout?.panes.find((p) => p.id === card),
      all = pane && state(e, board),
      c = all?.cards.find((x) => x.card === card);
    if (!c) return { status: 404, error: 'There’s nothing to check on that card.' };
    const asks = ASKS.has(pane.app) && (pane.app !== 'route' || asksOne(pane)),
      paint = pane.app === 'paint',
      id = pane.who || (paint ? PAINTER : 'claude'),
      engine = paint ? 'picture' : 'model';
    const known = asks ? (paint ? painters(e) : minds(e)).find((m) => m.id === id) : null,
      shared = id === 'client' ? clients?.list(e, engine).find((m) => m.id === pane.model) : null,
      last = q.history.get(e, card, 1);
    const fed = layout.cables.some(
      (x) => x.to === card && (x.in === 'prompt' || (['paint', 'route'].includes(pane.app) && x.in === 'text')),
    );
    const f = {
      app: pane.app,
      wait: !!pane.wait,
      asked: pane.app === 'route' ? askedOf(pane).some(Boolean) : !!c.ask.trim(),
      fed,
      asks,
      runs: { left: left(e), most: allowed24(e) },
      state: c.state,
      held: !!c.asking?.length,
      behind: !!all.held[card],
      problem: c.problem,
      fix: c.fix || '',
      endedAt: c.problemAt || last?.ended || null,
      since: c.since || (c.state === 'running' && last && !last.ended ? last.at : null),
      line: clients?.placed?.(e, card) || null,
      cant: c.leaves?.find((x) => x.stops)?.say || '',
      ...(asks
        ? {
            who:
              id === 'client'
                ? { client: true, name: shared?.name, gone: !shared }
                : {
                    ...(id === 'lent' ? { lent: true } : {}),
                    name: known?.name,
                    ready: known?.ready,
                    why: c.keyNo || '',
                    gone: !known,
                  },
            lack: shared && !shared.on ? lacksFor(e, pane) : null,
            on: id === 'client' ? clients.nameOf(e, String(pane.model).split('/')[0]) : '',
          }
        : {}),
    };
    if (f.on && String(pane.model).startsWith('any/')) f.on = '';
    return {
      status: 200,
      at: now(),
      ...stepsOf(f),
      leaves: c.leaves || [],
      problem: [WAITS, FROZEN].includes(f.problem) ? '' : f.problem,
      fix: f.problem ? f.fix : '',
    };
  }

  return { state, check };
}
