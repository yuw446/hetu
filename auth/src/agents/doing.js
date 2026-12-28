// What the agents on a board have to do and where they are in it: the lists that the bar at the board's top right shows (desk/agents/doing-bar.js).
//
// Three things fill it:
// - An agent's own list. It sends that with board_working (../../src/working-tool.js), whole each time, one list for each board. Some apps keep the list of
//   tools they read once, for days, so an agent there has no such tool: it sends its tasks with card_working instead (sent, below).
// - The steps of a wish that it took, while the board that says how agents work is on (process.js). Its own list goes before them.
// - The runs of Claude Code in the Work chats, from what they do (run-steps.js).
// An agent that gives none of these still shows, with its last calls: the page has those already (live.js).
//
// It only shows. A list allows nothing, starts nothing, and no step may rest on it: it's the agent's own word. Its words go through the same sieve as a
// mark's (words in working.js), are put in as text, and no other agent is told of them. In memory only: a restart forgets it.
import { STEPS } from '../../desk/agents/step-rules.js';
import { words } from './working.js';

export const TOOL = 'board_working';
const KEPT = 60 * 60_000, // after the agent's last call
  AGAIN = 10 * 60_000,
  OLD = 30 * 60_000, // a plan nobody touched this long may be another chat's, long gone
  MOST = 12,
  MOST_BOARDS = 8,
  STATES = ['todo', 'doing', 'done'],
  STEPS_SHOWN = 30;
/** What makes or changes something on a board. */
const CHANGES = ['board_make', 'board_add_card', 'artifact_make', 'board_cords', 'board_set_card', 'board_move_cards'];
const HOW =
  'send your plan first, whole and in order, with board_working: { board, tasks: [{ task, state }] }, state being todo, doing or done, and send it again as you go. If you have no such tool, card_working takes the same tasks, with the board’s id as card. Fran follows them on the open desk.';
const lower = (email) => String(email).toLowerCase();

/** Where a job is in its steps: those up to the last that Hetu saw are done, and the next one is under way. */
export function stepsOf(job) {
  const last = job.way.findLastIndex((step) => job.did[step]);
  return job.way.map((step, i) => ({
    text: STEPS[step].name,
    state: i <= last ? 'done' : i === last + 1 ? 'doing' : 'todo',
    ...(step === 'plan' && job.plan.length ? { of: job.plan.map((c) => ({ text: c.name, how: c.how })) } : {}),
  }));
}

