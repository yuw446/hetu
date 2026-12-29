// Duplicating cards: the new cards that a copy of some is made of. No page in here, only the rules, for the server (src/boards/copies.js) and
// for the open board, which keeps its cards in the browser (local.js).
//
// A copy is set up like the card it's from, and starts nothing: it's off, it follows no timer by itself, and it has none of
// the yeses that card was given. Those are kept by a card's id, and a copy has an id of its own. What a card holds beside the board
// (its prompt, rows, patch) is copied where that's kept.
import { faceKey, facesOf, insideOf, isFolder } from './folder.js';
import { POINTS, repointed } from './front-rules.js';
import { placesAt } from '../cards/places-rules.js';
import { DOES, isDeskCard } from '../cards/happen-rules.js';
import { SYSTEM, homeOnly } from '../cards/system-rules.js';
import { goesRound, isBoardCard } from './nest.js';

/** What a copy of any card has: where it stands and how it looks. */
const LOOKS = [
  'x',
  'y',
  'w',
  'h',
  'collapsed',
  'icon',
  'colour',
  'edge',
  'edgeColour',
  'name',
  'controls',
  'sockets',
  'empty',
  'hint',
  'off',
  'frozen',
  'keeps',
];
/** What it has besides, by the kind of card. A kind that isn't here gets a card with none of its settings, so a new setting is copied only once somebody adds it here. */
export const KEEPS = {
  note: ['piece', 'title'],
  file: ['piece', 'title', 'file'],
  sample: ['piece', 'title', 'knobs', 'pad', 'mode', 'shape'],
  camera: ['framing'],
  filter: ['filter'],
  lights: ['value'],
  homelight: [],
  happen: ['when', 'mark', 'way', 'also'],
  act: ['does', 'goes'],
  mic: ['value'],
  slider: ['value', 'low', 'high', 'dial'],
  wave: ['value', 'shape', 'flip'],
  range: ['flip', 'low', 'high'],
  scope: ['span'],
  midi: ['knob'],
  pd: ['value', 'ports', 'title'],
  piano: ['octave'],
  osc: ['shape', 'octave', 'knobs'],
  env: ['knobs'],
  tone: ['mode', 'knobs'],
  volume: ['knobs'],
  ai: ['title', 'folded', 'column', 'blanks', 'blocks', 'fields', 'arrange', 'evolve', 'who', 'model', 'hurry', 'wait'],
  places: ['frame', 'behind', 'boxes'],
  paint: ['title', 'folded', 'blanks', 'fields', 'arrange', 'frame', 'fine', 'who', 'model', 'hurry', 'wait'],
  ask: ['wait'],
  send: ['wait'],
  route: ['ways', 'question', 'by', 'sure', 'who', 'model', 'wait'],
  chain: ['board', 'title', 'wait'],
  loop: ['title', 'rounds', 'wait'],
  enter: ['part', 'wait'],
  leave: ['verdict', 'wait'],
  button: ['busy', 'wait'],
  timer: ['every', 'daily', 'tz', 'busy', 'wait'],
  arrival: ['watch', 'busy', 'wait'],
  spot: ['look', 'busy', 'wait'],
  listen: ['lang', 'busy', 'wait'],
  hook: ['busy', 'wait'],
  ais: ['calls'],
  usage: ['what', 'limit', 'of'],
  repo: ['repo'],
  source: ['from', 'repo'],
  api: ['does', 'at', 'sends', 'blanks', 'fills', 'heads', 'keyed', 'picks', 'most', 'wait'],
  part: ['part', 'title'],
  step: ['step', 'says'],
  told: ['told', 'usual', 'start', 'says', 'off', 'only', 'who'],
  browser: ['url'],
  site: ['shapes', 'leaving'],
  made: ['made', 'title', 'ports', 'api'],
  records: ['title'],
  item: ['from', 'item', 'title'],
  items: ['from', 'box', 'tags', 'picks', 'follow', 'skips', 'title'],
  tasks: ['shows'],
  inventory: ['part'],
  thoughts: ['shows'],
  thought: ['thought', 'title'],
  entry: ['of', 'title'],
  shot: ['title'],
  style: ['title'],
  flyer: ['title'],
  key: ['service'],
  folder: ['title', 'open', 'board', ...POINTS],
};
/** What a copy leaves out on purpose. on, alone, auto: what runs, or may run, by itself. pinned: an answer the copy doesn't have. key: which key a Key card stands
 *  for, so it's chosen again. rounds on a Semantic card: how much more it was allowed. wait isn't here: what waits for Start goes on waiting. */
