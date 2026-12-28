// Charts people write themselves (desk/custom/shapes.js), in use for the cards on their own boards: which code draws every chart, and which one goes by its name.
// A person puts one to use on its card, and it's that code, kept here as it was at the press. Taking the card's yes back, pausing the agent that wrote it, or
// deleting it ends that. The code runs only in the page made here, in a worker, and is given nothing but the numbers of one drawing.
import crypto from 'node:crypto';
import fs from 'node:fs';
import { componentIn, MAX_ANSWER } from '../../desk/custom/shapes.js';
import { FRAME_HEADERS } from './made.js';

export const MAX_IN_USE = 12;
const read = (at) => fs.readFileSync(new URL(at, import.meta.url), 'utf8'),
  text = (s) => JSON.stringify(s).replace(/</g, '\\u003c'),
  who = (email) => String(email).toLowerCase();
const PART = `const plainShapes = (() => {\n${read('../../desk/custom/shapes.js').replace(/^export /gm, '')}\nreturn plainShapes;\n})();\n${read('./draw-part.js')}`;
const PAGE = read('./draw-page.js')
  .replace("PART = ''", () => `PART = ${text(PART)}`)
  .replace('MAX = 0', `MAX = ${MAX_ANSWER}`);
export const DRAW_HEADERS = {
  ...FRAME_HEADERS,
  'Content-Security-Policy': FRAME_HEADERS['Content-Security-Policy']
    .replace("worker-src 'none'", 'worker-src blob:')
    .replace('sandbox allow-scripts allow-forms', 'sandbox allow-scripts'),
};
export const drawPage = (code) =>
  `<!doctype html><html lang="en"><head><meta charset="utf-8"><title></title><script>${PAGE.replace("CODE = ''", () => `CODE = ${text(code)}`)}</script></head><body></body></html>`;
const keyOf = (code) => crypto.createHash('sha256').update(PAGE).update('\0').update(code).digest('hex').slice(0, 16);

/** made: the custom cards (made.js). paused(email, conn): whether they paused that agent. */
export function makeComponents({ db, desk, made, paused = () => false, now = Date.now }) {
  // backs: how often the yes to this card's code had been taken back by then. conn: the agent that wrote it, if one did.
  db.exec(
    'CREATE TABLE IF NOT EXISTS desk_components (email TEXT NOT NULL, name TEXT NOT NULL, made TEXT NOT NULL, version INTEGER NOT NULL, own TEXT NOT NULL, code TEXT NOT NULL, key TEXT NOT NULL, backs INTEGER NOT NULL, conn TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (email, name))',
  );
  const q = {
    all: db.prepare("SELECT * FROM desk_components WHERE email = ? ORDER BY name <> 'chart', name"),
    put: db.prepare(
      'INSERT OR REPLACE INTO desk_components (email, name, made, version, own, code, key, backs, conn, at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    ),
    drop: db.prepare('DELETE FROM desk_components WHERE email = ? AND name = ?'),
    dropAll: db.prepare('DELETE FROM desk_components WHERE email = ?'),
  };
  /** Those that may run now, looked at each time. */
  function rows(email) {
    const e = who(email);
    return q.all.all(e).filter((r) => {
      const a = made.get(e, r.made),
        then = a && made.get(e, r.made, r.version);
      return a && !a.held && !then?.held && (a.backs || 0) === r.backs && !(r.conn && paused(e, r.conn));
    });
  }
  const list = (email) =>
    rows(email).map((r) => {
      const a = made.get(email, r.made);
      return {
        as: r.name,
        name: r.own,
        made: r.made,
        version: r.version,
        key: r.key,
        title: a.name,
        at: r.at,
        ...(a.given ? { given: true } : {}),
      };
    });
  /** The chart in this code, for its card's row: { name, key }, or null. */
  function chartIn(a) {
    const c = a && !a.held && a.kind === 'part' ? componentIn(a.code) : null;
    return c && { name: c.name, key: keyOf(c.code) };
  }
  /** Their press on the card: as is "chart", for every chart, or the chart's own name. key: of the code they had before them. */
  function use(email, { as, made: id, card, key } = {}) {
    const e = who(email),
      bad = (error, status = 400) => ({ status, error }),
      a = made.get(e, String(id ?? '')),
      c = a && a.kind === 'part' ? componentIn(a.code) : null;
    if (
      !desk
        .list(e)
        .some((b) => b.layout.panes.some((p) => p.id === String(card ?? '') && p.app === 'made' && p.made === a?.id))
    )
      return bad('That card isn’t on a board any more.', 404);
    if (a.held) return bad('Let the card run first.', 403);
    if (!c) return bad('That card has no chart of its own.');
    if (as !== 'chart' && as !== c.name) return bad('It can be used for every chart, or by its own name.');
    if (keyOf(c.code) !== key) return bad('Its code has changed since. Look at it again.', 409);
    const w = made.writer(e, a.id),
      conn = w?.conn || '';
    if (conn && paused(e, conn)) return bad('You paused the agent that wrote it.', 409);
    const good = rows(e),
      names = new Set(good.map((r) => r.name));
    if (!names.has(as) && good.length >= MAX_IN_USE)
      return bad(`${MAX_IN_USE} charts of your own is the most. Stop using one first.`);
    db.exec('BEGIN');
    try {
      for (const r of q.all.all(e)) if (!names.has(r.name)) q.drop.run(e, r.name);
      q.put.run(e, as, a.id, a.version, c.name, c.code, key, a.backs || 0, conn, now());
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
    return { status: 200, draws: list(e) };
  }
  /** Hetu's own again: for one name, or without one for all. */
  function stop(email, as) {
    if (as === undefined) q.dropAll.run(who(email));
    else q.drop.run(who(email), String(as));
    return { status: 200, draws: list(email) };
  }
  /** The page that runs one that's in use, or null. */
  const page = (email, key) => {
    const r = rows(email).find((x) => x.key === key);
    return r ? drawPage(r.code) : null;
  };
  /** What a page compares to hear that something else is in use. */
  const stamp = (email) =>
    rows(email)
      .map((r) => `${r.name} ${r.key}`)
      .join();
  return { list, stamp, chartIn, use, stop, page };
}
