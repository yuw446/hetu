// How much one board keeps on the server, card by card and by kind, for "Performance here" (desk/boards/boardstore.js) and the Storage page of a card's
// developer tools: sizes and counts of the person's own, never what's in anything, and no tool of an agent's asks for it.
//
// - The sizes are as they're kept, so older saves and stored pieces are packed. The same tables count in what a person may keep (people/allowance.js).
// - A custom card's code, its versions and its story belong to the artifact, and a note's to the note. Two cards of one on this board count it once, for the first
//   of them; a board counts it too when another has it as well. `shared` says how many other cards have it.
// - Notes and their files are the pieces service's, so it's asked. While it can't be, `missing` says so.
import { notesOf } from '../../desk/cards/open-rules.js';
import { closedTo } from '../agents/xray.js';
import { makeSlowLog } from './slow-log.js';
import { makeNotices } from './notices.js';

const len = (...columns) => columns.map((c) => `octet_length(${c})`).join(' + ');
/** What's kept by card: [kind, table, bytes, the column with the card's id, which rows]. */
const BY_CARD = [
  ['saved', 'desk_made_cards', len('state', 'outs'), 'card', "(state <> 'null' OR outs <> '{}')"],
  ['saves', 'desk_made_data', 'size'],
  ['room', 'desk_made_store', 'size'],
  ['chat', 'desk_talks', len('words', 'asked', 'fault', 'looked')],
  ['chat', 'desk_wishes', len('text'), "json_extract(place, '$.card')"],
  ['chat', 'desk_board_done', len('did')],
  ['rows', 'desk_record_rows', len('vals')],
  ['copies', 'desk_record_copies', len('columns', 'rows')],
  ['patch', 'desk_patches', len('doc')],
  ['pictures', 'desk_pictures', 'size'],
  ['clips', 'desk_shot_runs', 'size', 'card', 'size > 0'],
  ['refs', 'desk_shot_refs', 'size'],
  ['refs', 'desk_style_refs', 'size'],
  ['frozen', 'desk_frozen', 'size'],
  ['answers', 'desk_ai_runs', len('ask', 'came_in', 'answer')],
];
const FRESH = 30_000;

