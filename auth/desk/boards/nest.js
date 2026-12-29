// A board as a card on another board, in as many layers as they like. No page in here, only the rules, so tests can run them.
//
// A board card is a folder (folder.js) whose cards live on a board of their own: { app: 'folder', board }. It's the same
// board wherever it's used, so a change made through one card shows in all of them. What flows through each use is its own.
//
// A stored board holds the card and the cords to it, never the cards inside. The end of such a cord, the card's view and
// its faces name a card inside by the way to it: 'card.inner', 'card.inner.inner' and so on. The page works on one layout
// with all of them in it, under those same names, so everything that works for folders and cords works for these:
// compose() lays it out, and partsOf() takes it apart again into the boards it came from.
import { isFolder, OUT } from './folder.js';
import { repointed } from './front-rules.js';

export const LAYERS = 8,
  MOST = 160; // how deep one page goes, and how many cards in all it runs
/** The kinds of card the server runs, one of each card. Inside a board card they don't run yet: they show that instead. */
export const AWAY = new Set([
  'ai',
  'paint',
  'ask',
  'route',
  'chain',
  'enter',
  'leave',
  'send',
  'job',
  'timer',
  'arrival',
  'spot',
  'listen',
  'hook',
  'button',
  'usage',
  'feedback',
  'repo',
  'key',
  'ais',
  'shot',
  'style',
  'places',
  'step',
  'told',
  'source',
  'api',
  'flyer',
  'gmail',
  'apppage',
  'routine',
]);

export const isBoardCard = (p) => isFolder(p) && !!p.board;
/** A card's name on its own board, which is what the server knows it by. */
export const ownId = (id) => id.slice(id.lastIndexOf('.') + 1);
/** The way to the board card a card is in: '' for one right on the open board. */
export const wayOf = (id) => id.slice(0, Math.max(0, id.lastIndexOf('.')));
/** Whether this card is on the board at the end of this way, or deeper. */
export const isUnder = (id, way) => !way || id.startsWith(`${way}.`);
/** Every step of a way: 'a.b.c' → ['a', 'a.b', 'a.b.c']. */
export const stepsOf = (way) => (way ? way.split('.').map((_, i, all) => all.slice(0, i + 1).join('.')) : []);

/** The boards inside a board, all the way down. */
export function boardsIn(boards, id, seen = new Set()) {
  for (const p of boards.find((b) => b.id === id)?.layout.panes || [])
    if (isBoardCard(p) && !seen.has(p.board)) {
      seen.add(p.board);
      boardsIn(boards, p.board, seen);
    }
  return seen;
}
/** Whether putting board `card` on board `on` would put a board inside itself. */
export const goesRound = (boards, on, card) => on === card || boardsIn(boards, card).has(on);
/** The boards that have this one as a card. */
export const usesOf = (boards, id) =>
  boards.filter((b) => b.layout.panes.some((p) => isBoardCard(p) && p.board === id));
/** Whether running a Chain card can send something out of Hetu: its board has a Send webhook card, or a Chain card that can. */
export function chainSends(boards, id, seen = new Set()) {
  const b = seen.has(id) ? null : boards.find((x) => x.id === id);
  seen.add(id);
  return (
    !!b &&
    b.layout.panes.some(
      (p) => ['send', 'api'].includes(p.app) || (p.app === 'chain' && chainSends(boards, p.board, seen)),
    )
  );
}

/**
 * The same boards, for following cords from board to board as the server does: a cord into a board card ends at the card itself,
 * wherever that is, and every board has the cords of all the boards it's joined to through board cards. whole: with their cards too.
 * What flows through each use of a board is its own, but what a card keeps isn't, so this finds more ways than there may be, never fewer.
 */
