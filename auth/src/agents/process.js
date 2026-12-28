// The board that says how agents work (desk/agents/step-rules.js, desk/agents/steps.js): an ordinary board of Step cards. While it's on, an agent
// that takes a wish gets the steps with it, and Hetu notes which of them it did and what it would have stopped.
//
// - It refuses only what a step's own switch says (gates.js), and those are off until Fran turns them on. A job is held to a switch that was on
//   when it began, until Fran turns that off. It allows and starts nothing, and no permission may ever go by what's noted: whether code was
//   tested is what the open page said (tryout.js), and the plan is the agent's own word.
// - Only Fran changes the board. No agent reads or changes it (desk.guard): it gets the steps in the answer of wish_take, as they were when it took
//   the wish, and those stay the job's until it's over.
// - It's off until Fran turns it on, and off again once the board is gone.
// - A job is a wish that an agent took, by the wish's id. All chats of one account come in by one connection, so what it does counts for a job only
//   while it holds one wish. With several, a call that doesn't name its wish is left out, and the job says so. One is refused then only if it goes
//   against all of them, but untested code if any of them has that switch on.
// - A wish given back and taken again by the same agent goes on with its plan and its failed tests, so that's no way round them.
// - A plan is names and ids that an agent wrote. It's shown to Fran as text, and goes to no agent.
import { ownName } from '../../desk/cards/dress.js';
import { LAYOUT_VERSION as LAYOUT } from '../../desk/boards/layout.js';
import { ORDER, START, STEPS, STOPS, TRIES, ruleOf, wayOf } from '../../desk/agents/step-rules.js';
import { SAYS, makeGates, whose } from './gates.js';
import crypto from 'node:crypto';
import { makeFrontDoor } from './front-door.js';
import { makeInstructions } from './instructions.js';

export const TOOL = 'wish_plan';
const KEEP = 50,
  SHOWN = 10,
  MOST_CARDS = 12,
  MOST_STOPS = 50, // kept of one job
  HEARD = 10,
  HOW = ['new', 'change', 'use'];
const ID = /^[A-Za-z0-9][\w.:-]{0,79}$/;

