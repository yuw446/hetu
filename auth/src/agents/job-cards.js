// Job cards on the desk (app 'job'): work that Claude Code on the owner's own computer does again each time something sets the card off: a timer,
// a condition, a loop or a press. The card is a step in a chain (ai-job.js). This keeps what each one is for, and says when it may begin.
//
// - The goal, the card it works on and the limits are the owner's, typed on the desk. They're kept here by the card's id and not in the board, so
//   no agent can read them there or change them, and a copy of the board, a version or a board file doesn't bring them along.
// - Nothing runs before the owner pressed Start. That covers the goal, the limits, the cards it may work on and the cords into the Job card
//   (stands). When one of those isn't as it was, the job is over until the owner looks and presses Start again, also when it's put back later.
// - What sets it off is only a signal. No text that comes along a cord is passed on, so nobody's words but the owner's say what to do.
// - A run is taken from the limit before it begins. One that the computer refuses is given back, here and at once (begin), and isn't a try. One
//   that the computer went away from is given back when it ends (over).
// - It ends by itself: the goal is reached, the limit is used up, three tries in a row failed, or two runs in a row suggested nothing.
// - It changes nothing: a change waits on the card for Use it, as from any Work chat, and until that's answered no further run begins.
// - Only Claude Code on the owner's own computer does this. When that's off, at its limit or busy, the job waits and says why. It never goes to
//   another AI, so its message is written only as its run begins, and is taken off again when the run doesn't finish.
import crypto from 'node:crypto';
import { NO_TRAIL } from '../system/trail.js';

export const MAX_GOAL = 2000,
  MAX_RUNS = 20,
  USUAL_RUNS = 5;
export const TRIES = 3,
  NOTHING_NEW = 2;
const DAY = 86_400_000;
/** Why a job is over. 'you' is the owner's own Stop. */
export const ENDS = {
  reached: 'The goal is reached.',
  used: 'All its runs are used.',
  tries: 'Three tries in a row didn’t work.',
  nothing: 'Two runs suggested nothing new.',
  changed: 'Something changed since you pressed Start. Look at it, and press Start again.',
  you: 'You stopped it.',
};
export const REACHED = /^\W*goal reached\b/i;
class No extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

