// The open board's boards and notes, kept in this browser (localStorage). makeLocal() answers the requests that the desk
// makes to /desk/api, the way the server does; local-ai.js those of the Semantic cards. Everything is read again on each request, so two tabs share one copy.
import { cleanCards, makeLocalAi } from '../agents/local-ai.js';
import { cleanGiven, cleanMade, makeGiven, sent } from './given.js';
import { circles } from '../cords/patch.js';
import { copied } from './nest.js';
import { copyOf as cardsLike, noPlace } from './copy.js';
import { moved } from './move.js';
import { bytesOf } from './grow-rules.js';
import { ID, MAX_BOARDS, keepLook, migrate, num } from './layout.js';

const KEY = 'hetu-open',
  BIN_DAYS = 30,
  MAX_FILE = 60 * 1024 * 1024;
const NOTE_ID = /^[A-Za-z0-9]{4,64}$/;
const text = (v, max) => String(v ?? '').slice(0, max);
const newNoteId = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(10)), (n) => n.toString(16).padStart(2, '0')).join('');
const FIRST = () => ({ id: 'desk', name: 'Board', position: 0, version: 1, layout: migrate({}) });

const cleanBoard = (b) => ({
  id: String(b.id),
  name: text(b.name, 60).trim() || 'Board',
  position: Math.trunc(num(b.position, 0, 0, 1000)),
  version: Math.trunc(num(b.version, 1, 1, 1e9)),
  layout: migrate(b.layout),
});
/** Anything stored or from a file, as { boards, notes, cards, made, given, told }, without what isn't one. cards: what Semantic cards ask and answered (local-ai.js).
 *  made, given: what custom cards keep, and the boards that came with Hetu (given.js). told: they closed one of those before, so they know where it is. */
export function clean(doc) {
  const list = (v) => (Array.isArray(v) ? v : []).filter((x) => x && typeof x === 'object');
  const boards = list(doc?.boards)
    .filter((b) => ID.test(String(b.id)))
    .slice(0, MAX_BOARDS)
    .map(cleanBoard);
  const notes = list(doc?.notes)
    .filter((n) => NOTE_ID.test(String(n.id)))
    .map((n) => ({
      id: String(n.id),
      title: text(n.title, 300).trim() || 'Untitled note',
      body: String(n.body ?? ''),
      tags: (Array.isArray(n.tags) ? n.tags : []).slice(0, 20).map((t) => text(t, 60)),
      version: Math.trunc(num(n.version, 1, 1, 1e9)),
      updated: Number.isNaN(Date.parse(n.updated)) ? new Date(0).toISOString() : new Date(n.updated).toISOString(),
      ...(Number(n.binned) > 0 ? { binned: Number(n.binned) } : {}),
      ...(['newest', 'oldest'].includes(n.entries) ? { entries: n.entries } : {}),
    }));
  return {
    boards,
    notes,
    cards: cleanCards(doc?.cards),
    made: cleanMade(doc?.made),
    given: cleanGiven(doc?.given, cleanBoard),
    ...(doc?.told ? { told: true } : {}),
  };
}

/** Where it's kept. A browser that keeps nothing (some private windows) still works, until the tab closes. */
function keeper(storage) {
  let memory = null;
  return {
    read() {
      let raw = memory;
      if (!memory)
        try {
          raw = JSON.parse((storage ?? localStorage).getItem(KEY) || 'null');
        } catch {}
      const doc = clean(raw);
      if (!doc.boards.length) doc.boards.push(FIRST());
      return doc;
    },
    /** Answers false when there's no room, even without what's in the bin, which goes first, oldest first. */
    write(doc) {
      const binned = doc.notes.filter((n) => n.binned).sort((a, b) => a.binned - b.binned);
      for (;;) {
        try {
          (storage ?? localStorage).setItem(KEY, JSON.stringify(doc));
          memory = null;
          return true;
        } catch (e) {
          if (!isFull(e) || !kept(storage)) {
            memory = structuredClone(doc);
            return true;
          }
          if (!binned.length) return false;
          const oldest = binned.shift();
          doc = { ...doc, notes: doc.notes.filter((n) => n !== oldest) };
        }
      }
    },
  };
}
const isFull = (e) =>
  ['QuotaExceededError', 'NS_ERROR_DOM_QUOTA_REACHED'].includes(e?.name) || [22, 1014].includes(e?.code);