export const LEFT = {
  ai: ['on', 'alone', 'auto', 'pinned', 'rounds'],
  paint: ['pinned'],
  key: ['key'],
  timer: ['on'],
  arrival: ['on'],
  spot: ['on'],
  listen: ['on'],
  hook: ['on'],
  usage: ['on'],
  ais: ['on'],
};

/**
 * New cards like some of a board's, with the cords between them. ids: the cards, with all that's in a stack among them. newId(): an id for each.
 * away: they go on another board, so nothing in them may lead to a card that stays.
 * Answers { panes, cables, from: Map(new id → the card it's from), tops: the new ids of those that were asked for }, or null when none of them is there.
 */
export function copyOf(layout, ids, newId, { away = false } = {}) {
  const all = new Set(ids),
    panes = [];
  for (const id of ids)
    if (isFolder(layout.panes.find((p) => p.id === id))) for (const p of insideOf(layout, id)) all.add(p.id);
  const olds = layout.panes.filter((p) => all.has(p.id)),
    to = new Map(olds.map((p) => [p.id, newId()])),
    from = new Map();
  if (!olds.length) return null;
  /** An end of a cord, which may be a card in a board's card: those keep their ids, since it's the same board. */
  const of = (way) => {
    const [first, ...more] = way.split('.');
    return to.has(first) ? [to.get(first), ...more].join('.') : null;
  };
  for (const p of olds) {
    const n = { id: to.get(p.id), app: p.app };
    for (const k of [...LOOKS, ...(Object.hasOwn(KEEPS, p.app) ? KEEPS[p.app] : [])])
      if (p[k] !== undefined && !POINTS.includes(k)) n[k] = structuredClone(p[k]);
    if (isDeskCard(p)) n.wait = true; // it does something by itself, so a copy needs a yes of its own
    if (n.goes) n.goes = to.get(n.goes) || n.goes;
    if (away && n.goes === p.goes && DOES[n.does]?.needs === 'card') delete n.goes;
    Object.assign(
      n,
      placesAt(n, (id) => to.get(id)),
    );
    if (p.folder && to.has(p.folder)) n.folder = to.get(p.folder);
    if (isFolder(p)) {
      // The cords across a stack's edge stay behind, so the ports they were in are kept as chosen: the copy shows the same ones.
      const shown = facesOf(layout, p.id),
        faces = ['in', 'out'].flatMap((s) => shown[s].filter((f) => f.shown).map((f) => faceKey(s, f)));
      Object.assign(
        n,
        repointed(
          {
            ...Object.fromEntries(POINTS.filter((k) => p[k] !== undefined).map((k) => [k, p[k]])),
            ...(['in', 'out'].some((s) => shown[s].some((f) => f.shown && f.crossing)) ? { faces } : {}),
          },
          of,
        ),
      );
    }
    panes.push(n);
    from.set(n.id, p);
  }
  const cables = layout.cables.map((c) => ({ ...c, from: of(c.from), to: of(c.to) })).filter((c) => c.from && c.to);
  return { panes, cables, from, tops: panes.filter((p) => !p.folder).map((p) => p.id) };
}

/** Why these cards can't be put on that board (its id), or ''. boards: all of the person's. */
export function noPlace(boards, to, panes) {
  if (to !== SYSTEM && panes.some(homeOnly))
    return 'The Trusted agents card stays on the System board, so no agent is told whom you trust.';
  return panes.some((p) => isBoardCard(p) && goesRound(boards, to, p.board))
    ? 'One of them is that board, or has it inside, so it can’t go there.'
    : '';
}
