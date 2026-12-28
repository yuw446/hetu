// What agents changed in connected apps in the last day, for Fran's page alone: no agent's tool reads it, and it's in no log. The words are sealed like the
// sign-ins (app-store.js), at most FIELD characters of each field, and go after KEPT or when the app is disconnected.
import crypto from 'node:crypto';
import { shown } from './app-net.js';

export const KEPT = 24 * 3600_000,
  FIELD = 2000;
const MOST = 200;
const cut = (v) => {
  const s = shown(typeof v === 'string' ? v : JSON.stringify(v));
  return s.length > FIELD ? `${s.slice(0, FIELD - 1)}…` : s;
};
/** Every field of an input as Fran reads it, whole: [[name, value]]. */
export const linesOf = (input) =>
  Object.entries(input).map(([k, v]) => [shown(k), shown(typeof v === 'string' ? v : JSON.stringify(v, null, 1))]);

export function makeChanges({ db, seal, open, now = Date.now }) {
  db.exec(
    `CREATE TABLE IF NOT EXISTS desk_app_changes (id TEXT PRIMARY KEY, email TEXT NOT NULL, conn TEXT NOT NULL, app TEXT NOT NULL, name TEXT NOT NULL,
      tool TEXT NOT NULL, by_ TEXT NOT NULL, state TEXT NOT NULL, at INTEGER NOT NULL, box BLOB NOT NULL)`,
  );
  const q = {
    add: db.prepare("INSERT INTO desk_app_changes VALUES (?, ?, ?, ?, ?, ?, ?, 'running', ?, ?)"),
    state: db.prepare('UPDATE desk_app_changes SET state = ? WHERE id = ?'),
    list: db.prepare(
      `SELECT * FROM desk_app_changes WHERE email = ? AND conn = ? AND at > ? ORDER BY at DESC, rowid DESC LIMIT ${MOST}`,
    ),
    old: db.prepare('DELETE FROM desk_app_changes WHERE at <= ?'),
    drop: db.prepare('DELETE FROM desk_app_changes WHERE app = ?'),
  };
  const bound = (id, email, app) => ['change', id, email, app];
  /** One is about to be sent. was: what stood there before, when the app gave it. Answers its id. */
  function add({ email, conn, app, name, tool, by, input, was = '' }) {
    const id = crypto.randomBytes(8).toString('hex'),
      words = { input: Object.entries(input).map(([k, v]) => [cut(k), cut(v)]), ...(was ? { was: cut(was) } : {}) };
    q.add.run(id, email, conn, app, name, tool, by, now(), seal(bound(id, email, app), words));
    return id;
  }
  /** state: 'done', 'failed', or 'unknown' when the answer was lost. */
  const ended = (id, state) => void q.state.run(state, id);
  const tidy = () => void q.old.run(now() - KEPT);
  function list(email, conn) {
    tidy();
    return q.list.all(email, conn, now() - KEPT).map((r) => ({
      id: r.id,
      app: r.name,
      tool: r.tool,
      by: r.by_,
      state: r.state,
      at: r.at,
      ...(open(bound(r.id, r.email, r.app), r.box) ?? { input: [] }),
    }));
  }
  return { add, ended, list, tidy, drop: (app) => void q.drop.run(app) };
}
