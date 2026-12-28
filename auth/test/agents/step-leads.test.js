// What a user's line says of what a step may lead to, held where agents' calls come in (src/agents/board-users.js, step-leads.js), and the line for all boards.
import test from 'node:test';
import assert from 'node:assert/strict';
import { LEAD_KINDS, LEVEL_LEADS } from '../../desk/agents/level-kinds.js';
import { ALL, LEVELS } from '../../desk/agents/user-levels.js';
import { migrate } from '../../desk/boards/layout.js';
import { CAN_ASK } from '../../src/agents/step-leads.js';
import * as mcp from './all-tools.js';
import { FRAN, world as appWorld } from './apps-world.js';

const NOTE = '0123456789abcdef',
  EDIT = LEVELS.edit.may;
const pane = (id, app, i, more = {}) => ({ id, app, x: i * 700, y: 0, w: 480, h: 360, ...more }),
  cord = (from, out, to, i) => ({ from, out, to, in: i });

async function world(t, more) {
  const w = await appWorld(t, more);
  let n = 1;
  w.board = (id, panes, cables = []) => {
    const r = w.desk.put(FRAN, id, {
      name: id,
      position: ++n,
      layout: migrate({ panes, deck: panes.map((p) => p.id), cables }),
    });
    assert.equal(r.status, 200, r.error);
  };
  w.board('room', [pane('b1', 'button', 0), pane('t1', 'timer', 1), pane('n1', 'note', 2, { piece: NOTE })]);
  w.board('other', [pane('b2', 'button', 0)]);
  w.users = w.boardGate.users;
  /** A line as Fran's page sets it, past the check. */
  w.line = (board, who, b) => {
    const r = w.users.set(FRAN, { board, who, ...b });
    assert.equal(r.status, 200, r.error);
  };
  w.custom = (kinds, may = EDIT) => ({ may, leads: { ...LEVEL_LEADS.edit, devices: 'no', ...kinds } });
  /** A tool of another app, as the graph asks before it makes the call. */
  w.begins = async (tool, input, conn = w.one) => {
    const r = await fetch(`${w.base}/admin/trail`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${'a'.repeat(40)}` },
      body: JSON.stringify({
        ...{ trace: 'a'.repeat(32), id: 'b'.repeat(16), conn, phase: 'begin', who: FRAN, tool, effect: 'deletes' },
        ...(input ? { input } : {}),
      }),
    });
    return { status: r.status, ...(await r.json()) };
  };
  return w;
}
const adds = (w, board = 'room', conn) => w.tool('board_add_card', { board, kind: 'slider' }, conn);

test('nothing changes for any AI or step until a line is set', async (t) => {
  const w = await world(t),
    names = mcp.names().map((x) => x.name),
    args = { board: 'room', card: 'b1', cards: ['b1'], id: NOTE, to: 'other' },
    all = () =>
      ['', w.one, w.two].flatMap((conn) =>
        names.map((tool) => [
          w.users.stopped(FRAN, conn, tool, args, w.made.boardOf),
          w.users.mustAsk(FRAN, conn, tool, args, w.made.boardOf),
          w.users.wants(FRAN, conn, tool, args, 'room'),
          w.users.elsewhere(FRAN, conn, tool, args, () => 'asks'),
          w.users.noteStops(FRAN, conn, tool, [NOTE]),
        ]),
      ),
    is = all();
  assert.ok(is.every(([no, ask, , away, note]) => !no && !ask && !away && !note));
  // A line on another board, and one from before there were kinds: this board and what's on none go on as before.
  w.board('third', [pane('b9', 'button', 0)]);
  w.line('third', 'agents', { level: 'look' });
  assert.deepEqual(all(), is);
  w.line('room', 'agents', { level: 'edit' });
  w.db.prepare("UPDATE desk_board_users SET leads = ''").run();
  for (const conn of [w.one, w.two])
    for (const tool of names) {
      assert.equal(w.users.stopped(FRAN, conn, tool, args.board && { board: 'room' }, w.made.boardOf), '', tool);
      assert.equal(w.users.mustAsk(FRAN, conn, tool, { board: 'room' }, w.made.boardOf), '', tool);
    }
  const { agents } = w.users.state(FRAN, 'room', [w.one]);
  assert.ok(
    LEAD_KINDS.every((k) => agents[0].leads[k] === ''),
    'and it says so',
  );
});

test('all boards: it counts where a board has no line, before the two switches', async (t) => {
  const w = await world(t);
  w.boardGate.set(FRAN, { on: true });
  w.boardGate.set(FRAN, { conn: w.one, auto: true });
  assert.equal((await adds(w)).suggested, undefined, 'Auto allow');
  assert.equal((await adds(w, 'room', w.two)).suggested, true);
  w.line(ALL, 'agents', { level: 'suggest' });
  assert.equal((await adds(w)).suggested, true, 'the line counts before it');
  w.line('room', 'agents', { level: 'edit' });
  assert.equal((await adds(w)).suggested, undefined, 'and a board’s own before that');
  assert.equal((await adds(w, 'other')).suggested, true);
  // One agent's own for all boards holds where the board only has the group's.
  w.line(ALL, w.one, { level: 'look' });
  assert.equal((await adds(w)).status, 403);
  assert.equal(w.users.state(FRAN, 'room', [w.one]).agents[0].by, 'wide');
  assert.equal((await adds(w, 'room', w.two)).suggested, undefined);
  w.line('room', w.one, { level: 'edit' });
  assert.equal((await adds(w)).status, 200, 'until it has its own there');
  assert.equal(w.users.state(FRAN, ALL, [w.one]).lines.length, 2);
});

test('all boards: an AI that’s connected later starts at asking', async (t) => {
  const w = await world(t);
  w.line(ALL, 'agents', { level: 'edit' });
  assert.equal(w.users.wants(FRAN, w.one, 'board_add_card', {}, 'room'), 'yes');
  w.db.prepare("UPDATE oauth_grants SET created_at = '2099-01-01 00:00:00' WHERE conn = ?").run(w.two);
  assert.equal(w.users.wants(FRAN, w.two, 'board_add_card', {}, 'room'), 'ask');
  assert.equal(w.users.state(FRAN, ALL, [w.two]).agents[0].by, 'new');
  assert.equal(w.users.leadsOff(FRAN, w.two).internet, 'ask');
  w.line(ALL, w.two, { level: 'edit' });
  assert.equal(w.users.wants(FRAN, w.two, 'board_add_card', {}, 'room'), 'yes');
});

test('a kind that’s No refuses the step, and names that kind alone', async (t) => {
  const w = await world(t);
  w.board(
    'ai',
    [pane('s1', 'slider', 0), pane('a1', 'ai', 1), pane('b3', 'button', 2)],
    [cord('b3', 'go', 'a1', 'go')],
  );
  w.line(ALL, 'agents', w.custom({ deletes: 'no' }));
  const no = await w.begins('todo_delete_tasks', { ids: ['5'] });
  assert.equal(no.status, 403);
  assert.match(no.error, /Deletes/);
  assert.doesNotMatch(no.error, /Money|Access/);
  assert.equal((await w.begins('todo_update_tasks')).status, 200, 'what has no kind goes on');
});

test('a kind that asks: the question shows what goes in, and a yes is for that one call', async (t) => {
  const w = await world(t);
  w.line(ALL, 'agents', { level: 'edit' });
  const first = await w.begins('todo_delete_tasks', { ids: ['5'] });
  assert.equal(first.status, 403);
  assert.match(first.error, /asked before/);
  const [q] = w.asks();
  assert.deepEqual(q.risks, ['deletes']);
  assert.match(JSON.stringify(q.input), /5/);
  await w.answer(true);
  assert.equal((await w.begins('todo_delete_tasks', { ids: ['6'] })).status, 403, 'another call');
  assert.equal((await w.begins('todo_delete_tasks', { ids: ['5'] })).status, 200);
  assert.equal((await w.begins('todo_delete_tasks', { ids: ['5'] })).status, 403, 'once');
  assert.match((await w.begins('invento_delete_box')).error, /can’t wait/, 'nothing to show, so nothing to say yes to');
  assert.ok(CAN_ASK.test('people_cut_off') && !CAN_ASK.test('todo_update_tasks'));
});

test('a yes from before a No counts for nothing', async (t) => {
  const w = await world(t);
  w.line(ALL, 'agents', { level: 'edit' });
  await w.begins('todo_delete_tasks', { ids: ['5'] });
  await w.answer(true);
  w.line(ALL, 'agents', w.custom({ deletes: 'no' }));
  assert.match((await w.begins('todo_delete_tasks', { ids: ['5'] })).error, /Deletes/);
  // The same for changes to a board that wait for Apply.
  w.line('room', 'agents', { level: 'suggest' });
  assert.equal((await adds(w)).suggested, true);
  const [x] = w.boardGate.state(FRAN).offers;
  w.db.prepare('UPDATE desk_board_users SET level = ? WHERE board = ?').run('look', 'room'); // past set(), which ends what waits
  const r = w.boardGate.answer(FRAN, { do: 'apply', id: x.id, stamp: x.stamp, n: x.n });
  assert.equal(r.status, 409);
});

test('a connected app: No refuses, Asks asks each time also in a session, and a yes from before counts for nothing', async (t) => {
  const w = await world(t),
    tool = await w.ready(),
    use = (inputs = { query: 'rice' }) => w.tool('app_use', { tool, inputs });
  w.line(ALL, 'agents', w.custom({ personal: 'no' }));
  const no = await use();
  assert.equal(no.state, 'not_done', JSON.stringify(no));
  assert.match(no.next, /Personal/);
  assert.equal(w.asks().length, 0);
  w.line(ALL, 'agents', w.custom({}));
  const asked = await use();
  assert.equal(asked.state, 'waiting', JSON.stringify(asked));
  assert.equal(w.asks()[0].session, undefined, 'no yes for more than this one');
  w.line(ALL, 'agents', w.custom({ sends: 'no' }));
  assert.equal(w.asks().length, 0, 'what waited is gone');
});

test('one that allows more of any kind is a raise, and the check is for every row', async (t) => {
  const w = await world(t),
    b = (x) => ({ board: ALL, who: 'agents', ...x });
  w.line(ALL, 'agents', w.custom({ personal: 'no', internet: 'ask' }));
  assert.equal(w.users.loosens(FRAN, b(w.custom({ personal: 'no', internet: 'no' }))), false);
  assert.equal(w.users.loosens(FRAN, b(w.custom({ personal: 'ask', internet: 'no' }))), true, 'one up, one down');
  assert.equal(w.users.loosens(FRAN, b({ level: null })), true);
  assert.equal(w.users.loosens(FRAN, b({ may: EDIT })), true, 'as before holds nothing back');
  const of = (x) => w.users.ofCheck(b(x));
  assert.notEqual(of(w.custom({ personal: 'no' })), of(w.custom({ internet: 'no' })));
  assert.notEqual(of(w.custom({})), w.users.ofCheck({ ...b(w.custom({})), board: 'room' }));
  for (const bad of [{ money: 'yes' }, { devices: 'ask' }, { nothing: 'no' }, { __proto__: null, constructor: 'no' }])
    assert.equal(w.users.set(FRAN, b({ may: EDIT, leads: bad })).status, 400, JSON.stringify(bad));
});

test('no tool sets or reads it', async (t) => {
  const w = await world(t);
  w.line(ALL, 'agents', w.custom({ personal: 'no' }));
  const said = JSON.stringify(await w.tool('board_get', { board: 'room' }));
  assert.doesNotMatch(said, /"leads"|personal/i);
});

test('a cord to a card that an earlier step makes counts as not known: refused where a kind is No, and else it waits like the rest', async (t) => {
  const w = await world(t),
    to = { board: 'room', plug: [{ from: 'b1', out: 'go', to: 'step1', in: 'go' }] };
  assert.equal(w.users.wants(FRAN, w.one, 'board_cords', to, 'room'), 'as', 'nothing is set');
  w.line('room', 'agents', { level: 'suggest' });
  assert.equal(w.users.wants(FRAN, w.one, 'board_cords', to, 'room'), 'ask');
  assert.equal(
    w.users.stepsStop(FRAN, w.one, 'room', [
      { tool: 'board_cords', args: { ...to, plug: [{ ...to.plug[0], to: 't1' }] } },
    ]),
    '',
  );
  w.line('room', 'agents', { may: LEVELS.suggest.may, leads: { ...LEVEL_LEADS.suggest, money: 'no' } });
  assert.match(w.users.stepsStop(FRAN, w.one, 'room', [{ tool: 'board_cords', args: to }]), /can’t tell/);
  // From such a card into one that's there is weighed by where it leads.
  const from = { board: 'room', plug: [{ from: 'step1', out: 'go', to: 't1', in: 'on' }] };
  assert.equal(w.users.stepsStop(FRAN, w.one, 'room', [{ tool: 'board_cords', args: from }]), '');
  // It may be a timer that's on, so a chain after it doesn't count as waiting for Start.
  w.board('chain', [pane('a1', 'ai', 0)]);
  w.line('chain', 'agents', { may: LEVELS.suggest.may, leads: { ...LEVEL_LEADS.suggest, money: 'no' } });
  const plug = (from) => [
    { tool: 'board_cords', args: { board: 'chain', plug: [{ from, out: 'go', to: 'a1', in: 'go' }] } },
  ];
  assert.match(w.users.stepsStop(FRAN, w.one, 'chain', plug('step1')), /Money/);
});
