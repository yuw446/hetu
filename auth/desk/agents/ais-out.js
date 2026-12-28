// What leaves the Connected AIs card, and where it could lead. No page in here, only the rules: the server (src/agents/ai-outs.js) goes by
// them, and the open board (ais.js) says so.
import { carried, STEPS, setOff, nextInLine } from '../cords/patch.js';
import { isToolCord, toolsOf, workers } from './uses.js';

/** The outlets by what happens: a call is over, an AI waits for a yes, and the number that's always there. */
export const OUTS = { call: ['text', 'trigger'], waits: ['waits'], busy: ['busy'] };

/** The steps of a chain that go off at once. */
export const startsOf = (layout, id, kind) =>
  kind === 'waits'
    ? setOff(layout, id, 'waits')
    : [...new Set([...setOff(layout, id, 'trigger'), ...nextInLine(layout, id, 'text')])];

/**
 * What could go out, run or change by these outlets of a card, on any of the person's boards ([{ id, layout }], joined as in nest.js):
 * { need: [{ why, card }], cards: [{ board, pane }] }, every card it reaches. why: 'ai', a card that starts a run, 'agent', one that may use
 * other cards, 'sends', one that may send to an outside service, and 'rows', a Records card that could be changed.
 * It follows each cord however far, into the board a Chain card runs and out again, and into the tools of a Semantic card. An Ask me first
 * card asks by itself, so what comes after one isn't counted.
 * hosts(pane): the services a custom card may ask. armed(pane): whether a Chain card's board has a Semantic card with tools.
 */
export function reachOf(boards, id, outs, hosts, armed) {
  const all = new Map(boards.flatMap((b) => b.layout.panes.map((pane) => [pane.id, { board: b, pane }]))),
    need = new Map(),
    cards = new Map(),
    first = all.get(id);
  const add = (why, card) => need.set(`${why} ${card}`, { why, card });
  const next = first
    ? first.board.layout.cables
        .filter((c) => c.from === id && outs.includes(c.out) && !isToolCord(first.board.layout, c))
        .map((c) => c.to)
    : [];
  while (next.length) {
    const x = all.get(next.pop());
    if (!x || cards.has(x.pane.id)) continue;
    const { board, pane: p } = x,
      { layout } = board;
    cards.set(p.id, x);
    if (p.app === 'ask') continue;
    if (p.app === 'records') add('rows', p.id);
    if (['send', 'api'].includes(p.app) || (p.app === 'made' && hosts(p).length)) add('sends', p.id);
    else if (STEPS.has(p.app) && !['source', 'api'].includes(p.app) && !(p.app === 'leave' && board !== first.board))
      add('ai', p.id); // where a chain on another board ends isn't a run of its own
    const tools = toolsOf(layout, p.id);
    if (tools.length || (p.app === 'chain' && armed(p))) add('agent', p.id);
    for (const t of tools) next.push(...workers(layout, t).map((w) => w.id));
    for (const c of carried(layout)) if (c.from === p.id && !isToolCord(layout, c)) next.push(c.to);
    for (const y of all.values())
      if (
        (p.app === 'chain' && y.pane.app === 'enter' && y.board.id === p.board) ||
        (p.app === 'leave' && y.pane.app === 'chain' && y.pane.board === board.id)
      )
        next.push(y.pane.id);
  }
  return { need: [...need.values()], cards: [...cards.values()] };
}
export const needsYes = (...x) => reachOf(...x).need;
/** How busy the AIs are, 0 to 1: ten calls in the last minute is 1. */
export const busyOf = (calls, now) =>
  Math.min(1, calls.filter((c) => c.state !== 'refused' && c.at > now - 60_000).length / 10);

/** What a yes would do, in one line. need: from needsYes. nameOf(card): '' for one that isn't on this board. */
export function wouldDo(need, nameOf) {
  const of = (why) => {
    const names = [...new Set(need.filter((n) => n.why === why).map((n) => nameOf(n.card)))],
      known = names.filter(Boolean).map((n) => `“${n}”`);
    return names.length
      ? [...known, ...(known.length < names.length ? ['a card on another board'] : [])].join(', ')
      : '';
  };
  const all = [
    ['ai', (x) => `run ${x}`],
    ['agent', (x) => `let ${x} use other cards`],
    ['sends', (x) => `send this outside Hetu through ${x}`],
    ['rows', (x) => `change rows in ${x}`],
  ]
    .map(([why, say]) => {
      const x = of(why);
      return x && say(x);
    })
    .filter(Boolean);
  return `Go on? It would ${all.length > 1 ? `${all.slice(0, -1).join(', ')} and ${all.at(-1)}` : all[0]}.`;
}
