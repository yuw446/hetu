// A map is a picture of something made of parts and links: a repository's code, say, or a field of knowledge. This puts one on
// a board: a card for each part (app 'part'), an open folder for each group, and a cord for each link. The board only shows
// it. Nothing runs through these cords, so a map may have circles in it.
//
// { title, source: { name, url?, at? }, groups: [{ key, name }], parts: [{ key, name, says, by, kind?, group?, size?, facts?, url?,
//   icon?, colour?, code?, news? }], links: [{ from, to, name?, by?, source?, facts?, weight? }] }
// says: one sentence; by: 'source' when it was read from what's mapped, 'other' when it's from somewhere else, 'ai' when an AI
// wrote it; a link has one too. A part's kind is what it is ("herb"). A link's name is a verb ("imports", "treats"), its source is
// where it was found, and it may have facts of its own. All of it is untrusted text: clean() makes it plain, and the page shows
// it as text. A part of a repository also has code: [{ file, lines, sha?, run? }], its files, and how one that could run by itself is
// run (repo-alone.js); news says whether it's 'new' or 'changed' since the board was last brought up to date; source.code says of which repo and commit: { repo, commit, branch }. The code itself isn't kept.
import crypto from 'node:crypto';
import { place, CARD, STEP } from './place.js';
import { plain } from '../system/plain.js';
import { dressOf } from '../../desk/cards/dress.js';
import { MAX_BOARDS } from '../../desk/boards/layout.js';

export const MAX_PARTS = 36,
  MAX_GROUPS = 8,
  MAX_CARDS = 40; // parts and groups together: what a board takes
const CORDS = 1.6; // for each part: more is a tangle, and each card still lists all of its links
const KEEP = 60; // maps kept for one person, besides those on their boards
const BY = ['source', 'other', 'ai'],
  byOf = (v) => (BY.includes(v) ? v : 'source');
const factsOf = (list, most) =>
  (Array.isArray(list) ? list : [])
    .slice(0, most)
    .filter(Array.isArray)
    .map(([k, v]) => [plain(k, 24), plain(v, 600)])
    .filter(([k, v]) => k && v);
const link = (u) => {
  try {
    const x = new URL(String(u));
    return x.protocol === 'https:' && !x.username && !x.password ? x.href.slice(0, 500) : '';
  } catch {
    return '';
  }
};

const FILE = /^(?!\/)[^\x00-\x1f\x7f\\]{1,399}$/,
  isFile = (f) => typeof f === 'string' && FILE.test(f) && !f.split('/').some((x) => x === '.' || x === '..');
const WORD = /^[A-Za-z_$][\w$]{0,59}$/,
  MOST_FILES = 3000;
const argOf = (a) =>
  a && WORD.test(a.name)
    ? { name: a.name, ...(typeof a.value === 'string' ? { value: a.value.slice(0, 200) } : {}) }
    : null;
/** How a file is run, or null when any of it isn't as it should be. */
function runOf(r) {
  if (
    !Array.isArray(r?.files) ||
    !r.files.length ||
    r.files.length > 12 ||
    !r.files.every(isFile) ||
    !Array.isArray(r.does)
  )
    return null;
  const imports = r.files.map((f) => [
    f,
    (Array.isArray(r.imports?.[f]) ? r.imports[f] : [])
      .filter((x) => Array.isArray(x) && typeof x[0] === 'string' && x[0].length <= 200 && r.files.includes(x[1]))
      .slice(0, 40)
      .map((x) => [x[0], x[1]]),
  ]);
  const does = r.does
    .slice(0, 40)
    .filter((d) => WORD.test(d?.name) && Array.isArray(d.args))
    .map((d) => ({
      name: d.name,
      args: d.args
        .slice(0, 6)
        .map((a) =>
          Array.isArray(a?.fields) ? { fields: a.fields.slice(0, 12).map(argOf).filter(Boolean) } : argOf(a),
        ),
    }))
    .filter((d) => d.args.every(Boolean));
  return does.length ? { files: [...r.files], imports, does } : null;
}
const codeOf = (list) =>
  (Array.isArray(list) ? list : [])
    .filter((x) => isFile(x?.file))
    .slice(0, MOST_FILES)
    .map((x) => {
      const run = runOf(x.run);
      return {
        file: x.file,
        ...(/^[a-f0-9]{12}$/.test(x.sha) ? { sha: x.sha } : {}),
        lines: Math.max(0, Math.trunc(Number(x.lines)) || 0),
        ...(run ? { run } : {}),
      };
    });