/** Whether something was kept before, so a refusal now means it's full. */
const kept = (storage) => {
  try {
    return (storage ?? localStorage).getItem(KEY) !== null;
  } catch {
    return false;
  }
};

const FULL = 'This browser has no more room for your board. Save a copy to a file, then delete something.';
const answer = (status, body) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

const mine = keeper(null); // this page's own

/** hetu: what Hetu sent with the page (given.js), or its promise. */
export function makeLocal({ storage = null, now = Date.now, hetu = sent(), ...more } = {}) {
  const keep = storage ? keeper(storage) : mine;
  const ai = makeLocalAi({ keep, full: FULL, now, ...more });
  const save = (doc, body) => (keep.write(doc) ? answer(200, body) : answer(507, { error: FULL }));

  function boards(doc, id, method, b, given) {
    const have = doc.boards.find((x) => x.id === id);
    if (method === 'DELETE') {
      if (!have) return answer(404, { error: 'There’s no board by that id.' });
      if (doc.boards.length < 2) return answer(400, { error: 'Keep at least one board.' });
      const closed = given.close(doc, id);
      if (closed) return closed;
      return save({ ...doc, boards: doc.boards.filter((x) => x !== have) }, { ok: true });
    }
    if (!ID.test(id)) return answer(400, { error: 'That isn’t a board.' });
    if (have && Number(b.version) !== have.version) return answer(409, { board: have }); // another tab saved it since
    if (!have && doc.boards.length >= MAX_BOARDS) return answer(400, { error: `${MAX_BOARDS} boards is the most.` });
    const board = {
      id,
      name: text(b.name, 60).trim() || 'Board',
      position: Math.trunc(num(b.position, 0, 0, 1000)),
      version: (have?.version || 0) + 1,
      layout: migrate(keepLook(b.layout, have?.layout)),
    };
    if (JSON.stringify(board.layout).length > bytesOf(board.layout))
      return answer(413, { error: 'That board is too big to save.' });
    return save(
      { ...doc, boards: have ? doc.boards.map((x) => (x === have ? board : x)) : [...doc.boards, board] },
      { board },
    );
  }

  function notes(doc, id, act, method, b, q) {
    const show = (n) => ({ ...n, binned: !!n.binned }),
      at = new Date(now()).toISOString();
    if (!id && method === 'GET') {
      const words = q.toLowerCase().split(/\s+/).filter(Boolean);
      const found = doc.notes.filter(
        (n) => !n.binned && words.every((w) => `${n.title}\n${n.body}\n${n.tags.join(' ')}`.toLowerCase().includes(w)),
      );
      return answer(200, {
        notes: found.sort((x, y) => y.updated.localeCompare(x.updated)).map(({ body, ...n }) => n),
      });
    }
    if (!id) {
      const [note] = clean({
        notes: [{ id: newNoteId(), title: b.title, body: b.body, tags: b.tags, updated: at }],
      }).notes;
      return save({ ...doc, notes: [...doc.notes, note] }, { note: show(note) });
    }
    const have = doc.notes.find((n) => n.id === id);
    if (!have) return answer(404, { error: 'That note isn’t in this browser any more.' });
    if (method === 'GET') return answer(200, { note: show(have) });
    if (!act && b.version !== undefined && b.version !== have.version) return answer(409, { note: show(have) });
    const { binned, ...rest } = have;
    const [next] = clean({
      notes: [
        act === 'bin'
          ? { ...rest, binned: now() }
          : act === 'unbin'
            ? rest
            : act === 'entries'
              ? { ...have, entries: b.newest ? 'newest' : 'oldest' }
              : { ...have, title: b.title, body: b.body, tags: b.tags, version: have.version + 1, updated: at },
      ],
    }).notes;
    return save({ ...doc, notes: doc.notes.map((n) => (n === have ? next : n)) }, { note: show(next) });
  }

  /** New cards like some of a board's (copy.js), for the page to place. Their prompts are here already, and nothing they answered. */
  function copy(doc, b) {
    const on = doc.boards.find((x) => x.id === b.board),
      c =
        on &&
        cardsLike(on.layout, Array.isArray(b.cards) ? b.cards.map(String) : [], () => `p-${newNoteId().slice(0, 16)}`, {
          away: b.to !== undefined && b.to !== b.board,
        }),
      no = c && b.to !== undefined && noPlace(doc.boards, b.to, c.panes);
    if (!c) return answer(404, { error: 'Those cards aren’t on the board any more.' });
    if (no) return answer(400, { error: no });
    const cards = { ...doc.cards },
      made = { ...doc.made };
    for (const [id, p] of c.from) {
      if (cards[p.id]?.ask) cards[id] = { ask: cards[p.id].ask, at: now() };
      if (made[p.id]) made[id] = { ...made[p.id], outs: {}, turn: 0, at: now() };
    }
    const { panes, cables } = migrate({ v: on.layout.v, panes: c.panes, cables: c.cables });
    return save(
      { ...doc, cards, made },
      { panes, cables, from: Object.fromEntries([...c.from].map(([id, p]) => [id, p.id])) },
    );
  }
  /** Cards from one board to another, or a new one, both saved at once (move.js). */
  function move(doc, b) {
    const on = doc.boards.find((x) => x.id === b.board),
      old = doc.boards.find((x) => x.id === b.to);
    if (!on || (b.to !== undefined && !old) || on === old)
      return answer(404, { error: 'That board isn’t here any more.' });
    if (!old && doc.boards.length >= MAX_BOARDS) return answer(400, { error: `${MAX_BOARDS} boards is the most.` });
    if (Number(b.version) !== on.version || (old && Number(b.toVersion) !== old.version))
      return answer(409, { error: 'A board changed meanwhile. Try again in a moment.' });
    const to = old || {
      id: `b-${newNoteId().slice(0, 16)}`,
      name: text(b.name, 60).trim() || 'New board',
      position: Math.max(0, ...doc.boards.map((x) => x.position)) + 1,
      version: 0,
      layout: migrate({}),
    };
    const r = moved(on.layout, Array.isArray(b.cards) ? b.cards.map(String) : [], to.layout);
    if (r.problem) return answer(400, { error: r.problem });
    const from = { ...on, version: on.version + 1, layout: migrate(r.from) },
      next = { ...to, version: to.version + 1, layout: migrate(r.to) };
    if (JSON.stringify(next.layout).length > bytesOf(next.layout))
      return answer(413, { error: 'That board is too big to save.' });
    return save(
      { ...doc, boards: [...doc.boards.map((x) => (x === on ? from : x === old ? next : x)), ...(old ? [] : [next])] },
      { from, to: next, cards: r.cards, tops: r.tops, cut: r.cut },
    );
  }

  return async function local(path, { method = 'GET', body } = {}) {
    const url = new URL(path, 'http://here'),
      asked = /^\/desk\/api\/(ai|keys)(\/|$)/.test(url.pathname) ? await ai(url, method, body) : null;
    if (asked) {
      const { status, ...rest } = asked;
      return answer(status, rest);
    }
    const given = makeGiven({ hetu: await hetu, newId: newNoteId, now, answer, save }),
      b = body ? JSON.parse(body) : {};
    let doc = keep.read();
    doc.notes = doc.notes.filter((n) => !n.binned || n.binned > now() - BIN_DAYS * 864e5);
    if (url.pathname === '/desk/api/state') {
      const first = given.give(doc),
        beside = first.beside.length && keep.write(first.doc) ? first.beside : [];
      if (beside.length) doc = first.doc;
      return answer(200, {
        email: '',
        apps: [],
        boards: doc.boards,
        settings: { dev: false, canDev: false },
        notes: true,
        ai: true,
        keys: true,
        owner: false,
        made: given.list(),
        ours: given.mine(doc),
        given: given.all(doc),
        beside,
        connectors: [],
      });
    }
    if (url.pathname === '/desk/api/changes')
      return answer(200, { boards: doc.boards.map(({ id, version }) => ({ id, version })), ...given.versions() });
    const board = /^\/desk\/api\/boards\/([^/]+)$/.exec(url.pathname);
    if (board && ['PUT', 'DELETE'].includes(method)) return boards(doc, decodeURIComponent(board[1]), method, b, given);
    if (url.pathname === '/desk/api/copy' && method === 'POST') return copy(doc, b);
    if (url.pathname === '/desk/api/move' && method === 'POST') return move(doc, b);
    const note = /^\/desk\/api\/notes(?:\/([A-Za-z0-9]{4,64})(?:\/(bin|unbin|entries))?)?$/.exec(url.pathname);
    if (note) return notes(doc, note[1], note[2], method, b, url.searchParams.get('q') || '');
    return given.ask(doc, url.pathname, method, b) || answer(404, { error: 'That needs signing in.' });
  };
}

