// Which connected AIs may fetch files from Fran's boards and notes (file_get, given-files.js). Reading what's on a card is one thing, and carrying whole files away
// another: so the first time an AI asks, Hetu asks Fran once, with a fresh check, and not again for each file.
//
// - A yes is for one connection, and counts until it's taken back (What's allowed, allowed.js) or the connection ends. A pause only holds it up.
// - Hetu writes the question. No tool answers it.
const HOUR = 3600_000;

/** kind: asks.kind, which looks at whether an AI is paused. there, told, trail: as in more.js. */
export function makeFetchers({ db, kind, there = () => true, told = () => {}, trail, now = Date.now }) {
  db.exec(`CREATE TABLE IF NOT EXISTS desk_fetchers (email TEXT NOT NULL, conn TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (email, conn));
    CREATE TABLE IF NOT EXISTS desk_files_given (email TEXT NOT NULL, at INTEGER NOT NULL, size INTEGER NOT NULL)`);
  const q = {
      all: db.prepare('SELECT conn, at FROM desk_fetchers WHERE email = ? ORDER BY at'),
      add: db.prepare('INSERT OR REPLACE INTO desk_fetchers (email, conn, at) VALUES (?, ?, ?)'),
      drop: db.prepare('DELETE FROM desk_fetchers WHERE email = ? AND conn = ?'),
      lately: db.prepare(
        'SELECT count(*) AS n, coalesce(sum(size), 0) AS bytes FROM desk_files_given WHERE email = ? AND at > ?',
      ),
      took: db.prepare('INSERT INTO desk_files_given (email, at, size) VALUES (?, ?, ?)'),
      old: db.prepare('DELETE FROM desk_files_given WHERE at <= ?'),
    },
    low = (email) => String(email).toLowerCase();
  const asked = kind({
    name: 'files',
    table: 'desk_fetchers_asked',
    words: () => ({
      stamp: 'files',
      asks: 'Let this AI fetch files from your boards and notes?',
      does: 'It gets whole files, such as a PDF, a video or a Blender file, and can pass them on. Not from private cards and notes. You’re asked once, and can take it back in What’s allowed.',
      yes: 'Let it',
    }),
    waits: 24 * HOUR,
    lasts: HOUR,
    noFor: HOUR,
    most: 5,
    each: 1,
    anHour: 5,
    signOut: 'ends',
    atOnce(want, email) {
      q.add.run(low(email), want.conn, now());
      return { status: 200, said: 'It may fetch files now. Tell it to try again.' };
    },
  });
  /** Those that may, as they are now. One whose connection ended is gone for good. */
  function list(email) {
    const e = low(email);
    return q.all.all(e).filter((r) => {
      if (there(e, r.conn)) return true;
      q.drop.run(e, r.conn);
      return false;
    });
  }
  const may = (email, conn) => asked.here(low(email), conn) && list(email).some((r) => r.conn === conn);
  /** Asks Fran, or says why that can't be. Answers what to tell the agent. */
  function ask(email, conn) {
    const no = (message) => ({ status: 400, message });
    if (!asked.here(low(email), conn))
      return no('Files are only given to an AI that’s connected to Hetu by itself, so that Fran can say yes to it.');
    const r = asked.ask(email, conn, { conn });
    if (r.no === 'said no')
      return no('Fran said no to giving you files, less than an hour ago. Don’t ask again unless Fran brings it up.');
    if (r.no) return no('Too many questions wait for Fran already. Ask Fran to answer those on the desk first.');
    return {
      status: 200,
      waiting: true,
      message:
        'No file was given yet. Hetu asked Fran whether you may fetch files, once for all of them. Fran answers on the desk, from the gold AI icon at the top right. No tool can answer for Fran. Tell Fran that it waits there, and make the same call again once Fran says it’s allowed.',
    };
  }
  function takeBack(email, conn) {
    const e = low(email);
    if (q.drop.run(e, conn).changes) trail?.tell({ do: 'files-ended', who: e, conn, why: 'person' }, 'grant');
    told(e);
  }
  /** What all AIs together got in 24 hours: { n, bytes }. took: one more. */
  const lately = (email) => q.lately.get(low(email), now() - 24 * HOUR);
  function took(email, size) {
    q.old.run(now() - 24 * HOUR);
    q.took.run(low(email), now(), size);
  }
  return { list, may, ask, takeBack, lately, took };
}
