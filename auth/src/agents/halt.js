// Stop everything: one press ends all that agents do here, on every board, and holds it until the person lets it go on.
//
// - What's under way ends: chains and clips, the Work chats' runs, and what the connected AIs had begun.
// - While it holds, nothing begins: no chain, whatever would set it off (a press, a timer, a card, a webhook), no clip, no Work chat, no call to
//   Claude, and every call from a connected AI is refused, reading too. So starters needn't be turned off, and no board changes.
// - It's kept, so a restart doesn't let anything go. Stopping works also when it can't be written in the trail. Going on has to be written first.
// - Timers that were missed don't catch up. Messages in Work chats, and what's new for an Event card, wait and go on then.
import { NO_TRAIL } from '../system/trail.js';
import { isSpace } from '../people/profiles.js';

export const HALTED = 'You stopped everything. Press “Let it go on” at the top first.';
/** What a card says while it holds. That button is in Personal, and it stops both profiles. */
export const haltedFor = (email) =>
  isSpace(email) ? 'You stopped everything. Open Personal and press “Let it go on” at the top there first.' : HALTED;

/** coming: Hetu is about to start anew for an update. No card and no agent begins meanwhile, so that those at work can end. What waits is kept, and goes on after. */
export const update = { coming: false };

/** Which people stopped everything. Made first, since all that can begin asks it. together(space): every profile of its person, Personal first: it stops them all. */
export function makeHalted({ db, now = Date.now, together = (email) => [email] }) {
  db.exec('CREATE TABLE IF NOT EXISTS desk_halts (email TEXT PRIMARY KEY, at INTEGER NOT NULL)');
  const q = {
    get: db.prepare('SELECT at FROM desk_halts WHERE email = ?'),
    put: db.prepare('INSERT OR IGNORE INTO desk_halts (email, at) VALUES (?, ?)'),
    drop: db.prepare('DELETE FROM desk_halts WHERE email = ?'),
  };
  const who = (email) => together(String(email ?? '').toLowerCase())[0];
  return {
    /** When this person stopped everything, or 0. */
    at: (email) => q.get.get(who(email))?.at || 0,
    hold: (email) => void q.put.run(who(email), now()),
    let: (email) => void q.drop.run(who(email)),
    together,
  };
}

/** halted: from makeHalted. begun: what the connected AIs may have under way, each with a stopFor(email, conn). The rest as in server.js. */
export function makeHalt({
  halted,
  begun = [],
  live,
  agent,
  offers = null,
  boardGate = null,
  boardPeople = null,
  ai = null,
  shots = null,
  drawn = null,
  desk,
  trail = NO_TRAIL,
}) {
  const each = (go) => {
    try {
      return Number(go()) || 0;
    } catch (err) {
      console.error('stop everything:', String(err.message || err)); // the others still end
      return 0;
    }
  };
  /** What the connected AIs had begun. They aren't paused: that's a rule of its own, and stays as it was. */
  function endCalls(email) {
    for (const { conn } of live.state(email).connections) {
      for (const x of begun) each(() => x.stopFor(email, conn));
      each(() => shots?.shut(email, conn, 'paused'));
    }
  }
  /** Chains and clips, on every board. Answers how many cards were at it. */
  function endBoards(email) {
    let n = 0;
    for (const { id, layout } of desk.list(email)) {
      n += each(() => ai?.stopAll(email, id).stopped);
      for (const p of shots ? layout.panes.filter((x) => x.app === 'shot') : [])
        shots.stop(email, p.id).catch((err) => console.error('video card:', String(err.message || err)));
    }
    return n;
  }
  function stop(email) {
    halted.hold(email); // first, so that nothing begins behind it
    const all = halted.together(email);
    for (const e of all) {
      each(() => endCalls(e));
      for (const x of begun) each(() => x.allOver?.(e)); // YOLO mode, which is no connection's own
      each(() => offers?.drop(e));
      each(() => drawn?.ends(e, null, 'You stopped everything.')); // a card that another computer draws comes back to the screen
      each(() => boardGate?.drop(e));
      each(() => boardPeople?.endAll(e));
    }
    const n = each(() => agent?.stopAll(all[0])) + all.reduce((n, x) => n + each(() => endBoards(x)), 0);
    trail.tell({ do: 'all-stopped', who: all[0], count: n }, 'grant');
    all.forEach(live.poke);
    return { status: 200, stopped: n };
  }
  /** said: more for the trail's entry, as that it was checked who it is. */
  function letGo(email, said = {}) {
    if (!halted.at(email)) return { status: 200 };
    try {
      trail.act({ do: 'all-going', who: email, ...said }, 'grant');
    } catch (err) {
      if (err.unwritten) return { status: 503, error: err.message };
      throw err;
    }
    halted.let(email);
    agent?.look(email);
    halted.together(email).forEach(live.poke);
    return { status: 200 };
  }
  return { stop, letGo };
}
