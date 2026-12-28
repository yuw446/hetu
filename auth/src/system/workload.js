// How busy each computer paired with Hetu is (clients.js): what it does now, what waits behind that, and how long the last ones took.
//
// A computer does one thing at a time and in the order it came, so the first in its line is the one it works on. Everything here is
// told from Hetu's side: what it handed over and when the end came back. It holds ids, names of models and times, never what was asked.
// The lists are only in memory, like those of the connected AIs (live.js), and a restart forgets them. What's kept is how long each
// model's last few took, as bare numbers, so that a wait can be told after a restart too.
const DAY = 24 * 3600_000,
  KEEP = 500,
  SHOWN = 8,
  PACE = 9;
/** With fewer than this, how long it usually takes isn't known, and nothing is said about it. */
export const ENOUGH = 3;

const middle = (all) => {
  const s = [...all].sort((a, b) => a - b),
    m = s.length >> 1;
  return s.length % 2 ? s[m] : Math.round((s[m - 1] + s[m]) / 2);
};

export function makeWorkload({ db, now = Date.now }) {
  db.exec(
    'CREATE TABLE IF NOT EXISTS desk_computer_pace (computer TEXT NOT NULL, engine TEXT NOT NULL, model TEXT NOT NULL, took TEXT NOT NULL, PRIMARY KEY (computer, engine, model)) WITHOUT ROWID',
  );
  const q = {
    pace: db.prepare('SELECT took FROM desk_computer_pace WHERE computer = ? AND engine = ? AND model = ?'),
    keep: db.prepare(
      'INSERT INTO desk_computer_pace (computer, engine, model, took) VALUES (?, ?, ?, ?) ON CONFLICT DO UPDATE SET took = excluded.took',
    ),
    drop: db.prepare('DELETE FROM desk_computer_pace WHERE computer = ?'),
  };
  const started = now(),
    lines = new Map(),
    over = new Map(); // computer → its line, first the one it works on; and those that ended, newest first
  const paceOf = (computer, { engine, model }) => {
    try {
      return JSON.parse(q.pace.get(computer, engine, model)?.took || '[]');
    } catch {
      return [];
    }
  };
  const usual = (computer, x) => {
    const all = paceOf(computer, x);
    return all.length < ENOUGH ? null : middle(all);
  };

  /** x: { id, card, engine, model, name }. name: the model's, as that computer gave it. */
  function add(computer, x) {
    const line = lines.get(computer) || [],
      t = now();
    line.push({ ...x, asked: t, began: line.length ? null : t });
    lines.set(computer, line);
  }
  /** What its computer said of one: 'got' it, or its model has 'begun' to answer, if only in thought. Answers whether that's new. */
  function note(computer, id, what) {
    const x = lines.get(computer)?.find((y) => y.id === id);
    if (!x || x[what]) return false;
    return (x[what] = true);
  }
  /** went: 'done', 'failed' or 'stopped'. The next in line begins. */
  function end(computer, id, went) {
    const line = lines.get(computer) || [],
      i = line.findIndex((x) => x.id === id);
    if (i < 0) return;
    const [x] = line.splice(i, 1),
      t = now();
    if (!line.length) lines.delete(computer);
    else line[0].began ??= t;
    if (went === 'done' && x.began !== null)
      q.keep.run(computer, x.engine, x.model, JSON.stringify([t - x.began, ...paceOf(computer, x)].slice(0, PACE)));
    over.set(
      computer,
      [{ ...x, ended: t, went }, ...(over.get(computer) || [])].filter((o) => t - o.ended < DAY).slice(0, KEEP),
    );
  }
  /**
   * { line: [{ id, card, engine, name, asked, began, usual, got?, begun? }], recent: [{ card, engine, name, asked, began, ended, went }], day: { done, failed, worked, from? } }.
   * began: null for one that still waits. usual: how many ms such a one takes, or null when too few are known. day: the last 24 hours, or
   * since from.
   */
  function of(computer) {
    const t = now(),
      all = (over.get(computer) || []).filter((o) => t - o.ended < DAY);
    return {
      line: (lines.get(computer) || []).map(({ model, ...x }) => ({ ...x, usual: usual(computer, { ...x, model }) })),
      recent: all.slice(0, SHOWN).map(({ id, model, ...x }) => x),
      day: {
        done: all.filter((o) => o.went === 'done').length,
        failed: all.filter((o) => o.went === 'failed').length,
        worked: all.reduce((n, o) => n + (o.began === null ? 0 : o.ended - o.began), 0),
        ...(t - started < DAY ? { from: started } : {}),
      },
    };
  }
  /** Which computer has this in its line, or ''. */
  const where = (id) => [...lines].find(([, line]) => line.some((x) => x.id === id))?.[0] || '';
  const forget = (computer) => {
    over.delete(computer);
    q.drop.run(computer);
  };
  return { add, note, end, of, where, forget };
}
