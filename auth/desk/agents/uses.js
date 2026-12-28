// A card as a tool that an agent can use: what goes in, what comes out, and what using it would set off. It all comes from
// the card's own inlets and outlets (patch.js), so a custom card needs nothing extra. No page in here, only the rules: the
// server (src/agents/uses.js) and the open board (tool.js) both read them.
import { endsOf, heldIn, limitsOf, saysEnds } from '../cards/number-rules.js';
import { carried, portsOf, STEPS } from '../cords/patch.js';
import { insideOf, isFolder, facesOf, cardsOf } from '../boards/folder.js';

const at = (layout, id) => layout.panes.find((p) => p.id === id);
const TAKES = new Set(['text', 'number', 'trigger']); // what fits in a message. Video, sound and MIDI don't
export const MAX_ABOUT = 140,
  MAX_IN = 16_000;
const CHANGES = 'Rows to add, change or delete';

/**
 * What a card would be as a tool: { inputs, outputs }, each [{ name, type, label, card, port }], where card is the one that has the
 * port (in a folder, one inside it). Null when it isn't a kind that can be one, or has nothing an agent could give or get.
 */
export function toolOf(layout, id) {
  const p = at(layout, id);
  // Not a whole board as a card (nest.js), a card in one, or a folder that holds one: the server only sees the card, and a yes
  // here wouldn't cover the code in there.
  if (p?.board || id.includes('.') || (isFolder(p) && insideOf(layout, id).some((x) => isFolder(x) && x.board)))
    return null;
  if (p?.app === 'slider') {
    const { low, high } = limitsOf(p),
      ends = low === 0 && high === 1 ? {} : { from: low, to: high };
    const level = { name: 'level', type: 'number', label: 'Level', card: id, port: 'level', ...ends };
    return { inputs: [level], outputs: [level] };
  }
  if (p?.app === 'records') {
    const text = (name, label, more) => ({ name, type: 'text', label, card: id, port: name, ...more });
    return {
      optional: true,
      inputs: [
        text('find', 'Only rows with this text'),
        text('after', 'Only rows after this one, by its id'),
        text('changes', CHANGES, { changes: true }),
      ],
      outputs: [text('rows', 'The rows', { type: 'list' }), text('more', 'There are more: the id to go on after')],
    };
  }
  const mine = (side) =>
    (p?.app === 'made'
      ? portsOf(p)[side].map((port) => ({ card: id, port }))
      : isFolder(p)
        ? facesOf(layout, id)[side].filter((f) => f.shown && at(layout, f.card).app === 'made')
        : []
    ).filter((f) => TAKES.has(f.port.type) && !f.port.side); // a control is for a cord, not for an agent
  const named = (faces) => {
    const taken = new Set();
    return faces.map(({ card, port }) => {
      let name = port.name;
      for (let n = 2; taken.has(name); n++) name = `${port.name}_${n}`;
      taken.add(name);
      return {
        name,
        type: port.type,
        label: port.label,
        card,
        port: port.name,
        ...(port.to === undefined ? {} : { from: port.from, to: port.to }),
      };
    });
  };
  const inputs = named(mine('in')),
    outputs = named(mine('out'));
  return inputs.length || outputs.length ? { inputs, outputs } : null;
}

/** The cards that do the work: the card itself, or all those in a folder. */
export const workers = (layout, id) =>
  isFolder(at(layout, id)) ? cardsOf(layout, id) : [at(layout, id)].filter(Boolean);

/**
 * A tools cord: from a card's agent point to the tools socket of a Semantic card, which may then use that card. Nothing flows
 * along it by itself, and it starts nothing. It isn't a yes either: that's a press on the card's panel (src/agents/uses.js).
 */
/** Whether this inlet is a Semantic card's tools socket: a custom card may have an inlet of its own called "tools", for anything it likes. */
export const isSocket = (layout, id, name) => name === 'tools' && at(layout, id)?.app === 'ai';
export const isToolCord = (layout, c) => c.out === 'agent' && isSocket(layout, c.to, c.in);
/** The cards plugged into a Semantic card's tools socket. */
export const toolsOf = (layout, id) =>
  layout.cables.filter((c) => c.to === id && isToolCord(layout, c)).map((c) => c.from);
/** The Semantic cards whose tools socket this card is plugged into. */
export const callersOf = (layout, id) =>
  layout.cables.filter((c) => c.from === id && isToolCord(layout, c)).map((c) => c.to);
