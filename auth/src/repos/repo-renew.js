// A repo board, brought up to the repo as it is now. The parts keep their files, names, sentences and cards. What's new in the
// code gets cards beside what it's joined to, and what's gone leaves. Nothing else on the board moves, no AI is asked, and what
// they closed or unplugged stays that way. The files come from repo-read.js; which part a new one is in follows plain rules.
import path from 'node:path';
import { plain } from '../system/plain.js';
import { place, CARD, STEP } from '../boards/place.js';
import { cordsFor, MAX_PARTS, MAX_CARDS } from '../boards/map.js';
import { OUTSIDE, bundle, chief, nameOf } from './repo-map.js';
import { frameOf, childrenOf, tidy, isFolder } from '../../desk/boards/folder.js';
import { roomOf, GRID } from '../../desk/boards/space.js';
import { cordsOf, mostOf } from '../../desk/boards/grow-rules.js';

const APART = 4 * GRID; // between groups
const dirOf = (f) => {
  const d = path.posix.dirname(f);
  return d === '.' ? '' : d;
};
const sum = (list, pick) => list.reduce((n, x) => n + pick(x), 0);
const outside = (p) => !p.code && /^o\d+$/.test(p.key);

/** The files of a map's code parts: file → which part. */
const placed = (map) => new Map(map.parts.flatMap((p, i) => (p.code || []).map((x) => [x.file, i])));

/** Files that only moved: gone → new. The very same text, or the only file of that name on both sides. */
export function moves(gone, added, was, now) {
  const out = new Map(),
    used = new Set();
  for (const key of [(f, of) => of.get(f), (f) => path.posix.basename(f)]) {
    const a = Map.groupBy(
        gone.filter((f) => !out.has(f)),
        (f) => key(f, was),
      ),
      b = Map.groupBy(
        added.filter((f) => !used.has(f)),
        (f) => key(f, now),
      );
    for (const [k, [f, more]] of a)
      if (k && !more && b.get(k)?.length === 1) {
        out.set(f, b.get(k)[0]);
        used.add(b.get(k)[0]);
      }
  }
  return out;
}

/**
 * The parts now: { facts, parts, from, changed }. facts, fresh: what was just read, and its parts by plain rules (repo-map.js).
 * old: the board's map. was: file → what tells its text apart, as it was at the board's commit. from: for each part, its place in
 * the old map, or null for a new one. changed: for each part, { new, changed, gone }, lists of files.
 */