/** ais(email): the AIs they connected, [{ conn, name }], for the cards that are kept to some. paused(email, conn): as in front-door.js. wishes: list(email). cardsOf(email, artifact): the ids of its cards. art, writer, tested: as in gates.js. */
export function makeProcess({
  db,
  desk,
  wishes,
  cardsOf = () => [],
  art = () => null,
  writer = () => null,
  tested = () => 'no',
  ais = () => [],
  paused = () => false,
  now = Date.now,
}) {
  db.exec(`CREATE TABLE IF NOT EXISTS desk_process (email TEXT PRIMARY KEY, board TEXT NOT NULL, is_on INTEGER NOT NULL DEFAULT 0);
    CREATE TABLE IF NOT EXISTS desk_process_jobs (email TEXT NOT NULL, wish TEXT NOT NULL, conn TEXT NOT NULL, at INTEGER NOT NULL, done_at INTEGER NOT NULL DEFAULT 0,
      way TEXT NOT NULL, plan TEXT NOT NULL DEFAULT '[]', notes TEXT NOT NULL, PRIMARY KEY (email, wish));`);
  // stops: the steps whose switch is on.
  if (!db.prepare("SELECT 1 FROM pragma_table_info('desk_process') WHERE name = 'stops'").get())
    db.exec("ALTER TABLE desk_process ADD COLUMN stops TEXT NOT NULL DEFAULT '[]'");
  const against = makeGates({ art, writer, tested, cardsOf });
  const q = {
    get: db.prepare('SELECT * FROM desk_process WHERE email = ?'),
    put: db.prepare(
      'INSERT INTO desk_process (email, board, is_on) VALUES (?, ?, ?) ON CONFLICT(email) DO UPDATE SET board = excluded.board, is_on = excluded.is_on',
    ),
    stops: db.prepare('UPDATE desk_process SET stops = ? WHERE email = ?'),
    job: db.prepare('SELECT * FROM desk_process_jobs WHERE email = ? AND wish = ?'),
    open: db.prepare('SELECT * FROM desk_process_jobs WHERE email = ? AND conn = ? AND done_at = 0'),
    all: db.prepare('SELECT * FROM desk_process_jobs WHERE email = ? ORDER BY at DESC, rowid DESC LIMIT ?'),
    add: db.prepare(
      'INSERT OR REPLACE INTO desk_process_jobs (email, wish, conn, at, way, plan, notes) VALUES (?, ?, ?, ?, ?, ?, ?)',
    ),
    note: db.prepare(
      'UPDATE desk_process_jobs SET plan = ?, notes = ?, done_at = ? WHERE email = ? AND wish = ? AND conn = ?',
    ),
    trim: db.prepare(
      'DELETE FROM desk_process_jobs WHERE email = ? AND rowid NOT IN (SELECT rowid FROM desk_process_jobs WHERE email = ? ORDER BY at DESC, rowid DESC LIMIT ?)',
    ),
  };
  const lower = (email) => String(email).toLowerCase();
  const boardOf = (e) => {
    const r = q.get.get(e);
    return (r && desk.look(e).find((b) => b.id === r.board)) || null;
  };
  const told = makeInstructions({ db, desk, boardOf }), // what a board's agent is told, from the same board
    door = makeFrontDoor({ desk, boardOf, paused }); // and every AI that connects
  const on = (e) => !!q.get.get(e)?.is_on;
  const switches = (e) => JSON.parse(q.get.get(e)?.stops || '[]');
  // Deleted, it's off, and so is a board that's made with its id later.
  desk.onChange((email) => {
    const e = lower(email);
    if (on(e) && !boardOf(e)) q.put.run(e, q.get.get(e).board, 0);
  }, 'acts');
  const shut = desk.guard({
    locked: (e, id) => q.get.get(e)?.board === id,
    hidden: (e) => boardOf(e)?.layout.panes.map((p) => p.id) || [],
    says: 'That board says how agents work, so only Fran changes it, and what’s on it stays on the desk. wish_take gives you the steps.',
  });

  // ---------- what's noted ----------
  const read = (r) => r && { ...r, way: JSON.parse(r.way), plan: JSON.parse(r.plan), notes: JSON.parse(r.notes) };
  const fresh = () => ({ did: {}, stops: [], code: {}, made: [], fails: 0 });
  const save = (j) => q.note.run(JSON.stringify(j.plan), JSON.stringify(j.notes), j.done_at, j.email, j.wish, j.conn);
  const has = (j, step) => j.way.some((x) => x.step === step);
  const did = (j, step) => {
    if (has(j, step)) j.notes.did[step] = (j.notes.did[step] || 0) + 1;
  };
  /** Hetu would have stopped this, or did (real): once for each card. A step that isn't on the board has no rule. */
  const stop = (j, why, thing = '', real = false) => {
    if (j.notes.stops.length >= MOST_STOPS) return;
    if (has(j, STOPS[why].step) && !j.notes.stops.some((s) => s.why === why && s.thing === thing && !!s.real === real))
      j.notes.stops.push({ why, thing, at: now(), ...(real ? { real } : {}) });
  };
  /** Whether that job is held to that rule now: its switch was on when it began, and still is. */
  const holds = (j, why) =>
    on(j.email) &&
    switches(j.email).includes(STOPS[why].step) &&
    j.way.some((x) => x.step === STOPS[why].step && x.stop);
  const inPlan = (j, id) =>
    j.notes.made.includes(id) ||
    j.plan.some((c) => c.how === 'change' && (c.id === id || cardsOf(j.email, id).includes(c.id)));

  const room = (j) => j.notes.made.length < j.plan.filter((c) => c.how === 'new').length;
  const planned = (j, tool, a) => (tool === 'artifact_make' ? room(j) : inPlan(j, String(a.artifact ?? '').trim()));
  const ready = (j, id) => j.notes.code[id] === 'yes' || tested(j.email, art(j.email, id)?.code) === 'yes';

  const SEEN = {
    artifact_make(j, a, r) {
      if (!r.artifact) return;
      if (!j.plan.length) stop(j, 'unplanned', r.artifact);
      else if (!room(j)) stop(j, 'outside', r.artifact);
      j.notes.made.push(r.artifact);
      j.notes.code[r.artifact] = r.tested ?? 'no';
      did(j, 'code');
      if (a.place !== false) SEEN.board_add_card(j, { artifact: r.artifact }); // it goes on a board as it's made
    },
    artifact_update(j, a, r) {
      const id = r.artifact || a.artifact;
      if (a.code === undefined && a.restore_version === undefined) return; // its name, icon or how-to
      if (!j.plan.length) stop(j, 'unplanned', id);
      else if (!inPlan(j, id)) stop(j, 'outside', id);
      j.notes.code[id] = r.tested ?? 'no';
      did(j, 'code');
    },
    artifact_test(j, a, r) {
      if (r.state !== 'tested' || (a.test !== undefined && j.notes.heard?.includes(a.test))) return; // or one it heard of before
      if (a.test !== undefined) j.notes.heard = [...(j.notes.heard || []), a.test].slice(-HEARD);
      const id = typeof a.artifact === 'string' ? a.artifact : '',
        ok = r.went === 'without an error',
        failed = j.notes.fails || 0;
      if (failed >= TRIES) stop(j, 'tries', id);
      j.notes.fails = ok ? 0 : failed + 1;
      if (Object.hasOwn(j.notes.code, id) && a.code === undefined) j.notes.code[id] = ok ? 'yes' : 'with problems';
      did(j, 'test');
    },
    access_ask: (j) => did(j, 'ask'),
    board_add_card(j, a) {
      if (Object.hasOwn(j.notes.code, a.artifact) && !ready(j, a.artifact)) stop(j, 'untested', a.artifact);
      did(j, 'put');
    },
    board_swap_card: (j, a) => SEEN.board_add_card(j, a),
    wish_done(j) {
      for (const id of Object.keys(j.notes.code)) if (!ready(j, id)) stop(j, 'untested', id);
      if (!j.notes.did.put) did(j, 'put');
      j.done_at = now();
    },
  };
  /** The jobs this connection has open. One whose wish Fran took back, or gave to nobody, isn't among them. */
  function held(e, conn) {
    const open = q.open.all(e, conn);
    if (!open.length) return [];
    const mine = new Set(
      wishes
        .list(e)
        .wishes.filter((w) => w.state === 'taken' && w.conn === conn)
        .map((w) => w.id),
    );
    return open.filter((j) => mine.has(j.wish)).map(read);
  }
  /** Before a call to one of the desk's tools: why it's refused, in words for the agent, or ''. */
  function before(email, tool, args, conn = '') {
    const e = lower(email),
      a = args && typeof args === 'object' ? args : {};
    if (!conn || !on(e) || !switches(e).length) return '';
    const all = held(e, conn).map((j) => ({ j, why: against(j, tool, a, planned).filter((w) => holds(j, w)) })),
      hit = all.filter((x) => x.why.length),
      // With several wishes, what's in the way for the one that's furthest.
      far = hit.find((x) => x.why[0] !== 'unplanned') || hit[0],
      why = hit.length === all.length ? far?.why[0] : hit.some((x) => x.why.includes('untested')) && 'untested';
    if (!why) return '';
    const by = hit.filter((x) => x.why.includes(why)).map((x) => x.j),
      id = String(a.artifact ?? '').trim();
    for (const j of by) {
      stop(j, why, ID.test(id) ? id : '', true);
      save(j);
    }
    return `${SAYS[why]} ${whose(by.map((j) => j.wish))}`;
  }
  /**
   * After a call to one of the desk's tools: note what it was. status, r: its answer. Answers what the agent is told besides, or null.
   */
  function after(email, tool, args, status, r, conn = '') {
    const e = lower(email),
      a = args && typeof args === 'object' ? args : {};
    if (status !== 200 || !conn) return null;
    if (tool === 'wish_take') return taken(e, a, r, conn);
    if (!Object.hasOwn(SEEN, tool)) return null;
    let j;
    if (tool === 'wish_done') {
      j = read(q.job.get(e, String(r.wish ?? '')));
      if (!j || j.conn !== conn || j.done_at) return null;
    } else {
      const all = held(e, conn);
      if (all.length > 1)
        for (const x of all.filter((x) => !x.notes.unsure)) {
          x.notes.unsure = true;
          save(x);
        }
      if (all.length !== 1) return null;
      j = all[0];
    }
    SEEN[tool](j, a, r);
    save(j);
    return null;
  }
  function taken(e, a, r, conn) {
    let j = read(q.job.get(e, String(r.wish ?? '')));
    const mine = !!j && j.conn === conn && !j.done_at;
    if (a.back === true) {
      if (mine) save(Object.assign(j, { notes: { ...j.notes, back: true } }));
      return null;
    }
    if (a.file !== undefined) return null;
    // The same agent asking again goes on with the steps it had. Taken anew, it's a new job, with the steps as they are now.
    if (!mine || j.notes.back) {
      const b = on(e) && boardOf(e),
        stops = switches(e),
        way = (b ? wayOf(b.layout) : []).map((x) => (stops.includes(x.step) ? { ...x, stop: true } : x));
      if (!way.length) return null;
      const notes = { ...(mine ? j.notes : fresh()), back: undefined };
      if (way.some((x) => x.step === 'read')) notes.did.read = 1;
      q.add.run(
        e,
        r.wish,
        conn,
        mine ? j.at : now(),
        JSON.stringify(way),
        JSON.stringify(mine ? j.plan : []),
        JSON.stringify(notes),
      );
      q.trim.run(e, e, KEEP);
      j = read(q.job.get(e, r.wish));
    }
    return {
      steps: j.way.map((x) => ({
        step: STEPS[x.step].name,
        do: x.says,
        ...(x.stop ? { hetu_refuses: STOPS[ruleOf(x.step)].says } : {}),
        ...(x.back ? { if_it_fails: `Back to: ${STEPS[x.back].name}` } : {}),
      })),
      about_steps:
        'How Fran wants a wish done that makes or changes something. Go through the steps in this order. A wish that only asks something needs none of them: answer it. The steps give you no permission: whatever asks Fran first still does. Where a step has hetu_refuses, a call that goes against it is refused, and the answer says what to do.',
    };
  }
  /** wish_plan: what an agent means to make for a wish it has. Said again, the last one counts. */
  function tool(email, args, conn = '') {
    const e = lower(email),
      a = args && typeof args === 'object' ? args : {},
      no = (message, status = 400) => ({ status, message }),
      j = held(e, String(conn)).find((x) => x.wish === a.wish);
    if (!j)
      return no(
        on(e)
          ? 'You don’t have that wish, or took it before there were steps. Go on without a plan here.'
          : 'Fran has no steps for wishes just now, so no plan is kept. Go on without.',
        409,
      );
    if (!has(j, 'plan')) return no('There’s no step for a plan. Go on without.', 409);
    if (!Array.isArray(a.cards) || !a.cards.length || a.cards.length > MOST_CARDS)
      return no(`cards is a list of 1 to ${MOST_CARDS}.`);
    const plan = [];
    for (const [i, c] of a.cards.entries()) {
      const name = ownName(typeof c?.name === 'string' ? c.name : '');
      if (!name) return no(`Card ${i + 1} needs a name.`);
      if (!HOW.includes(c.how)) return no(`Card ${i + 1}: how is one of ${HOW.join(', ')}.`);
      if (c.how === 'change' && !ID.test(c.id ?? ''))
        return no(`Card ${i + 1}: to change a card, give its id, or its artifact’s.`);
      plan.push({ name, how: c.how, ...(c.how !== 'new' && ID.test(c.id ?? '') ? { id: c.id } : {}) });
    }
    j.plan = plan;
    did(j, 'plan');
    save(j);
    const next = j.way[j.way.findIndex((x) => x.step === 'plan') + 1];
    return {
      status: 200,
      wish: j.wish,
      planned: plan.length,
      next: next ? `Go on with: ${STEPS[next.step].name}.` : 'That was the last step.',
    };
  }

  /** The jobs under way, for the bar that says what the agents are doing (doing.js). */
  function doing(email) {
    const e = lower(email);
    if (!on(e)) return [];
    return wishes
      .list(e)
      .wishes.filter((w) => w.state === 'taken')
      .flatMap((w) => {
        const j = read(q.job.get(e, w.id));
        return j && !j.done_at && !j.notes.back && j.conn === w.conn
          ? [{ conn: j.conn, board: w.board, way: j.way.map((x) => x.step), did: j.notes.did, plan: j.plan }]
          : [];
      });
  }

  // ---------- the desk's side ----------
  function state(email) {
    const e = lower(email),
      b = boardOf(e),
      asked = new Map(wishes.list(e).wishes.map((w) => [w.id, w.text]));
    return {
      status: 200,
      on: !!b && on(e),
      board: b?.id || null,
      stops: switches(e),
      ais: ais(e),
      hides: b ? door.hides(e, b) : [],
      jobs: q.all
        .all(e, SHOWN)
        .map(read)
        .filter((j) => !j.notes.back)
        .map((j) => ({
          id: j.wish,
          conn: j.conn,
          at: j.at,
          done: j.done_at,
          text: (asked.get(j.wish) || '').slice(0, 120),
          way: j.way.map((x) => x.step),
          did: j.notes.did,
          plan: j.plan,
          stops: j.notes.stops.filter((s) => !s.real).map((s) => s.why),
          stopped: j.notes.stops.filter((s) => s.real).map((s) => s.why),
          stuck: !j.done_at && (j.notes.fails || 0) >= TRIES && holds(j, 'tries'),
          unsure: !!j.notes.unsure,
        })),
    };
  }
  /** Make the board the first time, and turn it on or off. body.stop: { step, on }, a step's own switch. body.again: a job that may test three times more. body.told: put the cards there that say what a board's agent is told, and with 'new' an empty one more; 'door' and 'door-new' for those that every connected AI reads. */
  function set(email, body) {
    const e = lower(email);
    let b = boardOf(e);
    if (!b) {
      desk.list(e); // someone’s first boards come before this one
      const id = `steps-${now().toString(36)}`,
        r = desk.put(e, id, { name: 'How agents work', position: 99, layout: { v: LAYOUT, ...START } });
      if (r.status !== 200) return r;
      b = r.board;
      q.put.run(e, id, 0);
      shut(e, id);
    }
    if (typeof body?.on === 'boolean') {
      if (body.on && !wayOf(b.layout).length)
        return { status: 400, error: 'No steps are connected. Connect one Step card to the next, from Next.' };
      q.put.run(e, b.id, body.on ? 1 : 0);
    }
    if (body?.stop !== undefined) {
      const { step, on: is } = body.stop || {};
      if (!ORDER.includes(step) || !ruleOf(step) || typeof is !== 'boolean')
        return { status: 400, error: 'That step has nothing to block.' };
      const all = switches(e).filter((x) => x !== step);
      q.stops.run(JSON.stringify(is ? [...all, step] : all), e);
    }
    if (body?.told) {
      const more = String(body.told).startsWith('door')
          ? door.add(e, body.told === 'door-new' ? `t-${crypto.randomBytes(6).toString('hex')}` : '')
          : null,
        r = more || told.add(e, body.told === 'new');
      if (r.status !== 200 || r.added) return r;
    }
    if (body?.again !== undefined) {
      const j = read(q.job.get(e, String(body.again)));
      if (!j || j.done_at) return { status: 404, error: 'That job is completed.' };
      j.notes.fails = 0;
      save(j);
    }
    return state(e);
  }
  return { doing, before, after, tool, state, set, told, door };
}
