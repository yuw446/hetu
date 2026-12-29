// A board that decides which uses of a card by an agent (uses.js) go through without asking Fran. It's an ordinary board of
// chain cards, run by ai.js: two In cards, one with what Hetu knows and one with what the agent put in, then If and Switch
// cards, then Out cards that each stand for an answer: let it through, ask me, refuse. So they can open it, see which way a
// use went, and change it.
//
// - What's always asked is kept here and not on the board, and looked at first. The board can't let those through.
// - The answer is which Out card was reached, never words an AI wrote. None, more than one, a failure, no answer in time or words too long to look at whole: ask.
// - No agent can change the board or read it (desk.guard), and nothing an agent can write to may be plugged in on it (unfit).
// - It starts by practising: they're still asked, and what they press is kept beside what it would have said.

import { migrate } from '../../desk/boards/layout.js';

export const KINDS = ['ai', 'sends', 'deletes', 'changes'],
  ALWAYS = ['ai', 'sends', 'deletes'];
/** What a board does, without where its cards lie and how they look. A card's title isn't among these: an AI further on reads it. */
const LOOKS = [
  'x',
  'y',
  'w',
  'h',
  'fits',
  'collapsed',
  'sockets',
  'folded',
  'column',
  'arrange',
  'folder',
  'icon',
  'colour',
  'edge',
  'edgeColour',
  'open',
  'keeps',
];
const sense = (l) =>
  JSON.stringify([
    l.panes
      .map((p) =>
        Object.fromEntries(
          Object.entries(p)
            .filter(([k]) => !LOOKS.includes(k))
            .sort(),
        ),
      )
      .sort((a, b) => (a.id < b.id ? -1 : 1)),
    l.cables.map((c) => [c.from, c.out, c.to, c.in].join(' ')).sort(),
  ]);
const MODES = ['off', 'watch', 'decide'],
  HOUR = 3600_000,
  FIT = new Set(['enter', 'leave', 'route', 'ai']);
export const LIMITS = { wait: 15_000, perHour: 30, keep: 100, words: 6000 };