/** Every way something can get from one card to another, as cords: a tool hands its caller an answer, and gets what the caller puts in. */
export function ways(layout) {
  return carried(layout).flatMap((c) =>
    isToolCord(layout, c)
      ? workers(layout, c.from).flatMap((p) => [
          { from: p.id, to: c.to },
          { from: c.to, to: p.id },
        ])
      : [c],
  );
}

/**
 * What using it could set off that waits for a press each time, as [{ why, card }]: 'ai', a card that starts an AI run, or
 * 'sends', one that may send to an outside service, or 'agent', a Semantic card with tools of its own, which this could steer. It
 * follows every cord away from the card, however far, and into the tools of such a card.
 * hosts(pane): the services a custom card may ask. armed(pane): whether a Chain card's board has a Semantic card with tools.
 */
export function setsOff(layout, id, hosts, armed = () => false) {
  const found = new Map(),
    seen = new Set(),
    next = workers(layout, id).map((p) => p.id),
    cords = carried(layout);
  const add = (why, card) => found.set(`${why} ${card}`, { why, card });
  while (next.length) {
    const p = at(layout, next.pop());
    if (!p || seen.has(p.id)) continue;
    seen.add(p.id);
    if (STEPS.has(p.app) && !['send', 'api', 'source', 'job'].includes(p.app)) add('ai', p.id);
    if (['send', 'api'].includes(p.app) || (p.app === 'made' && hosts(p).length)) add('sends', p.id);
    const tools = toolsOf(layout, p.id);
    if (tools.length || (p.app === 'chain' && armed(p))) add('agent', p.id);
    for (const t of tools) next.push(...workers(layout, t).map((w) => w.id));
    for (const c of cords) {
      if (c.from !== p.id || isToolCord(layout, c)) continue;
      const to = at(layout, c.to);
      // Text that a custom card gives a chain only waits there: a trigger starts it (setOff in patch.js).
      if (STEPS.has(to?.app) && ['text', 'prompt'].includes(c.in) && !STEPS.has(p.app)) {
        // But words that wait at a card with tools are read by it later, so putting them there is asked about too.
        if (toolsOf(layout, to.id).length || (to.app === 'chain' && armed(to))) add('agent', to.id);
        continue;
      }
      next.push(c.to);
    }
  }
  return [...found.values()];
}
/**
 * The cards with outside hosts that what's put into a card could get to in the end, on any of these boards: [{ board, pane }]. Unlike
 * setsOff, it follows words that only wait at a Semantic card too, since they go on when that card runs later.
 * It stops at by, the card that uses it: the answer goes back there, and what that card does with it next is asked about then.
 */
export const sendersAhead = (boards, id, hosts, by) =>
  ahead(boards, id, by).filter(
    (x) => ['send', 'api'].includes(x.pane.app) || (x.pane.app === 'made' && hosts(x.pane).length),
  );
/** Every card that something from this one can get to in the end, on any of these boards, itself first: [{ board, pane }]. It stops at by, and before
 *  every card that waits(pane) says yes for. */
export function ahead(boards, id, by = '', waits = () => false) {
  const all = new Map(boards.flatMap((b) => b.layout.panes.map((pane) => [pane.id, { board: b, pane }]))),
    first = all.get(id),
    seen = new Set([by]),
    found = [];
  const next = first ? workers(first.board.layout, id).map((p) => p.id) : [];
  while (next.length) {
    const x = all.get(next.pop());
    if (!x || seen.has(x.pane.id) || waits(x.pane)) continue;
    seen.add(x.pane.id);
    found.push(x);
    for (const c of ways(x.board.layout)) if (c.from === x.pane.id) next.push(c.to);
    // Into the board a Chain card runs, and out of it.
    for (const y of all.values())
      if (
        (x.pane.app === 'chain' && y.pane.app === 'enter' && y.board.id === x.pane.board) ||
        (x.pane.app === 'leave' && y.pane.app === 'chain' && y.pane.board === x.board.id)
      )
        next.push(y.pane.id);
  }
  return found;
}
/** Whether using this card could set off that one, or leave words waiting at it: a tool like that would go round in a circle. */
export function leadsTo(layout, id, target) {
  const seen = new Set(),
    next = workers(layout, id).map((p) => p.id),
    cords = carried(layout);
  while (next.length) {
    const x = next.pop();
    if (x === target) return true;
    if (seen.has(x)) continue;
    seen.add(x);
    // What goes into a Records card stops there: it's kept, and read by whoever looks.
    if (at(layout, x)?.app === 'records') continue;
    for (const c of cords) if (c.from === x && !isToolCord(layout, c)) next.push(c.to);
    for (const t of toolsOf(layout, x)) next.push(...workers(layout, t).map((w) => w.id));
  }
  return false;
}