export function renewParts(facts, fresh, old, was) {
  const now = new Map(Object.entries(facts.files).map(([f, x]) => [f, x.sha])),
    home = placed(old),
    files = Object.keys(facts.files);
  const known = (f) => was.has(f) || home.has(f),
    gone = [...home.keys()].filter((f) => !now.has(f)),
    moved = moves(
      gone,
      files.filter((f) => !known(f)),
      was,
      now,
    );
  const came = new Map([...moved].map(([a, b]) => [b, a])),
    left = new Set(files),
    parts = [],
    from = [];
  const program = (list) => {
    const by = Map.groupBy(list, (f) => facts.files[f].home),
      dir = [...by].reduce((a, b) => (b[1].length > a[1].length ? b : a))[0];
    return facts.programs.find((p) => p.dir === dir);
  };
  old.parts.forEach((p, i) => {
    const mine = (p.code || []).map((x) => (now.has(x.file) ? x.file : moved.get(x.file))).filter((f) => left.has(f));
    if (!mine.length) return;
    for (const f of mine) left.delete(f);
    // Words of the source itself follow the file they came from, which was the part's longest.
    const [chief] = [...p.code].sort((a, b) => b.lines - a.lines),
      says = p.by === 'source' && facts.files[now.has(chief.file) ? chief.file : moved.get(chief.file)]?.says;
    parts.push({ program: program(mine), files: mine, name: p.name, says: says || p.says, by: p.by });
    from.push(i);
  });
  // New files make a part of their own when there are enough of them that belong together, and there's room; the rest join a part
  // that's there. A program that's new gets the parts it would have on a new board. More than a new board starts with may fit.
  const most = Math.min(MAX_PARTS, MAX_CARDS - facts.programs.length) - Math.min(OUTSIDE, facts.outside.length),
    lines = (list) => sum(list, (f) => facts.files[f].lines + 1);
  const add = (p) => {
    if (parts.length >= most) return;
    // The number comes last, so what's before it is short enough to leave it whole. One more try than there are parts always finds a free name.
    const names = new Set(parts.map((x) => x.name)),
      dir = plain(path.posix.basename(dirOf(p.files[0])), 16) || 'new',
      start = plain(p.name, 34);
    let name = p.name;
    for (let i = 1; names.has(name) && i <= parts.length + 1; i++) name = `${start} (${dir}${i > 1 ? ` ${i}` : ''})`;
    for (const f of p.files) left.delete(f);
    parts.push({ ...p, name, by: 'source' });
    from.push(null);
  };
  for (const [dir, all] of Map.groupBy(
    [...left].filter((f) => !known(f)),
    (f) => facts.files[f].home,
  )) {
    const had = parts.filter((p) => p.program.dir === dir),
      usual = had.length ? sum(had, (p) => lines(p.files)) / had.length : 0;
    if (!had.length) {
      for (const p of fresh) if (p.program.dir === dir) add({ ...p, files: p.files.filter((f) => left.has(f)) });
      continue;
    }
    const lists = bundle(facts, all, Math.max(1, Math.min(most - parts.length, Math.round(lines(all) / usual))))
      .filter((list) => lines(list) >= usual / 2)
      .sort((a, b) => lines(b) - lines(a));
    for (const list of lists)
      add({
        program: had[0].program,
        files: list,
        name: nameOf(facts, list, had[0].program),
        says: facts.files[chief(facts, list)].says,
      });
  }
  // Quick whatever the repo holds, since this isn't in the program that's stopped when it takes too long.
  const at = new Map(parts.flatMap((p) => p.files.map((f) => [f, p]))),
    ties = new Map();
  for (const l of facts.links)
    for (const [a, b] of [
      [l.from, l.to],
      [l.to, l.from],
    ])
      if (left.has(a) && at.has(b)) {
        const n = ties.get(a) || new Map();
        n.set(at.get(b), (n.get(at.get(b)) || 0) + 1);
        ties.set(a, n);
      }
  // How near a folder is to a part: how much of the way there they share, for the nearest of its folders.
  const ways = (dir) => {
    const all = [''];
    for (const x of dir.split('/')) all.push(`${all.at(-1)}/${x}`);
    return all.slice(1);
  };
  const under = new Map(
    parts.map((p) => {
      const least = new Map(); // the start of a way → how long the shortest way is that begins so
      for (const dir of new Set(p.files.map(dirOf))) {
        const w = ways(dir);
        for (const x of w) least.set(x, Math.min(least.get(x) ?? Infinity, w.length));
      }
      return [p, least];
    }),
  );
  const near = (w, p) =>
    w.reduce(
      (most, x, i) => (under.get(p).has(x) ? Math.max(most, (i + 1) / Math.max(w.length, under.get(p).get(x))) : most),
      0,
    );
  for (const f of [...left].sort()) {
    const own = parts.filter((p) => p.program.dir === facts.files[f].home),
      w = ways(dirOf(f)),
      pull = new Map(parts.map((p) => [p, (ties.get(f)?.get(p) || 0) / Math.sqrt(p.files.length) + near(w, p)]));
    const all = own.length ? own : parts;
    if (all.length) all.reduce((a, b) => (pull.get(b) > pull.get(a) ? b : a)).files.push(f);
  }
  const changed = parts.map((p, i) => {
    p.files.sort();
    if (from[i] === null) return { all: true, new: p.files, changed: [], gone: [] };
    const old1 = old.parts[from[i]].code.map((x) => x.file),
      then = (f) => came.get(f) ?? f;
    return {
      new: p.files.filter((f) => !known(then(f))),
      changed: p.files.filter((f) => known(then(f)) && (then(f) !== f || (was.has(f) && was.get(f) !== now.get(f)))),
      gone: old1.filter((f) => !now.has(f) && !moved.has(f)),
    };
  });
  // Addresses that have a card come first, so that none loses its place to one that's named more often.
  const had = new Set(old.parts.filter(outside).map((p) => p.name));
  return {
    facts: { ...facts, outside: [...facts.outside].sort((a, b) => had.has(b.host) - had.has(a.host)) },
    parts,
    from,
    changed,
  };
}

/** Say on each part of a new map what happened to it. since: the short name of the commit it was. */
export function markParts(map, changed, since) {
  const say = (word, list) =>
    list.length
      ? `${word}: ${list
          .map((f) => path.posix.basename(f))
          .slice(0, 12)
          .join(', ')}${list.length > 12 ? ` and ${list.length - 12} more` : ''}.`
      : '';
  map.parts.forEach((p, i) => {
    const c = changed[i];
    if (!c || !(c.new.length || c.changed.length || c.gone.length)) return;
    const whole = c.all === true;
    p.news = whole ? 'new' : 'changed';
    p.facts = [
      ...p.facts,
      [
        `Since ${since}`,
        whole
          ? 'All of it is new.'
          : [say('New', c.new), say('Changed', c.changed), say('Gone', c.gone)].filter(Boolean).join(' '),
      ],
    ];
  });
  return map;
}