// ---------- a copy in a file ----------
/** A layout whose cards have new ids, so a camera or a fold on one board isn't taken for the other's. notes, boards: old id → new;
 *  cards: the new id of every card in the file, so a cord into a board card (nest.js) still finds its end there. */
function renew(layout, notes, boards, cards) {
  // Without the cords that would close a circle, which can't be plugged in here either.
  const cables = layout.cables.reduce((had, c) => (circles({ ...layout, cables: had }, c) ? had : [...had, c]), []);
  const key = (x) =>
      x
        .split('.')
        .map((id) => cards.get(id) || id)
        .join('.'),
    l = copied({ ...layout, cables }, (id) => cards.get(id), key).layout;
  // Nothing is folded away, so they see the prompts before they run them.
  return {
    ...l,
    panes: l.panes.map(({ folded, ...p }) => ({
      ...p,
      ...(p.app === 'folder' && !p.board ? { open: true } : {}),
      ...(notes.has(p.piece) ? { piece: notes.get(p.piece) } : {}),
      ...(boards.has(p.board) ? { board: boards.get(p.board) } : {}),
    })),
  };
}

/** The boards and notes of a file, which may be someone else's: every prompt shows until its card has run (fresh). They're added beside the ones here under new ids, so nothing is replaced. */
export function addCopy(here, file) {
  const more = clean(file),
    ids = new Map(more.notes.map((n) => [n.id, newNoteId()]));
  const last = Math.max(0, ...here.boards.map((b) => b.position)),
    panes = more.boards.flatMap((b) => b.layout.panes);
  const boardIds = new Map(more.boards.map((b) => [b.id, `b-${newNoteId()}`])),
    paneIds = new Map(panes.map((p) => [p.id, `p-${newNoteId()}`]));
  const cards = Object.fromEntries(
    [...paneIds].filter(([was]) => more.cards[was]).map(([was, id]) => [id, { ...more.cards[was], fresh: true }]),
  );
  const made = Object.fromEntries(
    [...paneIds]
      .filter(([was]) => more.made[was])
      .map(([was, id]) => [id, { ...more.made[was], turn: 0, at: Date.now() }]),
  );
  const boards = more.boards.map((b, i) => ({
    ...b,
    id: boardIds.get(b.id),
    position: last + 1 + i,
    version: 1,
    layout: renew(b.layout, ids, boardIds, paneIds),
  }));
  return {
    ...here,
    cards: { ...here.cards, ...cards },
    made: { ...here.made, ...made },
    boards: [...here.boards, ...boards],
    notes: [...here.notes, ...more.notes.map((n) => ({ ...n, id: ids.get(n.id) }))],
    open: boards[0]?.id,
  };
}