/** desk: look, isLocked. jobs(email): what each connection does by the steps, [{ conn, board, way, did, plan }]. runs(email): the Work chats at work, [{ card, board, said, doing, steps }]. marks(email): the cards being changed (working.js). told(email): something changed for an open page. */
export function makeDoing({
  desk,
  jobs = () => [],
  runs = () => [],
  marks = () => [],
  told = () => {},
  now = Date.now,
}) {
  const people = new Map(), // email → Map(conn → { seen: its last call, hinted, lists: Map(board → { tasks, at }) })
    of = (email) => {
      const e = lower(email);
      if (!people.has(e)) people.set(e, new Map());
      const all = people.get(e);
      for (const [conn, c] of all) if (now() - c.seen > KEPT) all.delete(conn);
      return all;
    },
    its = (email, conn) => {
      const all = of(email);
      if (!all.has(conn)) all.set(conn, { seen: now(), hinted: 0, lists: new Map() });
      return all.get(conn);
    };
  const find = (email, name) => {
    const w = typeof name === 'string' ? name.trim().toLowerCase() : '',
      all = desk.look(lower(email)).filter((b) => !desk.isLocked(email, b.id));
    return w ? all.find((b) => b.id.toLowerCase() === w) || all.find((b) => b.name?.trim().toLowerCase() === w) : null;
  };

  /** A plan that came with card_working, as the call to board_working that it stands for, or null when it's no such call. card is a board there, or any card on it. */
  function sent(email, name, args) {
    if (name !== 'card_working' || args?.tasks === undefined) return null;
    let { tasks } = args;
    // The agent's list of tools doesn't say what tasks is, so its app may send it as text.
    if (typeof tasks === 'string')
      try {
        tasks = JSON.parse(tasks);
      } catch {}
    const at = args.board ?? args.card,
      b = find(email, at) || desk.look(lower(email)).find((x) => x.layout.panes.some((p) => p.id === at));
    return { tool: TOOL, args: { board: b?.id ?? at, tasks } };
  }

  /** board_working, as this person. */
  function tool(email, args, conn = '') {
    const a = args && typeof args === 'object' ? args : {},
      no = (message, status = 400) => ({ status, message });
    if (!conn) return no('This connection can’t be told from others, so it has no list. Go on without.', 409);
    const b = find(email, a.board);
    if (!b) return no('There’s no board by that name or id. board_get has them.', 404);
    if (!Array.isArray(a.tasks) || a.tasks.length > MOST)
      return no(`tasks is a list of up to ${MOST}, and an empty one takes yours away.`);
    const tasks = [];
    for (const [i, t] of a.tasks.entries()) {
      const text = words(t?.task),
        state = t?.state ?? 'todo';
      if (!text) return no(`Task ${i + 1} needs a few words, in task.`);
      if (!STATES.includes(state)) return no(`Task ${i + 1}: state is one of ${STATES.join(', ')}.`);
      const card = b.layout.panes.some((p) => p.id === t.card) ? t.card : '';
      tasks.push({ text, state, ...(card ? { card } : {}) });
    }
    const c = its(email, conn);
    c.seen = now();
    c.lists.delete(b.id); // the newest is the last
    if (tasks.length) c.lists.set(b.id, { tasks, at: now() });
    if (c.lists.size > MOST_BOARDS) c.lists.delete(c.lists.keys().next().value);
    told(lower(email));
    const left = tasks.filter((t) => t.state !== 'done').length;
    return {
      status: 200,
      board: b.id,
      tasks: tasks.length,
      ...(left ? { next: 'Send the whole list again whenever a task begins or is done.' } : {}),
    };
  }
  /** A connection called. Answers what it's told besides: that it can say what it's going to do here. All chats of one AI app are one connection, so it can't be told only once:
   *  each may be new. It's told at the door, with a board that it has no plan for, and now and then as it changes one. board: which, by id or name. */
  function called(email, conn, tool, status, board = '') {
    if (!conn) return null;
    const c = its(email, conn);
    c.seen = now();
    if (status !== 200) return null;
    if (tool === 'start_here') return { show_tasks: `Before you make or change a board in more than one step, ${HOW}` };
    const changes = CHANGES.includes(tool);
    if (!changes && tool !== 'board_get') return null;
    const id = find(email, board)?.id,
      planned = [...c.lists].some(
        ([b, l]) => (!id || b === id) && now() - l.at < OLD && l.tasks.some((t) => t.state !== 'done'),
      );
    if (planned || (changes && now() - c.hinted < AGAIN)) return null;
    if (changes) c.hinted = now();
    return {
      show_tasks: `${changes ? 'Fran can’t see what you’re going to do here. If there’s more to come' : 'If you’re about to change this board in more than one step'}, ${HOW}`,
    };
  }
  /** For the page: [{ conn, board, seen, tasks: [{ text, state, card, of }], own }], own when they're the agent's words, and for a Work chat { conn: 'agent', board, card, said, doing, steps }. A card that's being changed: { conn, board, marked }. */
  function state(email) {
    const e = lower(email),
      out = [];
    for (const [conn, c] of of(e))
      for (const [board, l] of c.lists) out.push({ conn, board, seen: c.seen, own: true, tasks: l.tasks });
    for (const j of jobs(e))
      if (!out.some((x) => x.conn === j.conn && x.board === j.board))
        out.push({ conn: j.conn, board: j.board, seen: of(e).get(j.conn)?.seen ?? 0, tasks: stepsOf(j) });
    for (const m of marks(e)) {
      const board = desk.look(e).find((b) => b.layout.panes.some((p) => p.id === m.card))?.id;
      if (board && m.conn !== 'agent') out.push({ conn: m.conn, board, marked: m.card });
    }
    for (const r of runs(e))
      out.push({
        conn: 'agent',
        board: r.board,
        card: r.card,
        said: r.said,
        doing: r.doing,
        steps: r.steps
          .filter((s) => !['say', 'think'].includes(s.do))
          .slice(-STEPS_SHOWN)
          .map((s) => ({
            do: s.do,
            ...(s.live ? { live: true } : {}),
            ...(s.bad ? { bad: true } : {}),
            ...(s.card ? { card: s.card } : {}),
          })),
      });
    return out;
  }
  return { tool, sent, called, state };
}