/** Which part of the new map each part of the old one is: old place → new place. */
const pairing = (old, map, from) =>
  new Map([
    ...from.map((o, n) => [o, n]).filter(([o]) => o !== null),
    ...old.parts
      .map((p, o) => [o, outside(p) ? map.parts.findIndex((x) => outside(x) && x.name === p.name) : -1])
      .filter(([, n]) => n >= 0),
  ]);

/** A free place on the board's own rows and columns, near what a new card is joined to. rooms: what it may not touch; fits: any other rule. */
function spot(near, beside, rooms, fits = () => true) {
  const middle = {
    x: sum(near, (p) => p.x + CARD.w / 2) / near.length,
    y: sum(near, (p) => p.y + CARD.h / 2) / near.length,
  };
  const clash = (at) =>
    rooms.some(
      (r) =>
        at.x < r.x + r.w + GRID &&
        at.x + CARD.w + GRID > r.x &&
        at.y < r.y + r.h + 2 * GRID &&
        at.y + CARD.h + 2 * GRID > r.y,
    );
  let best = null;
  for (const b of beside)
    for (let i = -6; i <= 6; i++)
      for (let j = -6; j <= 6; j++) {
        const at = { x: b.x + i * STEP.x, y: b.y + j * STEP.y },
          far = Math.hypot(at.x + CARD.w / 2 - middle.x, (at.y + CARD.h / 2 - middle.y) * 1.2);
        if ((!best || far < best.far) && !clash(at) && fits(at)) best = { ...at, far };
      }
  return best && { x: best.x, y: best.y };
}

/**
 * The board with the new map on it: { layout, cards: { new, gone, noRoom }, cords: { new, gone, hers } }, cards by their place in the
 * new map (gone: the panes). was, id: the ids of the old and the new map. dirs: which program each new part is of.
 */
