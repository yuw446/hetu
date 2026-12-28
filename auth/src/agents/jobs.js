// Which piece of work each change to a custom card's code came from, so that everything one of them did can be found again. A job is what an agent
// does in one turn on a card (working.js), or, for a Work chat of ours (agent.js), what follows from one message of the owner's.
//
// It's a note beside a version, and no log: who did what and when is the trail's (../system/trail.js). A change that waits for the owner has its note
// under the change's own id, and gets its version once it's used. Undoing one is in undoing.js. Nothing here is told to an agent.
const MOST = 200; // for one card: far more than the versions that are kept

export function makeJobs({ db, now = Date.now }) {
  db.exec(`CREATE TABLE IF NOT EXISTS desk_jobs (email TEXT NOT NULL, made TEXT NOT NULL, change TEXT NOT NULL, job TEXT NOT NULL, conn TEXT NOT NULL, version INTEGER NOT NULL DEFAULT 0, at INTEGER NOT NULL,
      PRIMARY KEY (email, made, change));
    CREATE INDEX IF NOT EXISTS desk_jobs_job ON desk_jobs (email, job);`);
  const q = {
    put: db.prepare(
      'INSERT OR REPLACE INTO desk_jobs (email, made, change, job, conn, version, at) VALUES (?, ?, ?, ?, ?, ?, ?)',
    ),
    used: db.prepare(
      'UPDATE desk_jobs SET version = ?, at = ? WHERE email = ? AND made = ? AND change = ? AND version = 0',
    ),
    waiting: db.prepare('DELETE FROM desk_jobs WHERE email = ? AND made = ? AND version = 0'),
    old: db.prepare(
      'DELETE FROM desk_jobs WHERE email = ? AND made = ? AND rowid NOT IN (SELECT rowid FROM desk_jobs WHERE email = ? AND made = ? ORDER BY at DESC, rowid DESC LIMIT ?)',
    ),
    of: db.prepare(
      'SELECT made, version, conn, at FROM desk_jobs WHERE email = ? AND job = ? AND version > 0 ORDER BY at, rowid',
    ),
    last: db.prepare(
      'SELECT job, conn, MAX(at) AS at FROM desk_jobs WHERE email = ? AND version > 0 AND at > ? GROUP BY job ORDER BY MAX(at) DESC, MAX(rowid) DESC LIMIT ?',
    ),
    things: db.prepare('SELECT DISTINCT email, made FROM desk_jobs'),
    drop: db.prepare('DELETE FROM desk_jobs WHERE email = ? AND made = ?'),
  };
  const lower = (email) => String(email).toLowerCase();
  const put = (e, made, change, job, conn, version) => {
    q.put.run(e, made, change, job, conn, version, now());
    q.old.run(e, made, e, made, MOST);
  };
  /** A new version came from this job. */
  const saved = (email, { made, job, conn, version }) => put(lower(email), made, `v${version}`, job, conn, version);
  /** A change waits for the owner. A card has one at a time, so it takes the place of the one before. */
  function waits(email, { made, job, conn, change }) {
    q.waiting.run(lower(email), made);
    put(lower(email), made, change, job, conn, 0);
  }
  /** The owner used changes, or saved code with some of them in. from: what the saved code was made of, versions by number and changes by id. */
  function used(email, made, from, version) {
    for (const change of from) if (typeof change === 'string') q.used.run(version, now(), lower(email), made, change);
  }
  const left = (email, made) => void q.waiting.run(lower(email), made);
  /** The versions that came from a job: [{ made, version, conn, at }], the first one first. */
  const of = (email, job) => q.of.all(lower(email), job);
  /** The last ones since then: [{ job, conn, at }], the newest first. */
  const last = (email, since, most) => q.last.all(lower(email), since, most);
  /** Notes on cards that are gone for good go too. stays(email): the ids there still are. */
  async function clean(stays) {
    const there = new Map();
    for (const { email, made } of q.things.all()) {
      if (!there.has(email)) there.set(email, await stays(email));
      if (!there.get(email).has(made)) q.drop.run(email, made);
    }
  }
  return { saved, waits, used, left, of, last, clean };
}