export function joined(boards, whole = false) {
  if (!boards.some((b) => b.layout.panes.some(isBoardCard))) return boards;
  const group = new Map(boards.map((b) => [b.id, new Set([b])]));
  for (const b of boards)
    for (const p of b.layout.panes) {
      const one = group.get(b.id),
        two = isBoardCard(p) && group.get(p.board);
      if (two && one !== two)
        for (const x of two) {
          one.add(x);
          group.set(x.id, one);
        }
    }
  // A card in a board card can't be a Semantic card's tool from outside it.
  // (Not told by the inlet's name alone: a custom card may call one of its own "tools".)
  const asks = new Set(
    boards
      .flatMap((b) => b.layout.panes)
      .filter((p) => p.app === 'ai')
      .map((p) => p.id),
  );
  const straight = (l) =>
    l.cables
      .filter(
        (c) => !(c.out === 'agent' && c.in === 'tools' && asks.has(ownId(c.to)) && `${c.from}${c.to}`.includes('.')),
      )
      .map((c) => ({ ...c, from: ownId(c.from), to: ownId(c.to) }));
  const all = new Map(
    [...new Set(group.values())]
      .filter((g) => g.size > 1)
      .map((g) => [
        g,
        { panes: [...g].flatMap((b) => b.layout.panes), cables: [...g].flatMap((b) => straight(b.layout)) },
      ]),
  );
  return boards.map((b) => {
    const g = all.get(group.get(b.id));
    return g ? { ...b, layout: { ...b.layout, cables: g.cables, ...(whole ? { panes: g.panes } : {}) } } : b;
  });
}

/**
 * A board with the cards of the boards on it. inside: the way to the board card they went into, whose cards then lie right
 * on the board, while all the rest is folded away in OUT and keeps running.
 * Answers { layout, parts, inside }: parts has, by the way to it, each board that was laid out ({ board, was, lost }: its layout, and
 * those of its cords whose cards aren't there just now). inside is as far in as there still is something.
 */
export function compose(boards, id, inside = '') {
  const parts = new Map(),
    panes = [],
    deck = [],
    cables = [];
  let count = 0;
  const walk = (b, way, round) => {
    const l = b.layout,
      key = (x) => (way ? `${way}.${x}` : x),
      part = { board: b.id, was: l, lost: [] };
    parts.set(way, part);
    count += l.panes.length;
    for (const p of l.panes) {
      const q = { ...structuredClone(p), id: key(p.id), ...repointed(p, key) };
      if (p.folder) q.folder = key(p.folder);
      else if (way) q.folder = way;
      if (way && AWAY.has(p.app)) Object.assign(q, { app: 'away', was: p.app });
      panes.push(q);
      deck.push(q.id);
      const there = isBoardCard(p) && boards.find((x) => x.id === p.board);
      if (there && !round.includes(there.id) && round.length < LAYERS && count + there.layout.panes.length <= MOST)
        walk(there, q.id, [...round, there.id]);
    }
    for (const c of l.cables) cables.push([part, c, { ...c, from: key(c.from), to: key(c.to) }]);
  };
  walk(
    boards.find((b) => b.id === id),
    '',
    [id],
  );
  while (!parts.has(inside)) inside = wayOf(inside);
  if (inside) {
    for (const p of panes)
      if (wayOf(p.id) === inside) {
        if (p.folder === inside) delete p.folder;
      } else if (!p.folder) p.folder = OUT;
    panes.push({ id: OUT, app: 'folder', view: 'none', x: 0, y: 0, w: 240, h: 160 });
  }
  const ids = new Set(panes.map((p) => p.id)),
    root = parts.get('').was;
  const there = cables
    .filter(([part, c, x]) => (ids.has(x.from) && ids.has(x.to)) || (part.lost.push(c), false))
    .map((c) => c[2]);
  return {
    layout: {
      ...structuredClone({ ...root, panes: [], cables: [], deck: [] }),
      camera: { ...parts.get(inside).was.camera },
      panes,
      deck,
      cables: there,
    },
    parts,
    inside,
  };
}

/** The boards of a composed layout, each as it's stored: way → layout. */
export function partsOf(layout, parts, inside = '') {
  const out = new Map(),
    strip = (way) => (x) => (way ? x.slice(way.length + 1) : x),
    ids = new Set(layout.panes.map((p) => p.id));
  // A board whose card was just closed isn't in it any more, and stays as it was.
  for (const [way, { was, lost }] of parts)
    if (stepsOf(way).every((x) => ids.has(x)))
      out.set(way, {
        ...was,
        panes: [],
        deck: [],
        cables: [...lost],
        ...(way === inside ? { camera: { ...layout.camera } } : {}),
      });
  for (const p of layout.panes) {
    const way = wayOf(p.id),
      to = out.get(way),
      cut = strip(way);
    if (!to || p.id === OUT) continue;
    const { folder, was, ...rest } = p,
      home = folder && folder !== way && folder !== OUT ? { folder: cut(folder) } : {};
    to.panes.push({
      ...structuredClone(rest),
      id: cut(p.id),
      app: p.app === 'away' ? was : p.app,
      ...home,
      ...repointed(p, cut),
    });
  }
  for (const id of layout.deck) if (id !== OUT) out.get(wayOf(id))?.deck.push(strip(wayOf(id))(id));
  for (const c of layout.cables) {
    if (!ids.has(c.from) || !ids.has(c.to)) continue;
    // A cord is on the innermost board that both its cards are on, or in.
    let way = wayOf(c.from);
    while (way && !(isUnder(c.to, way) && out.has(way))) way = wayOf(way);
    const cut = strip(way);
    out.get(way).cables.push({ ...c, from: cut(c.from), to: cut(c.to) });
  }
  return out;
}