/** agent: agent.js. made, talks, desk: as in server.js. ai(): the chains, or null. may(email): whether they may have this. */
export function makeJobCards({
  db,
  desk,
  made,
  talks,
  agent,
  ai = () => null,
  may,
  halted = () => 0,
  trail = NO_TRAIL,
  told = () => {},
  now = Date.now,
}) {
  // live: Start was pressed for what stood then (stands). due: something set it off, and its chain waits. wish: the message of the run that's on.
  db.exec(`CREATE TABLE IF NOT EXISTS desk_job_cards (email TEXT NOT NULL, card TEXT NOT NULL, goal TEXT NOT NULL DEFAULT '', target TEXT NOT NULL DEFAULT '', near INTEGER NOT NULL DEFAULT 0,
      most INTEGER NOT NULL, live INTEGER NOT NULL DEFAULT 0, stands TEXT NOT NULL DEFAULT '', used INTEGER NOT NULL DEFAULT 0, tries INTEGER NOT NULL DEFAULT 0, idle INTEGER NOT NULL DEFAULT 0,
      due INTEGER NOT NULL DEFAULT 0, wish TEXT NOT NULL DEFAULT '', ended TEXT NOT NULL DEFAULT '', at INTEGER NOT NULL, PRIMARY KEY (email, card));`);
  const q = {
    get: db.prepare('SELECT * FROM desk_job_cards WHERE email = ? AND card = ?'),
    all: db.prepare('SELECT * FROM desk_job_cards'),
    due: db.prepare('SELECT * FROM desk_job_cards WHERE due = 1 OR live = 1 ORDER BY at'),
    save: db.prepare(`INSERT INTO desk_job_cards (email, card, goal, target, near, most, at) VALUES (?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(email, card) DO UPDATE SET goal = excluded.goal, target = excluded.target, near = excluded.near, most = excluded.most, at = excluded.at, ended = ''`),
    begin: db.prepare(
      "UPDATE desk_job_cards SET live = 1, stands = ?, used = 0, tries = 0, idle = 0, ended = '', at = ? WHERE email = ? AND card = ?",
    ),
    end: db.prepare("UPDATE desk_job_cards SET live = 0, stands = '', ended = ? WHERE email = ? AND card = ?"),
    due1: db.prepare('UPDATE desk_job_cards SET due = ? WHERE email = ? AND card = ?'),
    wish: db.prepare('UPDATE desk_job_cards SET wish = ? WHERE email = ? AND card = ?'),
    count: db.prepare('UPDATE desk_job_cards SET used = ?, tries = ?, idle = ? WHERE email = ? AND card = ?'),
    drop: db.prepare('DELETE FROM desk_job_cards WHERE email = ? AND card = ?'),
  };
  const lower = (email) => String(email).toLowerCase(),
    key = (e, card) => `${e} ${card}`;
  const why = new Map(); // why one that's due doesn't begin yet
  // A run that a restart cut off: its message goes, and the chain that waits for it gets another. That run stays counted.
  for (const r of q.all.all())
    if (r.wish) {
      agent.takeBack(r.email, r.wish);
      q.wish.run('', r.email, r.card);
    }

  // ---------- what it may work on ----------
  /** The Job card, where it is: { board, layout, pane }, or null. */
  function spot(e, card) {
    for (const b of desk.look(e)) {
      const pane = b.layout.panes.find((p) => p.id === card && p.app === 'job');
      if (pane) return { board: b.id, layout: b.layout, pane };
    }
    return null;
  }
  /** Why a card isn't one that a job may work on, or ''. */
  function unfit(e, id) {
    const at = talks.at(e, id);
    if (!at) return 'That card isn’t on the board any more.';
    if (at.p.app !== 'made' || !at.p.made) return 'A job works on a custom card. Choose one.';
    if (at.closed || talks.shut(e)(at.p)) return 'That card is closed to AIs.';
    if (made.foreign(e, at)) return 'That card’s code came from someone else, so a job doesn’t work on it by itself.';
    return '';
  }
  /** The cards it may work on, the first one first: the one chosen, and with near those joined to it by a cord. */
  function reach(e, { target, near }, layout) {
    if (!near) return [target];
    const ids = layout.cables.flatMap((c) => (c.from === target ? [c.to] : c.to === target ? [c.from] : []));
    return [target, ...[...new Set(ids)].filter((id) => id !== target && !unfit(e, id)).sort()];
  }
  /** What a Start covers. Not where cards sit, how they look or what their code is now: that's what the work is on. */
  function standsNow(e, r, s) {
    const about = [
      r.goal,
      r.most,
      s.board,
      reach(e, r, s.layout).map((id) => [id, talks.at(e, id)?.p.made || '']),
      s.layout.cables
        .filter((c) => c.to === r.card)
        .map((c) => [c.from, c.out, c.in, s.layout.panes.find((p) => p.id === c.from)?.app || ''].join(' '))
        .sort(),
    ];
    return crypto.createHash('sha256').update(JSON.stringify(about)).digest('hex');
  }
  /** Why a job can't go on as it stands, as a word from ENDS, or ''. */
  const spoiled = (e, r, s) => (!s || unfit(e, r.target) || standsNow(e, r, s) !== r.stands ? 'changed' : '');

  // ---------- its runs ----------
  /** The job is over. Whoever waits in its chain hears it, and a run that's on ends. */
  function finish(e, card, ended) {
    const r = q.get.get(e, card);
    if (!r?.live) return;
    q.end.run(ended, e, card);
    trail.tell({ do: 'job-ended', who: e, card, ended });
    if (r.wish) agent.endRun(e, r.wish);
    else if (r.due) answer(e, card, { problem: ended === 'you' ? 'Stopped.' : ENDS[ended] }); // a stop by hand is no trouble
    told(e);
  }
  /** Give the chain that waits what came of it. */
  function answer(e, card, a) {
    q.due1.run(0, e, card);
    why.delete(key(e, card));
    ai()?.jobOver(e, card, a);
  }
  /** Something set the card off (ai-job.js). Answers why it doesn't run, or ''. */
  function asked(email, card) {
    const e = lower(email),
      r = q.get.get(e, card);
    if (!may(e)) return 'Job cards are for whoever this Hetu belongs to.';
    if (!r?.live)
      return r?.ended
        ? `${ENDS[r.ended]}${r.ended === 'changed' ? '' : ' Press Start for another round of runs.'}`
        : 'Press Start on this card first.';
    q.due1.run(1, e, card);
    setImmediate(() => look(e));
    return '';
  }
  /** Its chain was stopped, so what it was waiting for isn't wanted any more. */
  function left(email, card) {
    const e = lower(email),
      r = q.get.get(e, card);
    if (!r?.due) return;
    q.due1.run(0, e, card);
    why.delete(key(e, card));
    if (r.wish) agent.endRun(e, r.wish);
  }
  function begin(e, r) {
    const k = key(e, r.card);
    if (r.used >= r.most) return finish(e, r.card, 'used'); // a restart cut off its last run
    if (halted(e)) return void why.set(k, 'halted');
    if (made.waitsOn(e, talks.at(e, r.target).p.made)) return void why.set(k, 'yours');
    const s = spot(e, r.card),
      run = r.used + 1;
    q.count.run(run, r.tries, r.idle, e, r.card); // before it begins, so that a crash can't give a run for nothing
    let got = 'soon';
    try {
      got = agent.work(e, {
        card: r.target,
        from: r.card,
        goal: r.goal,
        found: `A job that Fran started sets this off again and again: run ${run} of ${r.most} at most. Hetu wrote this line.`,
        only: reach(e, r, s.layout),
        at: (wish) => q.wish.run(wish, e, r.card),
        over: (a) => over(e, r.card, a),
      });
    } finally {
      // After an error the run may be on all the same: then its message is still there, and it stays counted.
      if (got && !q.get.get(e, r.card)?.wish) {
        q.count.run(r.used, r.tries, r.idle, e, r.card);
        why.set(k, got);
      } else why.delete(k);
    }
    told(e);
  }
  /** A run ended. how: done, stopped, away (the computer went) or failed. */
  function over(e, card, { how, words = '', why: trouble = '', suggested = false }) {
    const r = q.get.get(e, card);
    if (!r) return;
    q.wish.run('', e, card);
    if (how === 'done') {
      const idle = suggested ? 0 : r.idle + 1;
      q.count.run(r.used, 0, idle, e, card);
      if (r.due) answer(e, card, { answer: words });
      const ends =
        REACHED.test(words) && !suggested
          ? 'reached'
          : r.used >= r.most
            ? 'used'
            : idle >= NOTHING_NEW
              ? 'nothing'
              : '';
      if (ends) finish(e, card, ends);
    } else if (how === 'stopped') {
      if (r.due) answer(e, card, { problem: 'Stopped.' });
      if (r.live) finish(e, card, 'you');
    } else {
      const tries = r.tries + 1,
        last = tries >= TRIES || (how !== 'away' && r.used >= r.most);
      q.count.run(how === 'away' ? Math.max(0, r.used - 1) : r.used, tries, r.idle, e, card);
      if (how !== 'away' || last) answer(e, card, { problem: trouble || 'It didn’t finish.' });
      if (last) finish(e, card, tries >= TRIES ? 'tries' : 'used');
    }
    told(e);
  }
  /** End what isn't as it was, and begin what's due. */
  function look(email = '') {
    for (const r of q.due.all()) {
      if (email && r.email !== lower(email)) continue;
      try {
        const e = r.email,
          no = r.live ? (may(e) ? spoiled(e, r, spot(e, r.card)) : 'changed') : '';
        if (no) finish(e, r.card, no);
        else if (r.due && r.live && !r.wish) begin(e, r);
      } catch (err) {
        console.error('job card:', err);
      }
    }
  }
  desk.onChange?.((email) => {
    const e = lower(email);
    for (const r of q.due.all())
      if (r.email === e && r.live && spoiled(e, r, spot(e, r.card))) finish(e, r.card, 'changed');
  }, 'acts');
  /** Once a day: what's kept of cards that are on no board any more. */
  function tidy() {
    for (const r of q.all.all()) if (!spot(r.email, r.card) && r.at < now() - DAY) q.drop.run(r.email, r.card);
  }

  // ---------- for the desk ----------
  /** The owner's presses on the card. a: { do: 'save', goal, target, near, most }, { do: 'start' } or { do: 'stop' }. */
  function act(email, card, a) {
    const e = lower(email);
    try {
      if (!may(e)) throw new No('Job cards are for whoever this Hetu belongs to.', 403);
      const s = spot(e, card),
        r = q.get.get(e, card);
      if (!s) throw new No('That card isn’t on this board any more.', 404);
      if (a?.do === 'save') {
        const goal =
          typeof a.goal === 'string'
            ? a.goal
                .replace(/\r\n?/g, '\n')
                .replace(/\u0000/g, '')
                .trim()
            : '';
        if (goal.length > MAX_GOAL) throw new No(`Keep the goal under ${MAX_GOAL.toLocaleString('en-US')} characters.`);
        if (!Number.isInteger(a.most) || a.most < 1 || a.most > MAX_RUNS)
          throw new No(`A job makes 1 to ${MAX_RUNS} runs.`);
        const target = typeof a.target === 'string' ? a.target : '';
        if (target && !s.layout.panes.some((p) => p.id === target)) throw new No('Choose a card on this board.');
        if (r?.live) finish(e, card, 'changed');
        q.save.run(e, card, goal, target, a.near === true ? 1 : 0, a.most, now());
      } else if (a?.do === 'start') {
        if (!r?.goal) throw new No('Write what it should reach first.');
        if (!r.target) throw new No('Choose the card it works on first.');
        const no = !s.layout.panes.some((p) => p.id === r.target) ? 'Choose a card on this board.' : unfit(e, r.target);
        if (no) throw new No(no);
        if (halted(e)) throw new No('You stopped everything. Press “Let it go on” at the top first.', 409);
        if (r.live) throw new No('It’s started already.', 409);
        trail.act({ do: 'job-started', who: e, card, on: r.target, most: r.most }, 'grant'); // throws when it can't be written down
        q.begin.run(standsNow(e, r, s), now(), e, card);
      } else if (a?.do === 'stop') finish(e, card, 'you');
      else throw new No('There’s no such press.', 404);
      told(e);
      return { status: 200, job: info(e, card) };
    } catch (err) {
      if (err instanceof No) return { status: err.status, error: err.message };
      if (err.unwritten) return { status: 503, error: err.message };
      throw err;
    }
  }
  /** What the card shows. waits: why a run that's due hasn't begun (agent.work), yours: a change waits for Use it, or halted. */
  function info(email, card) {
    const e = lower(email),
      r = may(e) && q.get.get(e, card);
    if (!r) return null;
    return {
      goal: r.goal,
      target: r.target,
      near: !!r.near,
      most: r.most,
      used: r.used,
      live: !!r.live,
      on: !!r.wish,
      ...(r.due && !r.wish ? { waits: why.get(key(e, card)) || 'soon' } : {}),
      ...(r.ended ? { ended: ENDS[r.ended], how: r.ended } : {}),
    };
  }
  return { act, info, asked, left, look, tidy };
}
