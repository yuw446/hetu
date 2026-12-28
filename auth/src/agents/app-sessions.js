// How long Fran's yes to changes in a connected app lasts, and what stands in for that yes: YOLO mode, or an app set to go ahead without asking (skips, kept
// with the app in app-store.js). The rest is in memory, in the process that holds
// the sign-ins (app-apart.js), so a restart ends it. app-gate.js asks here (holds) and nowhere else.
//
// - A session is one agent's connection and one app: Hetu can't see chats, so it's the same for all chats of that connection. It ends IDLE after its
//   last use there, LONGEST after the yes, and with every step that takes something away: End, pause, Stop everything, switching off, signing out.
// - In an app Hetu knows it covers the tools that change things, as they were at the yes. In any other app only the one tool Fran was shown.
// - When the agent reads in an app where strangers may write (every app Hetu doesn't know, and Gmail), its sessions in all other apps end, and for a day neither
//   YOLO mode nor an app's own setting stands in for a yes there. After a web page in a Browser card (page-reads.js) that goes for every app.
// - More than HOUR changes in an hour, and it asks again. A new yes for a session starts that count again. In an app Hetu doesn't know that is set to go
//   ahead, looking counts too.
// - YOLO mode covers the apps that were connected when it was switched on, and not one that was signed in to again since.
export const TIMES = { idle: 30 * 60_000, longest: 8 * 3600_000, yolo: 8 * 3600_000, strange: 24 * 3600_000 };
export const RATE = { hour: 60, minute: 10 };

export function makeSessions({ db, now = Date.now }) {
  db.exec(
    'CREATE TABLE IF NOT EXISTS desk_app_strange (conn TEXT NOT NULL, app TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (conn, app))',
  );
  const q = {
    saw: db.prepare('INSERT OR REPLACE INTO desk_app_strange (conn, app, at) VALUES (?, ?, ?)'),
    seen: db.prepare('SELECT app FROM desk_app_strange WHERE conn = ? AND app <> ? AND at > ? LIMIT 1'),
    old: db.prepare('DELETE FROM desk_app_strange WHERE at <= ?'),
  };
  const all = new Map(), // what a session is for → it
    times = new Map(), // connection → what counted in the last hour: { at, changes }
    yolo = new Map(); // email → { until, apps }
  const keyOf = (s) => JSON.stringify([s.email, s.conn, s.app, s.tool]),
    until = (s) => Math.min(s.used + TIMES.idle, s.since + TIMES.longest);

  function sweep() {
    for (const [k, s] of all) if (until(s) <= now()) all.delete(k);
    for (const [e, y] of yolo) if (y.until <= now()) yolo.delete(e);
  }
  const lately = (conn, ms) => (times.get(conn) ?? []).filter((t) => t.at > now() - ms);

  /** Fran said yes for a session. stamps: tool → its stamp, for all it covers. tool: the one tool, in an app Hetu doesn't know. */
  function open({ email, conn, app, name, tool = '', stamps }) {
    const s = { email, conn, app, name, tool, stamps, since: now(), used: now(), n: 0 };
    all.set(keyOf(s), s);
    times.delete(conn);
  }
  const find = ({ email, conn, app, tool }) =>
    all.get(keyOf({ email, conn, app, tool: '' })) ?? all.get(keyOf({ email, conn, app, tool }));
  /** What lets this through without a question: 'session', 'skip', 'yolo' or ''. counts: it's one of those an hour has only so many of. skips: that app is set to go ahead. */
  function holds({ email, conn, app, tool, stamp, counts, skips = false }) {
    sweep();
    if (counts && lately(conn, 3600_000).length >= RATE.hour) return '';
    if (find({ email, conn, app, tool })?.stamps.get(tool) === stamp) return 'session';
    const by = skips ? 'skip' : yolo.get(email)?.apps.has(app) ? 'yolo' : '';
    return by && !q.seen.get(conn, app, now() - TIMES.strange) ? by : '';
  }
  /** Too many at once, whatever lets them through. */
  const fast = (conn) => lately(conn, 60_000).filter((t) => t.changes).length >= RATE.minute;
  /** It's being used. changes: it changes something there. counts: as in holds. */
  function used({ email, conn, app, tool, changes, counts = changes }) {
    const s = find({ email, conn, app, tool });
    if (s) {
      s.used = now();
      if (changes) s.n++;
    }
    if (counts) times.set(conn, [...lately(conn, 3600_000), { at: now(), changes }]);
  }
  /** That connection read what may be a stranger's words: in that app, or '' for a web page. */
  function strange(conn, app) {
    q.saw.run(conn, app, now());
    q.old.run(now() - TIMES.strange);
    end((s) => s.conn === conn && s.app !== app);
  }
  /** Ends those the test picks. */
  function end(test) {
    for (const [k, s] of all) if (test(s)) all.delete(k);
  }
  /** One tool isn't covered any more. */
  function without(app, tool) {
    for (const [k, s] of all)
      if (s.app === app) {
        s.stamps.delete(tool);
        if (!s.stamps.size) all.delete(k);
      }
  }
  /** An app was disconnected or signed in to again. */
  function parted(app) {
    end((s) => s.app === app);
    for (const y of yolo.values()) y.apps.delete(app);
  }
  function setYolo(email, on, apps = []) {
    if (on) yolo.set(email, { until: now() + TIMES.yolo, apps: new Set(apps) });
    else yolo.delete(email);
  }
  /** Everything ends, as when Hetu starts. */
  function clear() {
    all.clear();
    yolo.clear();
  }
  /** What the desk shows. */
  function state() {
    sweep();
    return {
      sessions: [...all.values()].map((s) => ({
        email: s.email,
        conn: s.conn,
        app: s.app,
        name: s.name,
        tool: s.tool,
        since: s.since,
        until: until(s),
        n: s.n,
      })),
      yolo: [...yolo].map(([email, y]) => ({ email, until: y.until })),
    };
  }
  return { open, holds, fast, used, strange, end, without, parted, setYolo, clear, state };
}