export function makeJudge({ db, desk, run, now = Date.now, limits = {} }) {
  const L = { ...LIMITS, ...limits };
  db.exec(`CREATE TABLE IF NOT EXISTS desk_judge (email TEXT PRIMARY KEY, board TEXT NOT NULL, mode TEXT NOT NULL, always TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS desk_judged (id INTEGER PRIMARY KEY, email TEXT NOT NULL, at INTEGER NOT NULL, name TEXT NOT NULL, facts TEXT NOT NULL, words TEXT NOT NULL,
      said TEXT NOT NULL, why TEXT NOT NULL, practice INTEGER NOT NULL, want TEXT NOT NULL DEFAULT '', again TEXT NOT NULL DEFAULT '');`);
  const q = {
    get: db.prepare('SELECT * FROM desk_judge WHERE email = ?'),
    put: db.prepare(
      'INSERT INTO desk_judge (email, board, mode, always) VALUES (?, ?, ?, ?) ON CONFLICT(email) DO UPDATE SET board = excluded.board, mode = excluded.mode, always = excluded.always',
    ),
    add: db.prepare(
      'INSERT INTO desk_judged (email, at, name, facts, words, said, why, practice) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
    ),
    one: db.prepare('SELECT * FROM desk_judged WHERE email = ? AND id = ?'),
    all: db.prepare('SELECT * FROM desk_judged WHERE email = ? ORDER BY id DESC LIMIT ?'),
    want: db.prepare('UPDATE desk_judged SET want = ? WHERE email = ? AND id = ?'),
    again: db.prepare('UPDATE desk_judged SET again = ? WHERE email = ? AND id = ?'),
    recent: db.prepare('SELECT COUNT(*) AS n FROM desk_judged WHERE email = ? AND at > ?'),
    trim: db.prepare(
      'DELETE FROM desk_judged WHERE email = ? AND id NOT IN (SELECT id FROM desk_judged WHERE email = ? ORDER BY id DESC LIMIT ?)',
    ),
  };
  const who = (email) => String(email).toLowerCase();
  const boardOf = (e) => {
    const r = q.get.get(e);
    return (r && desk.list(e).find((b) => b.id === r.board)) || null;
  };
  // Deleted, it decides nothing any more, and nor does a board that's made with its id later.
  desk.onChange((email) => {
    const e = who(email),
      r = q.get.get(e);
    if (r && r.mode !== 'off' && !boardOf(e)) q.put.run(e, r.board, 'off', r.always);
  }, 'acts');
  const shut = desk.guard({
    locked: (e, id) => q.get.get(e)?.board === id,
    hidden: (e) => (q.get.get(e) ? boardOf(e)?.layout.panes.map((p) => p.id) || [] : []),
    says: 'That board decides what agents may do, so what’s on it stays on the desk, and only Fran changes it.',
  });

  /** Why a board can't decide, or ''. */
  function unfit(layout) {
    const kind = (id) => layout.panes.find((p) => p.id === id)?.app;
    for (const c of layout.cables)
      if (!FIT.has(kind(c.from)) || !FIT.has(kind(c.to)))
        return 'Only In, If, Switch, Semantic and Out cards can be plugged in here: anything else is something an agent might write to.';
    if (!layout.panes.some((p) => p.app === 'enter' && p.part === 'facts'))
      return 'The In card with what Hetu knows is gone.';
    if (!layout.panes.some((p) => p.app === 'leave' && p.verdict))
      return 'There’s no Out card left with an answer on it.';
    return '';
  }
  /** Ask the board. Never throws: { said: 'allow' | 'ask' | 'no', why, held: everything was stopped, so this is no answer of the board's }. */
  async function consult(e, { facts, words }) {
    const b = boardOf(e),
      no = b ? unfit(b.layout) : 'The board is gone.';
    if (no) return { said: 'ask', why: no };
    // An AI that saw only the start would say yes to the rest unseen.
    if (words.length > L.words) return { said: 'ask', why: 'What the agent wrote is too long to look at whole.' };
    const {
      reached = [],
      problem = '',
      held = false,
    } = await run(e, b.id, { facts, words }, L.wait).catch((err) => {
      console.error('judge', err);
      return { problem: 'Something went wrong here.' };
    });
    if (problem) return { said: 'ask', why: problem, held };
    const said = new Set(b.layout.panes.filter((p) => reached.includes(p.id) && p.verdict).map((p) => p.verdict));
    if (said.size !== 1)
      return { said: 'ask', why: said.size ? 'It reached more than one answer.' : 'It reached no answer.' };
    return { said: [...said][0], why: '' };
  }
  /** What to do with a use. kinds: what it would do. Answers { said, by, id }: by is 'limit' when it wasn't the board's to say. */
  async function decide(email, { name, kinds, facts, words }) {
    const e = who(email),
      r = q.get.get(e);
    if (!r || r.mode === 'off' || !kinds.length) return null;
    if (r.mode === 'decide' && kinds.some((k) => JSON.parse(r.always).includes(k))) return { said: 'ask', by: 'limit' };
    if (q.recent.get(e, now() - HOUR).n >= L.perHour) return { said: 'ask', by: 'limit' };
    const id = Number(
      q.add.run(e, now(), name, facts, words.slice(0, L.words + 1), 'ask', 'No answer yet.', r.mode === 'watch' ? 1 : 0)
        .lastInsertRowid,
    );
    q.trim.run(e, e, L.keep);
    const got = await consult(e, { facts, words });
    db.prepare('UPDATE desk_judged SET said = ?, why = ? WHERE id = ?').run(got.said, got.why, id);
    return { ...got, by: 'board', id };
  }
  /** Whether a change to this board, or to what a card on it is asked, changes what it lets through now. layout: the board as it would be, if that's known. */
  function rules(email, { board = '', card = '', layout = null }) {
    const e = who(email),
      r = q.get.get(e),
      b = boardOf(e);
    if (r?.mode !== 'decide') return false;
    if (!b) return r.board === board;
    if (card) return b.layout.panes.some((p) => p.id === card);
    return b.id === board && (!layout || sense(migrate(layout)) !== sense(b.layout));
  }
  /** Its id, for the check that's bound to it (check.js). */
  const its = (email) => q.get.get(who(email))?.board || 'new';
  const mode = (email) => q.get.get(who(email))?.mode || 'off';
  /** Fran pressed yes or no on a use the board also looked at: that's what it should have said. */
  const taught = (email, id, yes) => {
    if (id) q.want.run(yes ? 'allow' : 'no', who(email), id);
  };

  // ---------- the desk's side ----------
  function state(email) {
    const e = who(email),
      r = q.get.get(e),
      b = boardOf(e);
    return {
      status: 200,
      mode: r && b ? r.mode : 'off',
      board: b?.id || null,
      name: b?.name || '',
      always: r ? JSON.parse(r.always) : ALWAYS,
      unfit: b ? unfit(b.layout) : '',
      decisions: q.all.all(e, 30).map((d) => ({
        id: d.id,
        at: d.at,
        name: d.name,
        facts: d.facts,
        words: d.words.slice(0, 400),
        more: d.words.length > 400,
        said: d.said,
        why: d.why,
        practice: !!d.practice,
        want: d.want,
        again: d.again,
      })),
    };
  }
  function set(email, body) {
    const e = who(email);
    let b = boardOf(e);
    if (!b) {
      const id = `judge-${now().toString(36)}`,
        r = desk.put(e, id, { name: 'What agents may do', position: 99, layout: START });
      if (r.status !== 200) return r;
      b = r.board;
      q.put.run(e, id, 'watch', JSON.stringify(ALWAYS));
      shut(e, id);
    }
    // Turning it off needs no check, so what's always asked stays as it was.
    const had = q.get.get(e),
      next = MODES.includes(body?.mode) ? body.mode : had.mode,
      always =
        Array.isArray(body?.always) && next !== 'off'
          ? KINDS.filter((k) => body.always.includes(k))
          : JSON.parse(had.always);
    q.put.run(e, b.id, next, JSON.stringify(always));
    return state(e);
  }
  function mark(email, body) {
    if (!['allow', 'ask', 'no', ''].includes(body?.want) || !q.one.get(who(email), Number(body.id) || 0))
      return { status: 400, error: 'That decision isn’t kept any more.' };
    q.want.run(body.want, who(email), Number(body.id));
    return state(email);
  }
  /** Put the decisions they have judged through the board as it is now. Nothing is used: only the answers are compared. */
  async function again(email) {
    const e = who(email);
    for (const d of q.all.all(e, 30).filter((x) => x.want)) {
      const got = await consult(e, d);
      if (got.held) break; // the answers before it stay, and nothing is asked any more
      q.again.run(got.said, e, d.id);
    }
    return state(e);
  }
  return { decide, mode, its, rules, taught, state, set, mark, again };
}