export function renewBoard(before, was, id, old, map, from, dirs) {
  const layout = structuredClone(before),
    to = pairing(old, map, from),
    back = new Map([...to].map(([o, n]) => [n, o]));
  const mine = (p) => p.app === 'part' && p.part?.startsWith(`${was}-`),
    placeOf = (p) => Number(p.part.split('-')[1]);
  const goes = layout.panes.filter((p) => mine(p) && !to.has(placeOf(p))),
    out = new Set(goes.map((p) => p.id)),
    card = new Map();
  // The cords this map drew, and those it would draw now. They may have drawn or pulled others: those aren't touched.
  const partOf = new Map(layout.panes.filter(mine).map((p) => [p.id, placeOf(p)])),
    pair = (a, b) => `${a} ${b}`,
    index = (m) => new Map(m.parts.map((p, i) => [p.key, i]));
  const oldAt = index(old),
    newAt = index(map),
    linked = new Set(old.links.map((l) => pair(oldAt.get(l.from), oldAt.get(l.to)))),
    links = new Set(map.links.map((l) => pair(newAt.get(l.from), newAt.get(l.to))));
  const drawn = (c) =>
    c.out === 'uses' &&
    c.in === 'used' &&
    partOf.has(c.from) &&
    partOf.has(c.to) &&
    linked.has(pair(partOf.get(c.from), partOf.get(c.to)));
  const stale = (c) => drawn(c) && !links.has(pair(to.get(partOf.get(c.from)), to.get(partOf.get(c.to))));
  const cords = {
    new: 0,
    gone: layout.cables.filter(stale).length,
    hers: layout.cables.filter((c) => !drawn(c) && (out.has(c.from) || out.has(c.to))).length,
  };
  layout.cables = layout.cables.filter((c) => !stale(c) && !out.has(c.from) && !out.has(c.to));
  layout.panes = layout.panes.filter((p) => !out.has(p.id));
  layout.deck = layout.deck.filter((x) => !out.has(x));
  for (const p of layout.panes)
    if (mine(p)) {
      const n = to.get(placeOf(p));
      p.part = `${id}-${n}`;
      if (!card.has(n)) card.set(n, p);
    }
  tidy(layout);

  // ---------- the new cards ----------
  const fresh = map.parts.map((_, n) => n).filter((n) => !back.has(n)),
    noRoom = [],
    added = [];
  const at = (x) => layout.panes.find((p) => p.id === x),
    joined = (n) =>
      map.links.flatMap((l) =>
        newAt.get(l.from) === n ? [newAt.get(l.to)] : newAt.get(l.to) === n ? [newAt.get(l.from)] : [],
      );
  // The room that's taken beside each other: on the board itself, or in one folder. An open folder takes its whole frame.
  const taken = (folder = '') =>
    layout.panes
      .filter((p) => (p.folder || '') === folder)
      .map((p) => ({
        id: p.id,
        ...(({ x, y, w, h }) => ({ x, y, w, h }))(isFolder(p) && p.open ? frameOf(layout, p.id) : roomOf(p)),
      }));
  // An empty place under everything, for what fits nowhere else.
  const under = () => {
    const all = taken();
    return all.length
      ? { x: Math.min(...all.map((r) => r.x)), y: Math.max(...all.map((r) => r.y + r.h)) + APART }
      : { x: 0, y: 0 };
  };
  const put = (n, where, folder) => {
    const p = map.parts[n],
      kin = [...card].find(([m]) => dirs[m] !== undefined && dirs[m] === dirs[n])?.[1],
      pane = {
        id: `${id}-${n}`,
        app: 'part',
        part: `${id}-${n}`,
        title: p.name,
        ...where,
        ...CARD,
        ...(p.icon ? { icon: p.icon } : {}),
        ...(kin ? (kin.colour ? { colour: kin.colour } : {}) : p.colour ? { colour: p.colour } : {}),
        ...(folder ? { folder } : {}),
      };
    layout.panes.push(pane);
    layout.deck.push(pane.id);
    card.set(n, pane);
    added.push(n);
  };
  const most = mostOf(layout),
    full = (more = 1) => layout.panes.length + more > most;
  // A program that's new on the board comes as a group of its own, in a frame.
  for (const g of map.groups) {
    const all = map.parts
      .map((p, n) => [p, n])
      .filter(([p]) => p.group === g.key)
      .map(([, n]) => n);
    if (all.length < 2 || all.some((n) => back.has(n)) || full(all.length + 1)) continue;
    const folder = `${id}-g${map.groups.indexOf(g)}`,
      keys = all.map((n) => map.parts[n].key),
      o = under();
    const b = place({
      parts: keys.map((key) => ({ key })),
      links: map.links.filter((l) => keys.includes(l.from) && keys.includes(l.to)),
    });
    layout.panes.push({ id: folder, app: 'folder', title: g.name, x: o.x, y: o.y, w: 360, h: 288, open: true });
    layout.deck.push(folder);
    for (const n of all) {
      const q = b.cards.get(map.parts[n].key);
      put(n, { x: o.x + GRID + q.x, y: o.y + 3 * GRID + q.y }, folder);
    }
  }
  for (const n of fresh) {
    if (card.has(n)) continue;
    if (full()) {
      noRoom.push(n);
      continue;
    }
    // In the folder most of its program's cards are in; one that's folded takes it in where it is.
    const kin = dirs[n] === undefined ? [] : [...card].filter(([m]) => dirs[m] === dirs[n]).map(([, p]) => p),
      count = Map.groupBy(kin, (p) => p.folder || ''),
      most = [...count].sort((a, b) => b[1].length - a[1].length)[0]?.[0] || '';
    const folder = most && isFolder(at(most)) && !at(most).board ? most : '';
    const inside = folder
      ? childrenOf(layout, folder).filter((p) => !isFolder(p))
      : layout.panes.filter((p) => p.app === 'part' && !p.folder);
    const near = joined(n)
        .map((m) => card.get(m))
        .filter((p) => p && inside.includes(p)),
      far = joined(n)
        .map((m) => card.get(m))
        .filter(Boolean);
    // An open folder's frame grows with its cards, so it may not grow over what lies beside it.
    const own = folder && at(folder).open && frameOf(layout, folder),
      beside = own ? taken(at(folder).folder).filter((r) => r.id !== folder) : [];
    const fits = (q) => {
      if (!own) return true;
      const x = Math.min(own.x, q.x - GRID),
        y = Math.min(own.y, q.y - 3 * GRID),
        x1 = Math.max(own.x + own.w, q.x + CARD.w + GRID),
        y1 = Math.max(own.y + own.h, q.y + CARD.h + GRID);
      return !beside.some((r) => x < r.x + r.w + GRID && x1 + GRID > r.x && y < r.y + r.h + GRID && y1 + GRID > r.y);
    };
    const lined = inside.length ? inside : kin,
      where = lined.length && spot(near.length ? near : inside.length ? inside : lined, lined, taken(folder), fits);
    if (where) put(n, where, folder);
    else put(n, (far.length && lined.length && spot(far, lined, taken())) || under(), '');
  }
  for (const c of cordsFor(map).cords) {
    const a = newAt.get(c.from),
      b = newAt.get(c.to),
      cord = { from: card.get(a)?.id, out: 'uses', to: card.get(b)?.id, in: 'used' };
    if (
      !cord.from ||
      !cord.to ||
      layout.cables.length >= cordsOf({ most }) ||
      (back.has(a) && back.has(b) && linked.has(pair(back.get(a), back.get(b))))
    )
      continue;
    if (layout.cables.some((x) => x.from === cord.from && x.to === cord.to && x.out === cord.out && x.in === cord.in))
      continue;
    layout.cables.push(cord);
    cords.new++;
  }
  return { layout, cards: { new: added, gone: goes, noRoom, of: card }, cords };
}