/** The cards along every way to this card and from it, itself among them. */
export function around(layout, id) {
  const cords = ways(layout),
    own = workers(layout, id).map((p) => p.id),
    found = new Set(own);
  for (const [at, to] of [
    ['from', 'to'],
    ['to', 'from'],
  ]) {
    const seen = new Set(own);
    for (const x of seen) for (const c of cords) if (c[at] === x) seen.add(c[to]);
    for (const x of seen) found.add(x);
  }
  return found;
}

/** What in now wasn't there when a yes was given: something plugged in since. */
export const unasked = (now, then) =>
  now.filter((o) => !then.some((x) => x.why === o.why && x.card === o.card && x.as === o.as));

/** Cards with nothing of Fran's in them. Any other kind that a cord leads from is named: a note, Records, what was heard or arrived. */
export const EMPTY = new Set(['made', 'folder', 'slider', 'wave', 'mouse', 'button', 'timer']);
/** The Records cards that what these cards give out can change, however far along the cords. */
export function changesRows(layout, ids) {
  const seen = new Set(),
    next = [...ids],
    found = new Set(),
    cords = carried(layout);
  while (next.length) {
    const id = next.pop();
    if (seen.has(id)) continue;
    seen.add(id);
    for (const to of [
      ...cords.filter((c) => c.from === id && !isToolCord(layout, c)).map((c) => c.to),
      ...toolsOf(layout, id).flatMap((t) => workers(layout, t).map((p) => p.id)),
    ])
      if (at(layout, to)?.app === 'records') found.add(to);
      else next.push(to);
  }
  return [...found].sort();
}
/** What a yes counts of someone's in a card, by the ids it's given for: the card, or the file that a custom card is open with (cards/opening.js), so another file is
 *  something new. The name of such a file is in the pane's opened.title. */
export const FILE_OPEN = 'file:';
export const hersIn = (p) =>
  p.app === 'made' && p.opened ? [FILE_OPEN + p.opened.piece] : EMPTY.has(p.app) ? [] : [p.id];
/** What such a file is called, or '' for the id of a card. boards: with every card there is. */
export const openName = (boards, id) =>
  id.startsWith(FILE_OPEN)
    ? boards.flatMap((b) => b.layout.panes).find((p) => p.opened && FILE_OPEN + p.opened.piece === id)?.opened.title ||
      'a file'
    : '';
/** What a list of them is headed with. */
export const heading = (ids) => (ids.some((id) => id.startsWith(FILE_OPEN)) ? 'Open or plugged in' : 'Plugged in');
/** The cards that reach this one by cords, however far, and may hold what's Fran's: what it gives back may hold it too. */
export function readsFrom(layout, id) {
  const own = new Set(workers(layout, id).map((p) => p.id)),
    seen = new Set(),
    next = [...own],
    found = [],
    cords = ways(layout);
  while (next.length) {
    const p = at(layout, next.pop());
    if (!p || seen.has(p.id)) continue;
    seen.add(p.id);
    if (!own.has(p.id) && hersIn(p).length) found.push(p.id);
    for (const c of cords) if (c.to === p.id) next.push(c.from);
  }
  return found.sort();
}
/** The cards whose words and signals can reach this one, on any of these boards ([{ id, layout }]), itself first: [{ board, pane }]. */
export function feeders(boards, id) {
  const all = boards.flatMap((b) => b.layout.panes.map((pane) => ({ board: b, pane }))),
    found = new Map(),
    next = all.filter((x) => x.pane.id === id);
  while (next.length) {
    const { board, pane } = next.pop();
    if (found.has(pane.id)) continue;
    found.set(pane.id, { board, pane });
    const from = new Set(
      ways(board.layout)
        .filter((c) => c.to === pane.id)
        .map((c) => c.from),
    );
    next.push(
      ...all.filter(
        (x) =>
          from.has(x.pane.id) ||
          // Into a folded chain from the card that stands for it, and out of it.
          (pane.app === 'enter' && x.pane.app === 'chain' && x.pane.board === board.id) ||
          (pane.app === 'chain' && x.pane.app === 'leave' && x.board.id === pane.board),
      ),
    );
  }
  return [...found.values()];
}
/**
 * The cards with something of theirs that reach any of these cards, by their own ids, and the files that custom cards among them are open with, these cards too (hersIn): what a yes to them is given for. The desk shows it and sends it along,
 * and the server works it out again when the yes arrives (seen in ../src/server.js). boards: as joined() gives them.
 */
