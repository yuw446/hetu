// How much each person may keep on Hetu's server: 5 GB, everything of theirs counted together (Settings, Storage).
//
// - Text always saves: a board, a note, a card's code and an answer never wait for room, and each has limits of its own. They count all the same.
// - What's large asks here first: a made picture, a clip, a picture for a style or a clip, a file in a note. When it doesn't fit it's refused in
//   words, before anything is paid for. Nothing is ever deleted to make room.
// - The disk is everyone's, so nobody's large things come in once less than FREE is left on it, however little they keep.
import fs from 'node:fs';

const GB = 1e9,
  FRESH = 60_000; // in the units a disk is sold in, as the desk writes them
export const MOST = 5 * GB,
  FREE = 10 * GB;

/** STORAGE_GB from .env: how much a person may keep. */
export function mostFrom(env = {}) {
  const n = Number(env.STORAGE_GB || MOST / GB);
  if (!(n > 0)) throw new Error('STORAGE_GB has to be a number of GB');
  return Math.round(n * GB); // whole bytes: 4.1 GB comes out with decimals otherwise
}
const inGb = (n) => `${+(n / GB).toFixed(1)} GB`;

/** What Hetu's own database holds, by kind, of one person, or of everyone when email is null: [{ id, n, bytes }]. octet_length doesn't read a long text, so it's quick. */
export function kindsIn(db, email = null) {
  const has = (table) => !!db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(table);
  const one = (from, bytes, where = '1') => {
    const r = db
      .prepare(
        `SELECT COUNT(*) AS n, SUM(${bytes}) AS bytes FROM ${from} WHERE ${where}${email === null ? '' : ' AND email = ?'}`,
      )
      .get(...(email === null ? [] : [email]));
    return { n: Number(r.n), bytes: Number(r.bytes || 0) };
  };
  const kind = (id, table, bytes, where) => (has(table.split(' ')[0]) ? { id, ...one(table, bytes, where) } : null);
  /** Tables that are one kind to them. */
  const both = (id, tables) =>
    tables
      .filter(([table]) => has(table))
      .map(([table, bytes]) => one(table, bytes))
      .reduce((a, b) => ({ id, n: (a?.n || 0) + b.n, bytes: (a?.bytes || 0) + b.bytes }), null);
  const CODE = 'octet_length(v.code) + octet_length(v.ports)',
    NEWEST = 'EXISTS (SELECT 1 FROM desk_made m WHERE m.email = v.email AND m.id = v.id AND m.version = v.n)';
  const boards = kind('board-versions', 'desk_history', 'octet_length(doc)', 'doc IS NOT NULL');
  if (boards && has('desk_history_files')) boards.bytes += one('desk_history_files', 'octet_length(doc)').bytes;
  const layouts = kind('boards', 'desk_boards', 'octet_length(layout)');
  if (layouts && has('desk_away')) {
    const shut = one('desk_away', 'octet_length(doc)');
    layouts.n += shut.n;
    layouts.bytes += shut.bytes;
  }
  return [
    kind('pictures', 'desk_pictures', 'size'),
    kind('clips', 'desk_shot_runs', 'size', 'size > 0'),
    kind('clip-pictures', 'desk_shot_refs', 'size'),
    kind('style-pictures', 'desk_style_refs', 'size'),
    kind('inventory-photos', 'desk_inv_photos', 'size'),
    kind('inventory', 'desk_inv_items', 'octet_length(name) + octet_length(tags) + octet_length(notes)'),
    kind('inventory-boxes', 'desk_inv_boxes', 'octet_length(key) + octet_length(name) + octet_length(place)'),
    kind('frozen-pictures', 'desk_frozen', 'size'),
    layouts,
    boards,
    kind('closed-cards', 'desk_closed', 'octet_length(doc)'),
    kind('cards', 'desk_made_versions v', CODE, NEWEST),
    kind('card-versions', 'desk_made_versions v', CODE, `NOT ${NEWEST}`),
    kind('card-data', 'desk_made_cards', 'octet_length(state) + octet_length(outs)', "state <> 'null' OR outs <> '{}'"),
    kind('card-saves', 'desk_made_data', 'size'),
    kind('card-room', 'desk_made_store', 'size'),
    both('chats', [
      ['desk_talks', 'octet_length(words) + octet_length(asked) + octet_length(fault) + octet_length(looked)'],
      ['desk_wishes', 'octet_length(text)'],
      ['desk_order_notes', 'octet_length(words)'],
      ['desk_board_done', 'octet_length(did)'],
    ]),
    kind('stories', 'desk_story', 'octet_length(what) + octet_length(why) + octet_length(said) + octet_length(asked)'),
    both('tables', [
      ['desk_record_rows', 'octet_length(vals)'],
      ['desk_record_copies', 'octet_length(columns) + octet_length(rows)'],
    ]),
    kind('slow-times', 'desk_slow', 'octet_length(doc) + octet_length(worst)'),
    kind('patches', 'desk_patches', 'octet_length(doc)'),
    kind('answers', 'desk_ai_runs', 'octet_length(ask) + octet_length(came_in) + octet_length(answer)'),
  ].filter(Boolean);
}

