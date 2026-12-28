// Which of Fran's computers take files for the AIs that work there: the Hetu client puts one in a folder of its own, `Hetu files`, and the AI that asked gets the
// path (given-files.js). For an agent on that computer it takes the place of an address to download from.
//
// - A computer gets one only after two yeses, like for copies of large files (../cards/homes.js): the switch at that computer, and a press in Settings behind a fresh
//   check. The AI needs its own yes as well (fetchers.js).
// - It fetches a file for one job, once. It's never told to delete, open or run anything.
// - A trip is known only to the AI that asked for it, and so is the path. It's kept in memory, for an hour after its end.
import crypto from 'node:crypto';
import { ClientTrouble } from '../system/clients.js';

const HOUR = 3600_000,
  TRIP = 10 * 60_000,
  AT_ONCE = 5, // on their way, to all computers together
  KNOWN = 100;
const PATH = 1000; // characters
const line = (s, most) =>
  String(s ?? '')
    .replace(/[\p{Cc}\p{Cf}]+/gu, ' ')
    .trim()
    .slice(0, most);

/** clients: the paired computers (../system/clients.js). */
export function makeTakers({ db, clients, now = Date.now }) {
  db.exec(
    'CREATE TABLE IF NOT EXISTS desk_file_takers (computer TEXT PRIMARY KEY, email TEXT NOT NULL, at INTEGER NOT NULL)',
  );
  const q = {
      all: db.prepare('SELECT computer FROM desk_file_takers WHERE email = ?'),
      add: db.prepare('INSERT OR IGNORE INTO desk_file_takers (computer, email, at) VALUES (?, ?, ?)'),
      drop: db.prepare('DELETE FROM desk_file_takers WHERE computer = ? AND email = ?'),
    },
    trips = new Map(), // id → { email, conn, d, computer, name, state, path, why, endedAt }
    low = (email) => String(email).toLowerCase();

  /** Their computers that take files, or could: [{ id, name, on, offers, allowed }]. One that was removed from Hetu is forgotten here as well. */
  function computers(email) {
    const e = low(email),
      yes = new Set(q.all.all(e).map((r) => r.computer)),
      all = clients.keepers(e, 'hand');
    for (const id of yes) if (!all.some((c) => c.id === id)) q.drop.run(id, e);
    return all.map((c) => ({ ...c, allowed: yes.has(c.id) })).filter((c) => c.offers || c.allowed);
  }
  const ready = (email) => computers(email).filter((c) => c.allowed && c.offers && c.on);
  function set(email, computer, on) {
    const e = low(email),
      c = computers(e).find((x) => x.id === computer);
    if (!c || (on && !c.offers))
      return {
        status: 404,
        error: 'That computer doesn’t take files for AIs. Switch it on in the Hetu app there first.',
      };
    if (on) q.add.run(computer, e, now());
    else {
      q.drop.run(computer, e);
      clients.keepNoMore(computer, 'Switched off in Settings.', 'hand');
    }
    return { status: 200, computers: computers(e) };
  }

  const busy = () => [...trips.values()].filter((x) => x.state === 'going').length >= AT_ONCE;
  /** Send one there. d: what given-files.js knows of the file. over(ok): told once, at the end. Answers the trip's id. */
  function send(d, computer, called, over) {
    for (const [id, x] of trips)
      if ((x.endedAt && now() - x.endedAt > HOUR) || (trips.size >= KNOWN && x.endedAt)) trips.delete(id);
    const id = `t-${crypto.randomBytes(12).toString('hex')}`,
      x = { email: d.email, conn: d.conn, d, computer, name: d.name, state: 'going', path: '', why: '', endedAt: 0 };
    trips.set(id, x);
    const end = (state, more) => {
      Object.assign(x, { state, endedAt: now(), d: null }, more);
      over(state === 'done');
    };
    clients
      .keep(
        d.email,
        computer.id,
        { name: d.name, called: line(called, 200), size: d.size, sum: d.sum },
        { ms: TRIP, gives: id, engine: 'hand' },
      )
      .then(
        (said) => {
          const path = line(said, PATH + 1);
          if (path && path.length <= PATH) end('done', { path });
          else end('failed', { why: 'The computer didn’t say where the file is.' });
        },
        (e) => {
          if (!(e instanceof ClientTrouble)) console.error('file to a computer:', String(e?.message || e));
          end('failed', { why: e instanceof ClientTrouble ? e.message : 'It went wrong in Hetu. Try again.' });
        },
      );
    return id;
  }
  /** How a trip stands, for the AI that asked for it, or null. */
  function trip(email, conn, id) {
    const x = trips.get(id);
    return x && x.email === low(email) && x.conn === conn ? x : null;
  }
  /** The file that this job of this computer's may fetch, the first time: { d, signal }, or null. */
  function gives(row, job) {
    const got = clients.handed(row, job, 'hand'),
      x = got && trips.get(got.file);
    return x?.d && x.computer.id === row.id && ready(x.email).some((c) => c.id === row.id)
      ? { d: x.d, signal: got.signal }
      : null;
  }
  /** Whether this job is one of these. */
  const has = (row, job) => !!clients.keeping(row, job, 'hand');
  return { computers, ready, set, busy, send, trip, gives, has };
}