/** New cards ({ panes, cables }) as the page has them on the board at the end of this way. */
export function placedIn({ panes, cables }, way) {
  const key = (x) => `${way}.${x}`;
  return {
    panes: panes.map((p) => ({
      ...p,
      id: key(p.id),
      ...(p.folder ? { folder: key(p.folder) } : {}),
      ...repointed(p, key),
      ...(AWAY.has(p.app) ? { app: 'away', was: p.app } : {}),
    })),
    cables: cables.map((c) => ({ ...c, from: key(c.from), to: key(c.to) })),
  };
}

/** A separate copy of a board, whose cards have new ids: what the server keeps for a card is by its id. ids: old → new.
 *  key: how a way into it is renamed, when the boards on it are copied too. */
export function copied(layout, newId, key = null) {
  const ids = new Map(layout.panes.map((p) => [p.id, newId(p.id)]));
  key ||= (x) => {
    const [first, ...more] = x.split('.');
    return [ids.get(first) || first, ...more].join('.');
  };
  return {
    ids,
    layout: {
      ...structuredClone(layout),
      deck: layout.deck.map(key),
      cables: layout.cables.map((c) => ({ ...c, from: key(c.from), to: key(c.to) })),
      panes: layout.panes.map((p) => ({
        ...structuredClone(p),
        id: key(p.id),
        ...(p.folder ? { folder: key(p.folder) } : {}),
        ...repointed(p, key),
      })),
    },
  };
}
/** Make this board card another board's, one with the same cards by other ids. The cords into it go along. */
export function pointTo(layout, id, board, ids) {
  const key = (x) => {
    const [first, second, ...more] = x.split('.');
    return first === id && second ? [first, ids.get(second) || second, ...more].join('.') : x;
  };
  for (const p of layout.panes) if (isFolder(p)) Object.assign(p, repointed(p, key));
  layout.cables = layout.cables.map((c) => ({ ...c, from: key(c.from), to: key(c.to) }));
  Object.assign(
    layout.panes.find((p) => p.id === id),
    { board },
  );
}

/** Give a folder's cards a board of their own. The folder stays, as that board's card, with the same cords. It's `inner`,
 *  a new board with an empty layout, that takes the cards in. */
export function moveOut(layout, id, inner) {
  const folder = layout.panes.find((p) => p.id === id),
    ids = new Set();
  for (let n = -1; n !== ids.size;) {
    n = ids.size;
    for (const p of layout.panes) if (p.folder === id || ids.has(p.folder)) ids.add(p.id);
  }
  const key = (x) => (ids.has(x.split('.')[0]) ? `${id}.${x}` : x),
    held = (x) => ids.has(x.split('.')[0]),
    mine = layout.panes.filter((p) => ids.has(p.id));
  Object.assign(inner.layout, {
    panes: mine.map((p) => {
      const { folder: f, ...rest } = p;
      return f === id ? rest : p;
    }),
    deck: layout.deck.filter((x) => ids.has(x)),
    cables: layout.cables.filter((c) => held(c.from) && held(c.to)),
  });
  layout.cables = layout.cables
    .filter((c) => !(held(c.from) && held(c.to)))
    .map((c) => ({ ...c, from: key(c.from), to: key(c.to) }));
  layout.panes = layout.panes.filter((p) => !ids.has(p.id));
  layout.deck = layout.deck.filter((x) => !ids.has(x));
  Object.assign(folder, repointed(folder, key), { board: inner.id });
  delete folder.open;
  // The folders round it may show one of its cards.
  for (const p of layout.panes) if (p !== folder && isFolder(p)) Object.assign(p, repointed(p, key));
  return inner;
}
