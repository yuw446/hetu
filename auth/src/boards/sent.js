// A whole board that an agent sends (the tool board_send): a board file, which waits on the desk in that AI's row until Fran looks at it and
// presses "Add this board" in the same window as for a file of theirs (boardfile.js). No tool can press it.
//
// - It's read on arrival, by the rules for a file and by those for what an agent may put on a board (mayBring in made.js), so a file can't
//   get an agent what its tools refuse. What's wrong is said to the agent then, and Fran never sees it.
// - What waits doesn't change: sending again is another one. MOST wait at once, all agents together, and DAYS days.
// - Its text goes once it's added or turned down, after those days, and when its agent is paused or disconnected. That it was sent, and
//   how it ended, is kept as long, for the agent that sent it and no other.
// - A file too long for a tool's call goes to an address: a secret for one file and half an hour, which only takes that file in.
// - Reading holds up everyone here, so agents' files are read one at a time and A_HOUR an hour, refused ones too.
import crypto from 'node:crypto';
import { NO_TRAIL } from '../system/trail.js';
import { plain } from '../agents/live.js';

export const MOST = 3,
  A_HOUR = 10,
  DAYS = 7,
  INLINE = 200_000, // characters in the call itself
  BIGGEST = 1024 * 1024; // bytes sent to an address
export const SENT_TO = '/desk/api/files/uploads/board/'; // nginx takes 4 MB at a time here already (deploy/nginx-hetu.conf)
const HOUR = 3600_000,
  OPEN_FOR = HOUR / 2,
  CONN = /^c-[0-9a-f]{16}$/, // the others may have no row on the desk, so a board of theirs would show nowhere
  OPEN = 10;

/**
 * check(email, text): what's in a file from an agent, as boardfile.js answers it: { status, name, cards } or { status, error }. there(email, conn), paused(email,
 * conn): whether that connection is still there, and paused. held(email, conn): whether it read from a connected app lately (app-after.js). told(email): what waits for them changed.
 */
