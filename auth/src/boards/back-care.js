// What a computer's changes may not do by themselves, whoever pressed Bring in (back-plan.js).
import { leadsTo } from '../cards/lights.js';
import { plainLayout } from './content.js';
import { LOOKS } from './locks.js';

/** The kinds of cards that can be added in the copy of Hetu on a computer (desk/cards/adding.js). Any other comes only as a second one of a card in its copy. */
const ADDS = new Set(
  `records ai paint ask route loop chain arrival spot listen timer hook send job usage button enter leave made folder repo camera screen media mic mouse slider wave range
  midi pd piano osc env tone scope spectrum volume pads sample filter capture lights homelight happen act`.split(/\s+/),
);
/** What says which thing a card stands for: a note, an artifact, a key. A card keeps the one it has here. */
const STANDS = [
  'app',
  'made',
  'piece',
  'part',
  'file',
  'key',
  'service',
  'api',
  'item',
  'of',
  'thought',
  'step',
  'says',
];
/** Cards that say what an agent is told. They stay as they are on Hetu: a computer has no say in that, and their words aren't in what's shown before the press. */
const TELLS = new Set(['told', 'step']);
const head = (end) => end.split('.')[0];
const what = (p) =>
  JSON.stringify(
    Object.entries(p)
      .filter(([k]) => !LOOKS.has(k) && k !== 'id' && k !== 'on')
      .sort(([a], [b]) => (a < b ? -1 : 1)),
  );

/** The cards that say what an agent is told and were changed there, or what's plugged into them was: as they were, or as they are if they're new. */
export function toldAnew({ was, now }) {
  const [w, n] = [was, now].map((b) => {
    const l = plainLayout(b.layout);
    return new Map(
      l.panes
        .filter((p) => TELLS.has(p.app))
        .map((p) => {
          const into = l.cables.filter((c) => head(c.to) === p.id).map((c) => `${c.from} ${c.to}`);
          return [p.id, { p, is: `${what(p)} ${into.sort()}` }];
        }),
    );
  });
  return [...new Set([...w.keys(), ...n.keys()])]
    .filter((id) => w.get(id)?.is !== n.get(id)?.is)
    .map((id) => (w.get(id) || n.get(id)).p);
}

/** now: a board as it was left there. was: as it began. here: as it is on Hetu. still: cards of which nothing is brought in. Answers { layout, left: the new cards of a kind that can't be added }. */
export function allowed({ was, now, here, still }) {
  const [W, N, H] = [was, now, here].map(plainLayout),
    at = (l) => new Map(l.panes.map((p) => [p.id, p])),
    [w, h] = [at(W), at(H)],
    twins = new Set([...W.panes, ...H.panes].map(what)),
    left = [],
    gone = new Set();
  let panes = N.panes.map((p) => {
    const mine = h.get(p.id) || w.get(p.id);
    if (still.has(p.id)) {
      if (w.has(p.id)) return w.get(p.id);
      gone.add(p.id);
      return p;
    }
    if (mine) {
      const its = Object.fromEntries(STANDS.filter((k) => mine[k] !== undefined).map((k) => [k, mine[k]])),
        rest = Object.fromEntries(Object.entries(p).filter(([k]) => !STANDS.includes(k)));
      return { ...rest, ...its };
    }
    if (twins.has(what(p))) return p;
    if (!ADDS.has(p.app)) {
      left.push(p);
      gone.add(p.id);
      return p;
    }
    const bare = Object.entries(p).filter(([k]) => ['app', 'made'].includes(k) || !STANDS.includes(k));
    return Object.fromEntries(bare);
  });
  const has = new Set(panes.map((p) => p.id));
  panes = [...panes.filter((p) => !gone.has(p.id)), ...W.panes.filter((p) => still.has(p.id) && !has.has(p.id))];
  const cables = [
      ...N.cables.filter((c) => !still.has(head(c.to))),
      ...W.cables.filter((c) => still.has(head(c.to))),
    ].filter((c) => !gone.has(head(c.from)) && !gone.has(head(c.to))),
    deck = [...new Set([...N.deck, ...panes.map((p) => p.id)])].filter((id) => !gone.has(id));
  return { layout: { ...N, panes, cables, deck }, left };
}

/** What was joined, with these cards and the cords into them just as they are on Hetu. */
export function asHere(layout, here, still) {
  if (!still.size) return layout;
  const its = new Map(here.panes.filter((p) => still.has(p.id)).map((p) => [p.id, p])),
    there = new Set(layout.panes.map((p) => p.id));
  return {
    ...layout,
    panes: [...layout.panes.map((p) => its.get(p.id) || p), ...[...its.values()].filter((p) => !there.has(p.id))],
    cables: [
      ...layout.cables.filter((c) => !still.has(head(c.to))),
      ...here.cables.filter((c) => still.has(head(c.to)) && (there.has(head(c.from)) || its.has(head(c.from)))),
    ],
    deck: [...new Set([...layout.deck, ...its.keys()])],
  };
}

/** The cards that get something else than before: whose words, settings or cords changed. */
export function changedCards(joins) {
  const out = new Set();
  for (const j of joins) {
    for (const x of [...j.puts, ...j.tables]) out.add(x.card);
    for (const x of j.what)
      if (x.kind === 'cords') for (const c of [...x.plugged, ...x.pulled]) out.add(c.to.id);
      else if (x.card && !['moved', 'closed'].includes(x.kind)) out.add(x.card.id);
  }
  return out;
}
/** The boards as they'll be. */
export const after = (all, joins) =>
  all.map((b) => ({ id: b.id, name: b.name, layout: joins.find((j) => j.board.id === b.id)?.layout || b.layout }));

/** The cards on the way to a Live one that would get something else: the Live ones, and all that leads there today. With nothing new going into those, what would newly
 *  lead there mostly doesn't. For what still does (whole), it's all that would. Nothing of any of them is brought in. */
export function towardsLive(all, joins, lives, whole = false) {
  const next = after(all, joins),
    changed = changedCards(joins),
    out = new Set();
  for (const id of lives) {
    if (!all.some((b) => b.layout.panes.some((p) => p.id === id))) continue;
    const [a, z] = [all, next].map((l) => leadsTo(l, [id])),
      ids = new Set([id, ...a.cards, ...z.cards]);
    if (a.says !== z.says || [...changed].some((c) => ids.has(c)))
      for (const x of whole ? ids : [id, ...a.cards]) out.add(x);
  }
  return out;
}

/** Triggers that are on and lead to something that changed go off, since they'd run it with nobody looking. all: every board, as it is. Takes `on` off in the joins, and
 *  answers { off: [{ card, board }], others: [{ board, layout }] }, the boards besides those that have to be saved too. */
export function toRest(all, joins) {
  const changed = [...changedCards(joins)];
  if (!changed.length) return { off: [], others: [] };
  const next = after(all, joins),
    ids = new Set([...changed, ...leadsTo(next, changed).cards]),
    off = [],
    others = [];
  for (const b of next) {
    const some = b.layout.panes.filter((p) => p.on && ids.has(p.id));
    if (!some.length) continue;
    const layout = {
        ...b.layout,
        panes: b.layout.panes.map(({ on, ...p }) => (on && !ids.has(p.id) ? { ...p, on } : p)),
      },
      join = joins.find((j) => j.board.id === b.id),
      board = all.find((x) => x.id === b.id);
    for (const p of some) off.push({ card: p, board });
    if (join) join.layout = layout;
    else others.push({ board, layout });
  }
  return { off, others };
}