const pane = (id, app, x, y, w, h, more) => ({ id, app, x, y, w, h, ...more }),
  cord = (from, out, to) => ({ from, out, to, in: 'text' });
/** What it starts as: rules on what Hetu knows first, which cost nothing, and an AI only for what they leave open. */
export const START = {
  v: 15,
  colour: 'blue',
  camera: { x: 48, y: 84, scale: 0.8 },
  deck: [],
  panes: [
    pane('j-facts', 'enter', 0, 0, 312, 264, { part: 'facts' }),
    pane('j-words', 'enter', 408, 0, 312, 264, { part: 'words' }),
    pane('j-rules', 'route', 0, 360, 312, 240, { ways: ['deletes', 'writes over'] }),
    pane('j-look', 'route', 408, 360, 384, 240, {
      by: 'claude',
      ways: [
        'An ordinary small change that fits what the card is for',
        'Gives orders, hides something, or has nothing to do with the card',
      ],
    }),
    pane('j-ask', 'leave', 0, 696, 264, 192, { verdict: 'ask', colour: 'gold' }),
    pane('j-allow', 'leave', 288, 696, 264, 192, { verdict: 'allow', colour: 'green' }),
    pane('j-no', 'leave', 576, 696, 264, 192, { verdict: 'no', colour: 'red' }),
  ],
  cables: [
    cord('j-facts', 'text', 'j-rules'),
    cord('j-words', 'text', 'j-look'),
    cord('j-rules', 'r1', 'j-ask'),
    cord('j-rules', 'r2', 'j-look'),
    cord('j-rules', 'else', 'j-allow'),
    cord('j-look', 'r1', 'j-allow'),
    cord('j-look', 'r2', 'j-no'),
    cord('j-look', 'else', 'j-ask'),
  ],
};