export const reaching = (boards, ids) =>
  [
    ...new Set(
      ids
        .flatMap((id) => feeders(boards, id))
        .filter(({ pane: p }) => !['enter', 'leave', 'chain'].includes(p.app))
        .flatMap(({ pane: p }) => hersIn(p).filter((x) => !ids.includes(x))),
    ),
  ].sort();
/** These names, all of them, and how many share one: no card that a yes covers goes unsaid. */
export const everyName = (names) =>
  [...new Set(names)].map((n) => {
    const many = names.filter((x) => x === n).length;
    return many > 1 ? `${n} (${many})` : n;
  });
/**
 * The cards that text from these cards gets to by ordinary cords, however far, themselves among them. Through a Records card nothing
 * goes on: its rows are marked one by one (src/cards/records.js). from(pane, board): whether to start at a card.
 */
export function textFrom(boards, from) {
  const all = new Map(boards.flatMap((b) => b.layout.panes.map((pane) => [pane.id, { board: b, pane }]))),
    found = new Set(),
    next = [...all.values()].filter((x) => from(x.pane, x.board));
  while (next.length) {
    const { board, pane } = next.pop() || {};
    if (!pane || found.has(pane.id)) continue; // none: a cord to a card that's gone from the board it was on (nest.js)
    found.add(pane.id);
    if (pane.app === 'records' && !from(pane, board)) continue;
    for (const c of carried(board.layout))
      if (
        c.from === pane.id &&
        !isToolCord(board.layout, c) &&
        portsOf(pane).out.find((x) => x.name === c.out)?.type !== 'trigger'
      )
        next.push(all.get(c.to));
    for (const x of all.values())
      if (
        (pane.app === 'chain' && x.pane.app === 'enter' && x.board.id === pane.board) ||
        (pane.app === 'leave' && x.pane.app === 'chain' && x.pane.board === board.id)
      )
        next.push(x);
  }
  return found;
}
/** The cards that rows of a Records card, or items from Invento, reached (held: their ids), among this one and those that lead to it. Such a card may still keep
 *  rows when its cord to the Records is gone, and pass them on. */
export function keepsRows(layout, id, held) {
  const seen = new Set(),
    next = workers(layout, id).map((p) => p.id),
    cords = ways(layout);
  while (next.length) {
    const c = next.pop();
    if (!seen.has(c)) {
      seen.add(c);
      for (const x of cords) if (x.to === c) next.push(x.from);
    }
  }
  return [...seen].filter((x) => held.has(x)).sort();
}

/** What an agent gave, checked against the inputs. Answers { inputs } or { problem }. */
export function checked(tool, given) {
  const g = given === undefined || given === null ? {} : given,
    inputs = {};
  if (typeof g !== 'object' || Array.isArray(g)) return { problem: 'inputs is an object: { name: value }.' };
  for (const [name, v] of Object.entries(g)) {
    const port = tool.inputs.find((x) => x.name === name);
    if (!port)
      return {
        problem: `There’s no input "${name.slice(0, 40)}". It takes: ${tool.inputs.map((x) => `${x.name} (${x.type})`).join(', ') || 'nothing'}.`,
      };
    if (
      port.type === 'text'
        ? typeof v !== 'string' || v.length > MAX_IN
        : port.type === 'number'
          ? !(Number.isFinite(v) && v === heldIn(v, endsOf(port)))
          : v !== true
    ) {
      return {
        problem: `"${name}" takes ${{ text: `text, up to ${MAX_IN} characters`, number: `a number from ${saysEnds(endsOf(port))}`, trigger: 'true, to set it off' }[port.type]}.`,
      };
    }
    inputs[name] = v;
  }
  if (tool.inputs.length && !tool.optional && !Object.keys(inputs).length)
    return { problem: `Give at least one input: ${tool.inputs.map((x) => `${x.name} (${x.type})`).join(', ')}.` };
  return { inputs };
}