const sourceCode = (c) =>
  c && /^[A-Za-z0-9-]{1,39}\/[A-Za-z0-9._-]{1,100}$/.test(c.repo) && /^[a-f0-9]{40}$/.test(c.commit)
    ? { repo: c.repo, commit: c.commit, branch: isFile(c.branch) ? c.branch : '' }
    : null;

/** A map made safe: plain, short text, no links to nowhere, and no more than a board holds. */
export function clean(map) {
  const list = (v) => (Array.isArray(v) ? v.filter((x) => x && typeof x === 'object') : []),
    key = (v) => String(v ?? '');
  const groups = list(map?.groups)
    .slice(0, MAX_GROUPS)
    .map((g) => ({ key: key(g.key), name: plain(g.name, 60) || 'Group' }));
  const parts = [],
    s = map?.source || {},
    code = sourceCode(s.code);
  for (const p of list(map?.parts)) {
    if (parts.length >= Math.min(MAX_PARTS, MAX_CARDS - groups.length) || parts.some((x) => x.key === key(p.key)))
      continue;
    parts.push({
      key: key(p.key),
      name: plain(p.name, 60) || 'Part',
      says: plain(p.says, 180),
      by: byOf(p.by),
      kind: plain(p.kind, 24),
      size: plain(p.size, 60),
      ...(groups.some((g) => g.key === key(p.group)) && p.group !== undefined ? { group: key(p.group) } : {}),
      facts: factsOf(p.facts, 6),
      ...(['new', 'changed'].includes(p.news) ? { news: p.news } : {}),
      ...(link(p.url) ? { url: link(p.url) } : {}),
      ...(code && codeOf(p.code).length ? { code: codeOf(p.code) } : {}),
      ...dressOf(p),
    });
  }
  const has = new Set(parts.map((p) => p.key)),
    links = [];
  for (const l of list(map?.links)) {
    if (links.length >= 1000 || !has.has(key(l.from)) || !has.has(key(l.to)) || key(l.from) === key(l.to)) continue;
    links.push({
      from: key(l.from),
      to: key(l.to),
      name: plain(l.name, 40),
      by: byOf(l.by),
      source: plain(l.source, 200),
      facts: factsOf(l.facts, 4),
      weight: Number.isFinite(l.weight) && l.weight > 0 ? Math.min(l.weight, 1e6) : 1,
    });
  }
  return {
    title: plain(map?.title, 60) || 'Map',
    source: {
      name: plain(s.name, 160),
      at: plain(s.at, 60),
      ...(link(s.url) ? { url: link(s.url) } : {}),
      ...(code ? { code } : {}),
    },
    groups,
    parts,
    links,
  };
}

/** The links worth a cord: one for each pair and way, the strongest first, and for every part at least its strongest. A link
 *  that two stronger cords already make by way of a third part comes last. */
export function cordsFor({ parts, links }, most = Math.round(parts.length * CORDS)) {
  const pairs = new Map();
  for (const l of links) {
    const k = JSON.stringify([l.from, l.to]),
      had = pairs.get(k);
    if (had) had.weight += l.weight;
    else pairs.set(k, { from: l.from, to: l.to, weight: l.weight });
  }
  const all = [...pairs.values()].sort((a, b) => b.weight - a.weight),
    first = new Set();
  for (const p of parts) {
    const l = all.find((x) => x.from === p.key || x.to === p.key);
    if (l) first.add(l);
  }
  const by = (a, b, w) => (pairs.get(JSON.stringify([a, b]))?.weight || 0) >= w,
    round = (l) => parts.some((p) => by(l.from, p.key, l.weight) && by(p.key, l.to, l.weight));
  const rest = all.filter((l) => !first.has(l)),
    long = new Set(rest.filter(round));
  return {
    cords: [...first, ...rest.filter((l) => !long.has(l)), ...long].slice(0, Math.max(most, first.size)),
    all: all.length,
  };
}