/** What a file holds: the boards, the notes, what the Semantic cards ask and last answered, and what custom cards keep. Never a key: those aren't in here (local-ai.js). */
export const copyOf = ({ boards, notes, cards, made = {} }) => ({
  hetu: 1,
  boards,
  notes,
  cards: Object.fromEntries(Object.entries(cards).map(([id, { runs, fresh, ...c }]) => [id, c])),
  made: Object.fromEntries(
    boards.flatMap((b) => b.layout.panes.filter((p) => made[p.id]).map((p) => [p.id, made[p.id]])),
  ),
});

/** Download everything as one file. */
export function saveToFile() {
  const url = URL.createObjectURL(new Blob([JSON.stringify(copyOf(mine.read()))], { type: 'application/json' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = `hetu-board-${new Date().toLocaleDateString('en-CA')}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

/** Ask for a saved file and add what's in it. Answers { open: a board's id }, { shared: true } for a file from someone's Hetu, { error }, or null when none was chosen. */
export function openFile() {
  return new Promise((done) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.json,application/json';
    input.addEventListener('cancel', () => done(null));
    input.addEventListener('change', async () => {
      const file = input.files[0];
      if (!file) return done(null);
      if (file.size > MAX_FILE) return done({ error: 'That file is too big to be a board saved from here.' });
      let doc = null;
      try {
        doc = JSON.parse(await file.text());
      } catch {}
      if (doc?.format === 'hetu-board') return done({ shared: true }); // one from someone's Hetu (boardfile.js): it has code of theirs, which never runs here
      if (!doc?.hetu || !clean(doc).boards.length) return done({ error: 'That isn’t a board saved from here.' });
      const { open, ...all } = addCopy(mine.read(), doc);
      if (all.boards.length > MAX_BOARDS)
        return done({ error: `${MAX_BOARDS} boards is the most. Delete some first.` });
      done(mine.write(all) ? { open } : { error: FULL });
    });
    input.click();
  });
}