/** dir: where the data is. pieces: { url, token } of the notes, or null. notesFor(email): whether this person has notes there. together(email): what counts as one person's, as their profiles do. room(): bytes free on the disk. */
export function makeAllowance({
  db,
  dir,
  pieces = null,
  notesFor = () => false,
  most = MOST,
  together = (e) => [e],
  free = FREE,
  room = () => {
    const s = fs.statfsSync(dir);
    return s.bavail * s.bsize;
  },
  fetchImpl = fetch,
  now = Date.now,
}) {
  const who = (email) => String(email).toLowerCase(),
    sum = (kinds) => kinds.reduce((n, k) => n + k.bytes, 0);
  const noted = new Map(); // person → { at, kinds }: their notes, as the pieces service last said
  /** Ask how much someone's notes take. While they can't be asked, what they said last still counts. Answers whether that's from now. */
  async function askNotes(e) {
    if (!pieces?.url || !pieces?.token || !notesFor(e)) return true;
    try {
      const r = await fetchImpl(`${pieces.url}/desk/sizes`, {
        headers: { authorization: `Bearer ${pieces.token}`, 'x-pieces-email': e },
        signal: AbortSignal.timeout(10_000),
      });
      if (!r.ok) {
        await r.body?.cancel();
        return false;
      }
      const { now: newest, old, files } = await r.json();
      noted.set(e, {
        at: now(),
        kinds: [
          { id: 'notes', ...newest },
          { id: 'note-versions', ...old },
          { id: 'files', ...files },
        ],
      });
      return true;
    } catch {
      return false;
    }
  }
  const kindsOf = (e) => [...kindsIn(db, e), ...(noted.get(e)?.kinds ?? [])];
  const used = (email) => {
    const e = who(email);
    return together(e).reduce((n, x) => {
      if (now() - (noted.get(x)?.at ?? -Infinity) > FRESH) askNotes(x); // for the next time: nobody waits for it here
      return n + sum(kindsOf(x));
    }, 0);
  };
  /** Why this many more bytes don't fit, in words, or ''. */
  function no(email, bytes) {
    if (bytes <= 0) return ''; // something takes the place of what's larger
    if (used(email) + bytes > most)
      return `Your ${inGb(most)} on Hetu’s server are nearly used up, so this doesn’t fit. Settings, Storage shows what takes room.`;
    return room() - bytes < free
      ? 'The disk of Hetu’s server is nearly full, so it takes no more pictures, clips or files just now.'
      : '';
  }
  /** The same, asking the notes first: for what comes next to them. */
  const noNow = async (email, bytes) => {
    await Promise.all(together(who(email)).map(askNotes));
    return no(email, bytes);
  };
  /** How many more bytes of files a person may add, asked of the notes first. A nearly full disk is for the notes to say: they look at it themselves. */
  const leftNow = async (email) => {
    await Promise.all(together(who(email)).map(askNotes));
    return Math.max(0, Math.floor(most - used(email)));
  };
  /** For Settings: { used, most, kinds, missing }. missing: the notes couldn't be asked just now. */
  async function details(email) {
    const e = who(email),
      fresh = await askNotes(e),
      kinds = kindsOf(e)
        .filter((k) => k.bytes > 0)
        .sort((a, b) => b.bytes - a.bytes);
    return { used: sum(kinds), most, kinds, missing: !fresh };
  }
  return { most, used, no, noNow, leftNow, details };
}