/** The board of a cleaned map. id: the map's, which its cards' ids start with. */
export function boardOf(map, id) {
  const { cords, all } = cordsFor(map),
    at = place({ ...map, links: cords }),
    card = (key) => `${id}-${map.parts.findIndex((p) => p.key === key)}`;
  const folders = map.groups
    .filter((g) => at.frames.has(g.key))
    .map((g) => {
      const f = at.frames.get(g.key);
      return {
        id: `${id}-g${map.groups.indexOf(g)}`,
        app: 'folder',
        title: g.name,
        x: f.x,
        y: f.y,
        w: 360,
        h: 288,
        open: true,
      };
    });
  const panes = [
    ...folders,
    ...map.parts.map((p) => ({
      id: card(p.key),
      app: 'part',
      part: card(p.key),
      title: p.name,
      ...at.cards.get(p.key),
      ...CARD,
      ...dressOf(p),
      ...(p.group !== undefined ? { folder: `${id}-g${map.groups.findIndex((g) => g.key === p.group)}` } : {}),
    })),
  ];
  return {
    layout: {
      camera: { x: 48, y: 96, scale: 0.5 },
      panes,
      deck: panes.map((p) => p.id),
      cables: cords.map((l) => ({ from: card(l.from), out: 'uses', to: card(l.to), in: 'used' })),
    },
    cords: cords.length,
    links: all,
  };
}

const STEP_CORDS = 60; // on one view: many more take the page seconds to draw. A card's back names all it's joined to
/** Steps in the order they happen: down a column, then the next. */
function inTurn(parts) {
  const tall = Math.max(3, Math.ceil(Math.sqrt(parts.length * 0.8)));
  return {
    cards: new Map(parts.map((p, i) => [p.key, { x: Math.floor(i / tall) * STEP.x, y: (i % tall) * STEP.y }])),
    frames: new Map(),
  };
}
/** Code to show as it is: without what can't be seen, which could make it read otherwise than it runs. */
const shown = (s, most) =>
  String(s ?? '')
    .slice(0, 4 * most)
    .normalize('NFC')
    .replace(/\r\n?/g, '\n')
    .replace(/[^\S\n]/g, ' ')
    .replace(/(?!\n)[\p{Cc}\p{Cf}\p{Co}\p{Cn}]/gu, '\uFFFD')
    .slice(0, most);
/**
 * One level of what's inside a part (repo-inside.js), to look at without a board of its own: { what, parts, links, groups, cords }, all of it plain text, with where
 * everything goes. files: a Set of the part's, the only ones a card may lead to.
 */
export function laid(got, files) {
  const mine = (f) => files.has(f),
    into = (w) =>
      w && Array.isArray(w.files) && w.files.length && w.files.every(mine)
        ? {
            files: w.files,
            ...(w.fn ? { fn: String(w.fn).slice(0, 200) } : {}),
            ...(w.page ? { page: Math.trunc(Number(w.page)) || 0 } : {}),
          }
        : null;
  const { parts, links, groups } = clean(got),
    were = new Map(got.parts.map((p) => [String(p.key), p])),
    steps = got.what === 'steps',
    { cords } = steps ? cordsFor({ parts, links }, STEP_CORDS) : cordsFor({ parts, links });
  const at = steps ? inTurn(parts) : place({ parts, groups, links: cords });
  return {
    what: ['files', 'functions', 'steps'].find((w) => w === got.what) || '',
    cords: cords.map(({ from, to }) => ({ from, to })),
    links: links.map(({ from, to, name }) => ({ from, to, name })),
    groups: groups.filter((g) => at.frames.has(g.key)).map((g) => ({ name: g.name, ...at.frames.get(g.key) })),
    parts: parts.map((p) => {
      const w = were.get(p.key),
        go = into(w.into);
      return {
        key: p.key,
        name: shown(w.name, 80).replace(/\s+/g, ' '),
        says: p.says,
        size: p.size,
        facts: p.facts,
        ...dressOf(p),
        ...at.cards.get(p.key),
        ...CARD,
        ...(w.snip ? { snip: shown(w.snip, 700) } : {}),
        ...(mine(w.file)
          ? { file: w.file, line: Math.trunc(Number(w.span?.[0])) || 1, to: Math.trunc(Number(w.span?.[1])) || 0 }
          : {}),
        ...(go ? { into: go } : {}),
      };
    }),
  };
}