/** made: the custom cards. slow, in what it answers: when boards ran slow (slow-log.js), for the same page. notices: what cards said was wrong (notices.js). pieces: { url, token } of the notes, or null. notesFor(email): whether this person has notes there. */
export function makeBoardStorage({
  db,
  desk,
  made = null,
  pieces = null,
  notesFor = () => false,
  fetchImpl = fetch,
  now = Date.now,
}) {
  const has = (table) => !!db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(table);
  const who = (email) => String(email).toLowerCase();
  const put = (parts, kind, bytes, n = 1) => {
    const p = (parts[kind] ||= { n: 0, bytes: 0 });
    p.n += n;
    p.bytes += Number(bytes || 0);
  };
  const sum = (parts) => Object.values(parts).reduce((n, p) => n + p.bytes, 0);
  // Row by row: grouping in SQL would sort them, and carry whole texts along for that.
  const rows = (table, columns, where, ...values) =>
    has(table.split(' ')[0]) ? db.prepare(`SELECT ${columns} FROM ${table} WHERE ${where}`).iterate(...values) : [];

  const noted = new Map(); // person → { at, notes }: what the pieces service said last
  /** Map(note → { now, old, files, had }), or null while it can't be asked. */
  async function notes(e) {
    if (!pieces?.url || !pieces?.token || !notesFor(e)) return new Map();
    const had = noted.get(e);
    if (had && now() - had.at < FRESH) return had.notes;
    try {
      const r = await fetchImpl(`${pieces.url}/desk/sizes?each`, {
        headers: { authorization: `Bearer ${pieces.token}`, 'x-pieces-email': e },
        signal: AbortSignal.timeout(10_000),
      });
      if (!r.ok) {
        await r.body?.cancel();
        return null;
      }
      const all = new Map((await r.json()).notes.map(({ id, ...x }) => [id, x]));
      noted.set(e, { at: now(), notes: all });
      return all;
    } catch {
      return null;
    }
  }

  /** What each of these cards keeps by itself: Map(card → parts). */
  function byCard(e, ids) {
    const all = new Map(ids.map((id) => [id, {}])),
      list = JSON.stringify(ids);
    for (const [kind, table, bytes, card = 'card', which = '1'] of BY_CARD)
      for (const r of rows(
        table,
        `${card} AS card, ${bytes} AS bytes`,
        `email = ? AND ${which} AND ${card} IN (SELECT value FROM json_each(?))`,
        e,
        list,
      ))
        put(all.get(r.card), kind, r.bytes);
    // A file in a chat is kept with the message it came with.
    if (has('desk_wishes'))
      for (const r of rows(
        'desk_talk_files f JOIN desk_wishes w ON w.id = f.wish AND w.email = f.email',
        "json_extract(w.place, '$.card') AS card, f.size AS bytes",
        "f.email = ? AND json_extract(w.place, '$.card') IN (SELECT value FROM json_each(?))",
        e,
        list,
      ))
        put(all.get(r.card), 'chat-files', r.bytes);
    return all;
  }
  /** What belongs to an artifact: its code, the versions before, and its story. A card without one has its story by its own id. */
  function ofThing(e, thing, made) {
    const parts = {};
    if (made) {
      const newest = [...rows('desk_made', 'version', 'email = ? AND id = ?', e, thing)][0]?.version;
      for (const r of rows(
        'desk_made_versions',
        `n, ${len('code', 'ports')} AS bytes`,
        'email = ? AND id = ?',
        e,
        thing,
      ))
        put(parts, r.n === newest ? 'code' : 'versions', r.bytes);
    }
    for (const r of rows(
      'desk_story',
      `${len('what', 'why', 'said', 'asked')} AS bytes`,
      'email = ? AND thing = ?',
      e,
      thing,
    ))
      put(parts, 'story', r.bytes);
    return parts;
  }
  /** These cards, each with what it keeps. seen: the artifacts and notes that were counted before. */
  function count(e, panes, all, seen, others) {
    const own = byCard(
      e,
      panes.map((p) => p.id),
    );
    return panes.map((p) => {
      const parts = own.get(p.id);
      let shared = 0;
      for (const [key, id] of [['thing', p.made || p.id], ...notesOf(p).map((n) => ['note', n])]) {
        const name = `${key} ${id}`;
        if (!id) continue;
        shared = Math.max(shared, (others.get(name) || 1) - 1);
        if (seen.has(name)) continue;
        seen.add(name);
        if (key === 'thing') Object.assign(parts, ofThing(e, id, !!p.made));
        else {
          const x = all?.get(id);
          if (!x) continue;
          put(parts, 'note', x.now);
          if (x.had) put(parts, 'note-versions', x.old, x.had);
          if (x.files.n) put(parts, 'files', x.files.bytes, x.files.n);
        }
      }
      return { id: p.id, bytes: sum(parts), parts, shared };
    });
  }
  /** How many cards on this person's boards have each artifact and note. */
  function having(boards) {
    const n = new Map();
    for (const b of boards)
      for (const p of b.layout.panes)
        for (const name of [p.made && `thing ${p.made}`, ...notesOf(p).map((n) => `note ${n}`)])
          if (name) n.set(name, (n.get(name) || 0) + 1);
    return n;
  }
  /** The board itself: how it is now, its older versions with their patches, and the cards closed on it. */
  function ofBoard(e, b) {
    const parts = {},
      patches = new Set();
    for (const r of rows('desk_boards', `${len('layout')} AS bytes`, 'email = ? AND id = ?', e, b.id))
      put(parts, 'board', r.bytes);
    for (const r of rows(
      'desk_history',
      `${len('doc')} AS bytes, patches`,
      'email = ? AND board = ? AND doc IS NOT NULL',
      e,
      b.id,
    )) {
      put(parts, 'board-versions', r.bytes);
      if (r.patches) for (const hash of Object.values(JSON.parse(r.patches))) patches.add(hash);
    }
    for (const r of rows(
      'desk_history_files',
      `${len('doc')} AS bytes`,
      'email = ? AND hash IN (SELECT value FROM json_each(?))',
      e,
      JSON.stringify([...patches]),
    ))
      put(parts, 'board-versions', r.bytes, 0);
    return parts;
  }

  /** { bytes, board: { bytes, parts }, closed: { n, bytes }, cards: [{ id, bytes, parts, shared }], missing } of a board, or null when it isn't theirs. */
  async function of(email, id) {
    const e = who(email),
      all = await notes(e),
      boards = desk.look(e),
      b = boards.find((x) => x.id === id);
    if (!b) return null;
    const seen = new Set(),
      others = having(boards),
      cards = count(e, b.layout.panes, all, seen, others),
      parts = ofBoard(e, b),
      panes = desk.closed.list(e, id).map((x) => x.pane),
      closed = { n: panes.length, bytes: count(e, panes, all, seen, others).reduce((n, c) => n + c.bytes, 0) };
    for (const r of rows('desk_closed', `${len('doc')} AS bytes`, 'email = ? AND board = ?', e, id))
      closed.bytes += r.bytes;
    const board = { bytes: sum(parts), parts };
    return {
      bytes: cards.reduce((n, c) => n + c.bytes, board.bytes + closed.bytes),
      board,
      closed,
      cards,
      missing: !all,
    };
  }
  /** One card by itself, with all that's its artifact's or note's, or null when it isn't on that board of theirs. */
  async function card(email, board, id) {
    const e = who(email),
      all = await notes(e),
      boards = desk.look(e),
      p = boards.find((b) => b.id === board)?.layout.panes.find((x) => x.id === id);
    return p ? { ...count(e, [p], all, new Set(), having(boards))[0], missing: !all } : null;
  }
  const slow = makeSlowLog({
    db,
    desk,
    now,
    ...(made
      ? {
          closedFor: (e) => closedTo(desk, made, e),
          foreign: made.foreign,
          versionOf: (e, id) => made.get(e, id)?.version,
        }
      : {}),
  });
  const notices = makeNotices({ db, desk, now });
  const tidyAll = () => [slow, notices].forEach((x) => x.tidyAll());
  return { of, card, slow, notices, tidyAll };
}
