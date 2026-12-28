// What Hetu keeps of the connected apps (app-links.js): each app, its tools as Fran saw them, which agents may use it, and when one last read from it.
//
// A sign-in or a key is sealed (AES-256-GCM) with the secret of the API keys (people/keys.js), together with whose it is, which app and which
// address it's for, so a row that was moved or changed can't be opened. Hetu's own nightly backup leaves that secret out.
import crypto from 'node:crypto';

export function makeAppStore({ db, secret }) {
  db.exec(`CREATE TABLE IF NOT EXISTS desk_apps (id TEXT PRIMARY KEY, email TEXT NOT NULL, kind TEXT NOT NULL, name TEXT NOT NULL, url TEXT NOT NULL, how TEXT NOT NULL,
      header TEXT NOT NULL, place TEXT NOT NULL, state TEXT NOT NULL, box BLOB, at INTEGER NOT NULL, used INTEGER NOT NULL, looked INTEGER NOT NULL DEFAULT 0, lost INTEGER NOT NULL DEFAULT 0);
    CREATE TABLE IF NOT EXISTS desk_app_tools (app TEXT NOT NULL, tool TEXT NOT NULL, stamp TEXT NOT NULL, shape TEXT NOT NULL, state TEXT NOT NULL DEFAULT 'off', free INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (app, tool));
    CREATE TABLE IF NOT EXISTS desk_app_lets (app TEXT NOT NULL, conn TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (app, conn));
    CREATE TABLE IF NOT EXISTS desk_app_clients (issuer TEXT PRIMARY KEY, box BLOB NOT NULL);`);
  // reads: the sign-in can only read. skips: since when its agents go ahead there without asking, or 0. changes: since when that agent may change things there too, or 0.
  // used: when that agent last used the app, or 0.
  for (const [table, column] of [
    ['desk_apps', 'reads'],
    ['desk_apps', 'skips'],
    ['desk_app_lets', 'changes'],
    ['desk_app_lets', 'used'],
  ])
    if (!db.prepare('SELECT 1 FROM pragma_table_info(?) WHERE name = ?').get(table, column))
      db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} INTEGER NOT NULL DEFAULT 0`);
  const q = {
    all: db.prepare('SELECT * FROM desk_apps WHERE email = ? ORDER BY at, id'),
    one: db.prepare('SELECT * FROM desk_apps WHERE id = ?'),
    add: db.prepare(
      "INSERT INTO desk_apps (id, email, kind, name, url, how, header, place, state, box, at, used) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'on', ?, ?, ?)",
    ),
    box: db.prepare("UPDATE desk_apps SET box = ?, state = 'on' WHERE id = ?"),
    reads: db.prepare('UPDATE desk_apps SET reads = ? WHERE id = ?'),
    skips: db.prepare('UPDATE desk_apps SET skips = ? WHERE id = ?'),
    skipping: db.prepare("SELECT * FROM desk_apps WHERE skips > 0 AND state = 'on' ORDER BY at, id"),
    over: db.prepare("UPDATE desk_apps SET box = NULL, state = 'over' WHERE id = ?"),
    used: db.prepare('UPDATE desk_apps SET used = ? WHERE id = ?'),
    looked: db.prepare('UPDATE desk_apps SET looked = ?, lost = ? WHERE id = ?'),
    idle: db.prepare('SELECT * FROM desk_apps WHERE used < ?'),
    drop: ['desk_apps WHERE id', 'desk_app_tools WHERE app', 'desk_app_lets WHERE app'].map((t) =>
      db.prepare(`DELETE FROM ${t} = ?`),
    ),
    tools: db.prepare('SELECT * FROM desk_app_tools WHERE app = ? ORDER BY rowid'),
    tool: db.prepare(
      'INSERT INTO desk_app_tools (app, tool, stamp, shape, state, free) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT (app, tool) DO UPDATE SET stamp = excluded.stamp, shape = excluded.shape, state = excluded.state, free = excluded.free',
    ),
    untool: db.prepare('DELETE FROM desk_app_tools WHERE app = ? AND tool = ?'),
    lets: db.prepare('SELECT conn, at, changes FROM desk_app_lets WHERE app = ?'),
    let: db.prepare('INSERT OR IGNORE INTO desk_app_lets (app, conn, at) VALUES (?, ?, ?)'),
    changers: db.prepare('SELECT conn FROM desk_app_lets WHERE app = ? AND changes > 0'),
    change: db.prepare('UPDATE desk_app_lets SET changes = ? WHERE app = ? AND conn = ?'),
    useLet: db.prepare('UPDATE desk_app_lets SET used = ? WHERE app = ? AND conn = ?'),
    idleLets: db.prepare(
      'SELECT a.email, l.app, l.conn FROM desk_app_lets l JOIN desk_apps a ON a.id = l.app WHERE max(l.at, l.used, l.changes) < ?',
    ),
    unlet: db.prepare('DELETE FROM desk_app_lets WHERE app = ? AND conn = ?'),
    client: db.prepare('SELECT box FROM desk_app_clients WHERE issuer = ?'),
    putClient: db.prepare('INSERT OR REPLACE INTO desk_app_clients (issuer, box) VALUES (?, ?)'),
  };
  function seal(bound, v) {
    const iv = crypto.randomBytes(12),
      c = crypto.createCipheriv('aes-256-gcm', secret, iv);
    c.setAAD(Buffer.from(JSON.stringify(bound)));
    const body = Buffer.concat([c.update(JSON.stringify(v), 'utf8'), c.final()]);
    return Buffer.concat([iv, c.getAuthTag(), body]);
  }
  function open(bound, box) {
    try {
      const b = Buffer.from(box),
        d = crypto.createDecipheriv('aes-256-gcm', secret, b.subarray(0, 12), { authTagLength: 16 });
      d.setAAD(Buffer.from(JSON.stringify(bound)));
      d.setAuthTag(b.subarray(12, 28));
      return JSON.parse(Buffer.concat([d.update(b.subarray(28)), d.final()]).toString('utf8'));
    } catch {
      return null;
    }
  }
  const bound = (r) => ['app', r.id, r.email, r.kind, r.url, r.how, r.header];
  return {
    seal,
    open,
    apps: (email) => q.all.all(email),
    app: (id) => q.one.get(id) ?? null,
    add(r, held, at) {
      q.add.run(
        r.id,
        r.email,
        r.kind,
        r.name,
        r.url,
        r.how,
        r.header,
        r.place,
        held ? seal(bound(r), held) : null,
        at,
        at,
      );
    },
    /** What an app is called with: { access, … } of a sign-in or { key }, or null when it's gone or can't be opened. */
    held(id) {
      const r = q.one.get(id);
      return r?.box ? open(bound(r), r.box) : null;
    },
    /** Answers whether the app was still there. */
    hold(id, held) {
      const r = q.one.get(id);
      return !!r && !!r.box && q.box.run(seal(bound(r), held), id).changes === 1;
    },
    /** Signed in again. */
    renew(id, held) {
      const r = q.one.get(id);
      return !!r && q.box.run(seal(bound(r), held), id).changes === 1;
    },
    reads: (id, only) => void q.reads.run(only ? 1 : 0, id),
    skips: (id, at) => void q.skips.run(at, id),
    /** Every app whose agents go ahead without asking, of everyone. */
    skipping: () => q.skipping.all(),
    over: (id) => void q.over.run(id),
    /** conn: the agent that used it, or none for a card that shows a page. */
    used(id, at, conn = '') {
      q.used.run(at, id);
      if (conn) q.useLet.run(at, id, conn);
    },
    looked: (id, at, lost) => void q.looked.run(at, lost, id),
    idle: (before) => q.idle.all(before),
    drop: (id) => q.drop.forEach((d) => d.run(id)),
    /** state: 'on', 'off', or 'changed' for one that's off because the app changed it. */
    tools: (id) => q.tools.all(id).map((t) => ({ ...t, shape: JSON.parse(t.shape), free: !!t.free })),
    tool: (id, name, stamp, shape, state, free) =>
      void q.tool.run(id, name, stamp, JSON.stringify(shape), state, free ? 1 : 0),
    /** Several steps, or none of them. */
    together(go) {
      db.exec('SAVEPOINT apps');
      try {
        go();
      } catch (err) {
        db.exec('ROLLBACK TO apps');
        throw err;
      } finally {
        db.exec('RELEASE apps');
      }
    },
    untool: (id, name) => void q.untool.run(id, name),
    lets: (id) => q.lets.all(id).map((r) => r.conn),
    /** The same, each with since when, and since when it may change things there too, or 0. */
    letsAt: (id) => q.lets.all(id).map((r) => ({ ...r })),
    /** Those that may change things there too. */
    changers: (id) => q.changers.all(id).map((r) => r.conn),
    change: (id, conn, at) => void q.change.run(at, id, conn),
    let: (id, conn, at) => void q.let.run(id, conn, at),
    idleLets: (before) => q.idleLets.all(before),
    unlet: (id, conn) => void q.unlet.run(id, conn),
    clients: {
      get(issuer) {
        const r = q.client.get(issuer);
        return r ? open(['client', issuer], r.box) : null;
      },
      put: (issuer, client) => void q.putClient.run(issuer, seal(['client', issuer], client)),
    },
  };
}