export function makeMaps({ db, desk, now = Date.now }) {
  db.exec(
    'CREATE TABLE IF NOT EXISTS desk_maps (email TEXT NOT NULL, id TEXT NOT NULL, board TEXT NOT NULL, source TEXT NOT NULL, at INTEGER NOT NULL, map TEXT NOT NULL, PRIMARY KEY (email, id)) WITHOUT ROWID',
  );
  const q = {
    add: db.prepare('INSERT INTO desk_maps (email, id, board, source, at, map) VALUES (?, ?, ?, ?, ?, ?)'),
    get: db.prepare('SELECT * FROM desk_maps WHERE email = ? AND id = ?'),
    all: db.prepare('SELECT id, board, source, at FROM desk_maps WHERE email = ? ORDER BY at DESC, id'),
    drop: db.prepare('DELETE FROM desk_maps WHERE email = ? AND id = ?'),
  };
  const who = (email) => String(email).toLowerCase();
  /** Whether one more board fits: asked before anything that costs money. */
  const room = (email) => desk.list(who(email)).length < MAX_BOARDS;
  /** Make a board of a map: { status, board: { id, name }, cards, cords, links }. */
  function make(email, given) {
    const e = who(email),
      map = clean(given),
      id = newId();
    if (!map.parts.length) return { status: 400, error: 'There’s nothing to put on a board.' };
    if (!room(e)) return { status: 400, error: `${MAX_BOARDS} boards is the most. Delete one first.` };
    const made = boardOf(map, id),
      board = `b-${id}`,
      position = Math.max(0, ...desk.list(e).map((b) => b.position)) + 1;
    const r = desk.put(e, board, { name: map.title, position, layout: made.layout });
    if (r.status !== 200) return r;
    q.add.run(e, id, board, map.source.name, now(), JSON.stringify(map));
    prune(e);
    return {
      status: 200,
      board: { id: board, name: r.board.name },
      cards: map.parts.length,
      cords: made.cords,
      links: made.links,
    };
  }
  /** A map is kept while a board shows it, and the last ones a while longer, for a board that's brought back. */
  function prune(e) {
    const used = new Set(
      desk
        .list(e)
        .flatMap((b) => b.layout.panes)
        .map((p) => p.part?.split('-')[0]),
    );
    for (const m of q.all.all(e).slice(KEEP)) if (!used.has(m.id)) q.drop.run(e, m.id);
  }
  /** The map of a board that was made of a repository, the one most of its cards are from: { id, map }, or null. */
  function on(email, layout) {
    const all = Map.groupBy(
      layout.panes.filter((p) => p.app === 'part' && p.part),
      (p) => p.part.split('-')[0],
    );
    for (const [id] of [...all].sort((a, b) => b[1].length - a[1].length)) {
      const r = q.get.get(who(email), id),
        map = r && JSON.parse(r.map);
      if (map?.source.code && map.parts.some((p) => p.code)) return { id, map };
    }
    return null;
  }
  const newId = () => `m${crypto.randomBytes(5).toString('hex')}`;
  /** Put a cleaned map in place of the one a board shows. Its layout says so already (repo-renew.js). The old one stays, for the board's versions. */
  function swap(email, board, id, map, layout) {
    const r = desk.put(who(email), board.id, { ...board, layout });
    if (r.status === 200) {
      q.add.run(who(email), id, board.id, map.source.name, now(), JSON.stringify(map));
      prune(who(email));
    }
    return r;
  }
  /** One map, for its cards on the page. */
  function get(email, id) {
    const r = q.get.get(who(email), String(id));
    return r ? { status: 200, map: JSON.parse(r.map) } : { status: 404, error: 'This map isn’t kept any more.' };
  }
  /** The last board made of a source that's still there: { id, name, at }, or null. */
  function last(email, source) {
    const e = who(email),
      boards = desk.list(e);
    for (const m of q.all.all(e)) {
      const b = m.source === source && boards.find((x) => x.id === m.board);
      if (b) return { id: b.id, name: b.name, at: m.at };
    }
    return null;
  }
  return { make, get, last, room, on, newId, swap };
}