export function makeSent({
  db,
  check,
  base,
  there = () => true,
  paused = () => false,
  nameOf = () => '',
  held = () => false,
  told = () => {},
  trail = NO_TRAIL,
  now = Date.now,
}) {
  db.exec(`CREATE TABLE IF NOT EXISTS desk_sent_boards (id TEXT PRIMARY KEY, email TEXT NOT NULL, conn TEXT NOT NULL, name TEXT NOT NULL,
    cards INTEGER NOT NULL, text TEXT NOT NULL, state TEXT NOT NULL, board TEXT NOT NULL, at INTEGER NOT NULL, ended INTEGER NOT NULL)`);
  const q = {
    add: db.prepare("INSERT INTO desk_sent_boards VALUES (?, ?, ?, ?, ?, ?, 'waits', '', ?, 0)"),
    waits: db.prepare(
      "SELECT id, conn, name, cards, at FROM desk_sent_boards WHERE email = ? AND state = 'waits' ORDER BY at",
    ),
    one: db.prepare('SELECT * FROM desk_sent_boards WHERE id = ? AND email = ?'),
    end: db.prepare(
      "UPDATE desk_sent_boards SET state = ?, board = ?, ended = ?, text = '' WHERE id = ? AND state = 'waits'",
    ),
    no: db.prepare("SELECT 1 FROM desk_sent_boards WHERE email = ? AND conn = ? AND state = 'no' AND ended > ?"),
    whose: db.prepare("SELECT DISTINCT email FROM desk_sent_boards WHERE state = 'waits'"),
    old: db.prepare('DELETE FROM desk_sent_boards WHERE at <= ?'),
  };
  const low = (email) => String(email).toLowerCase(),
    doors = new Map(), // what an address ends with → { who, conn, size, until }
    opening = new Set(), // those being added right now
    read = new Map(); // whose → when agents' files were read lately
  let busy = false;
  const no = (message, status = 400) => ({ status, message });
  const here = (who, conn) => CONN.test(conn) && there(who, conn) && !paused(who, conn);

  /** What waits for them, oldest first. Whose agent is gone goes too. */
  function list(email) {
    const who = low(email);
    q.old.run(now() - DAYS * 24 * HOUR);
    return q.waits.all(who).filter((r) => {
      if (here(who, r.conn)) return true;
      q.end.run('gone', '', now(), r.id);
      return false;
    });
  }
  const whyNot = (who, conn) =>
    !here(who, conn)
      ? 'A board can only be sent from an AI that’s connected to Hetu by itself.'
      : held(who, conn)
        ? 'You read from a connected app or a web page in the last 24 hours, so sending a whole board waits. board_make works.'
        : q.no.get(who, conn, now() - HOUR)
          ? 'Fran said no to a board you sent, less than an hour ago. Don’t send another unless Fran brings it up.'
          : list(who).length >= MOST
            ? `${MOST} boards from agents wait for Fran already. Fran looks at them on the desk, from the gold AI icon at the top right.`
            : '';

  /** One of the hour's files is used up: '', or why there's none left. An address counts when it's used, before its bytes are in. */
  function counted(who) {
    const lately = (read.get(who) || []).filter((t) => t > now() - HOUR);
    if (lately.length >= A_HOUR) return `Agents’ board files are read ${A_HOUR} times an hour, and that’s used up.`;
    read.set(who, [...lately, now()]);
    return '';
  }
  /** Read a file and let it wait. */
  async function arrive(who, conn, text) {
    if (busy) return no('Another board file is being read. Try again in a moment.', 429);
    busy = true;
    let r;
    try {
      r = await check(who, text);
    } finally {
      busy = false;
    }
    if (r.status !== 200) return no(r.error, r.status);
    const why = whyNot(who, conn); // it may have been paused meanwhile
    if (why) return no(why);
    const id = crypto.randomBytes(16).toString('hex'),
      name = plain(plain(r.name, 60).replace(/["“”„‟«»]/g, ' '), 60); // it goes in quotation marks
    trail.act({ do: 'board-sent', who, conn, id, cards: r.cards }, 'grant');
    q.add.run(id, who, conn, name, r.cards, text, now());
    told(who);
    return {
      status: 200,
      sent: id,
      waiting: true,
      message: `“${name}” waits for Fran, and isn’t on the desk yet. Fran finds it from the gold AI icon at the top right: “Look at it”, then “Add this board”. No tool can add it. Tell Fran that it waits there. board_send with sent says how it stands. It waits ${DAYS} days.`,
    };
  }

  /** The tool: { file }, { size } for an address, or { sent } to hear how one stands. */
  async function tool(email, a = {}, conn = '') {
    const who = low(email),
      asked = ['file', 'size', 'sent'].filter((k) => a?.[k] !== undefined);
    if (asked.length !== 1) return no('Give one of file, size or sent.');
    if (a.sent !== undefined) {
      list(who);
      const r = q.one.get(String(a.sent), who);
      if (!r || r.conn !== conn) return no('You sent no board by that id, or it’s been longer than 7 days.', 404);
      return {
        status: 200,
        sent: r.id,
        is: { waits: 'waiting', added: 'added', no: 'not wanted', gone: 'gone' }[r.state],
        ...(r.state === 'added' ? { board: { id: r.board, name: r.name } } : {}),
      };
    }
    const why = whyNot(who, conn);
    if (why) return no(why);
    if (a.file !== undefined) {
      if (!a.file || typeof a.file !== 'object' || Array.isArray(a.file))
        return no('file is the board file itself, as an object: { "format": "hetu-board", … }.');
      const text = JSON.stringify(a.file);
      if (text.length > INLINE)
        return no('That file is too long for a call. Give its size instead, and send it to the address you get.');
      const full = counted(who);
      return full ? no(full, 429) : arrive(who, conn, text);
    }
    if (!Number.isSafeInteger(a.size) || a.size < 1 || a.size > BIGGEST)
      return no(`size is how many bytes the file has, from wc -c, up to ${BIGGEST}.`);
    for (const [k, d] of doors) if (d.until <= now()) doors.delete(k);
    while (doors.size >= OPEN) doors.delete(doors.keys().next().value);
    const token = crypto.randomBytes(24).toString('hex');
    doors.set(token, { who, conn, size: a.size, until: now() + OPEN_FOR });
    return {
      status: 200,
      address: `${base}${SENT_TO}${token}`,
      minutes: OPEN_FOR / 60_000,
      how: 'curl -sS --fail-with-body -X PUT --data-binary @board.hetu.json ADDRESS',
      next: 'The answer to that says whether the board waits for Fran, or what’s wrong with the file. The address takes one file, once, and is a secret, so don’t show it.',
    };
  }
  /** A file sent to an address. body(most): its bytes, or it throws when there are more. */
  async function put(token, body) {
    const d = doors.get(token);
    doors.delete(token);
    if (!d || d.until <= now() || !here(d.who, d.conn))
      return no('This address doesn’t work any more. board_send gives a new one.', 404);
    const full = counted(d.who);
    if (full) return no(full, 429);
    const bytes = await body(BIGGEST);
    if (bytes.length !== d.size)
      return no(`${bytes.length} bytes came, not the ${d.size} you said. board_send gives a new address.`);
    return arrive(d.who, d.conn, bytes.toString('utf8'));
  }

  /** What the desk calls the AI behind a connection, or '' once it's gone. */
  const called = (email, conn) => plain(nameOf(email, conn), 60);
  /** One that waits, for the window that shows it: { text, by }, or null. */
  function look(email, id) {
    const r = list(email).some((x) => x.id === id) && q.one.get(id, low(email));
    return r ? { text: r.text, by: called(r.email, r.conn) || 'An AI' } : null;
  }
  /** The same, to put it on the desk: nobody else gets it meanwhile. go({ text, by, conn }): puts it there, and answers { status, board }. */
  async function add(email, id, go) {
    const s = !opening.has(id) && look(email, id);
    if (!s) return { status: 404, error: 'That board isn’t waiting any more.' };
    opening.add(id);
    try {
      const { conn } = q.one.get(id, low(email)),
        r = await go({ ...s, conn });
      if (r.status === 200) {
        q.end.run('added', r.board, now(), id);
        trail.tell({ do: 'sent-added', who: low(email), conn, id, board: r.board }, 'grant');
        told(low(email));
      }
      return r;
    } finally {
      opening.delete(id);
    }
  }
  /** "No thanks". */
  function refuse(email, id) {
    const who = low(email),
      r = !opening.has(id) && list(who).find((x) => x.id === id);
    if (!r) return { status: 404, error: 'That board isn’t waiting any more.' };
    q.end.run('no', '', now(), id);
    trail.tell({ do: 'sent-refused', who, conn: r.conn, id }, 'grant');
    told(who);
    return { status: 200 };
  }
  /** The AI was paused. */
  function stopFor(email, conn) {
    const who = low(email);
    for (const [k, d] of doors) if (d.who === who && d.conn === conn) doors.delete(k);
    for (const r of q.waits.all(who)) if (r.conn === conn) q.end.run('gone', '', now(), r.id);
    told(who);
  }
  /** Clear the text of those that are too old, or whose agent is gone, also while nobody opens the desk. */
  function tidyAll() {
    for (const { email } of q.whose.all()) list(email);
  }
  /** They signed out: the addresses close. What waits stays. */
  function shut(email) {
    for (const [k, d] of doors) if (d.who === low(email)) doors.delete(k);
  }
  return { tool, put, list, called, look, add, refuse, stopFor, shut, tidyAll };
}
