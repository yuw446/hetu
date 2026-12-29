// Who may do what on one board (src/agents/board-users.js): the lines, and that every tool keeps to them.
import test from 'node:test';
import assert from 'node:assert/strict';
import { LEVELS, MAY, levelOf, mayOf } from '../../desk/agents/user-levels.js';
import { migrate } from '../../desk/boards/layout.js';
import { APPS, TOOLS } from '../../src/agents/tool-kinds.js';
import { TOOLS as OWN } from '../../src/agents/own.js';
import { makeUses } from '../../src/agents/uses.js';
import { BOARD_TOOLS } from '../../../src/boards.js';
import { idsIn, noteOf } from '../../../src/trail.js';
import { GRAPH, POLICY_ENV, bootAuth } from '../helpers.js';
import * as mcp from './all-tools.js';

const FRAN = 'fran@example.com',
  ADMIN = 'a'.repeat(40),
  NOTE = '0123456789abcdef';
const pane = (id, app, i, more = {}) => ({ id, app, x: i * 700, y: 0, w: 480, h: 360, ...more });

async function world(t) {
  const log = [],
    trail = {
      act: (x) => (log.push(x), '1'),
      tell: (x) => void log.push(x),
      look: (x) => void log.push(x),
      refused() {},
      around: async (x, go) => (log.push(x), go()),
      within: (from, go) => go(),
    };
  const w = await bootAuth(t, {
    env: { ...POLICY_ENV, OWNER_EMAILS: FRAN },
    adminToken: ADMIN,
    records: true,
    uses: (o) => makeUses(o),
    trail,
  });
  await w.call('/login?rd=/');
  w.auth._testGrant(FRAN, 'hetu', GRAPH);
  w.log = log;
  w.conn = w.auth.connections(FRAN)[0].conn;
  w.users = w.boardGate.users;
  const post = async (path, body) => {
    const r = await fetch(`${w.base}${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${ADMIN}` },
      body: JSON.stringify(body),
    });
    return { status: r.status, ...(await r.json()) };
  };
  const from = (conn) => ({ trace: 'a'.repeat(32), id: 'b'.repeat(16), ...(conn ? { conn } : {}) });
  w.tool = (tool, args = {}, conn = w.conn) => post('/admin/desk', { tool, args, from: from(conn) });
  w.begins = (tool, args, conn = w.conn) =>
    post('/admin/trail', {
      ...from(conn),
      phase: 'begin',
      who: FRAN,
      tool,
      effect: 'changes',
      on: idsIn(args),
      note: noteOf(tool, args),
    });
  w.put = async (body) => {
    const r = await w.call('/desk/api/ais/users', { method: 'PUT', body, headers: { origin: w.base } });
    return { status: r.status, ...(await r.json()) };
  };
  w.get = async (board) => {
    const r = await w.call(`/desk/api/ais/users?board=${board}`);
    return { status: r.status, ...(await r.json()) };
  };
  /** With the check that the server asked for. */
  w.sure = async (body) => {
    const r = await w.put(body);
    assert.equal(r.status, 428, JSON.stringify(r));
    await w.call(`/login?check=${r.check.step}&of=${encodeURIComponent(r.check.of)}&rd=/`);
    return w.put(body);
  };
  let n = 1;
  w.board = (id, panes, cables = []) => {
    const had = w.desk.list(FRAN).find((b) => b.id === id),
      r = w.desk.put(FRAN, id, {
        name: id,
        position: ++n,
        ...(had ? { version: had.version } : {}),
        layout: migrate({ panes, deck: panes.map((p) => p.id), cables }),
      });
    assert.equal(r.status, 200, r.error);
  };
  w.board('room', [pane('b1', 'button', 0), pane('t1', 'timer', 1), pane('n1', 'note', 2, { piece: NOTE })]);
  w.board('other', [pane('b2', 'button', 0)]);
  w.cards = (id = 'room') => w.desk.list(FRAN).find((b) => b.id === id).layout.panes.length;
  return w;
}
const line = (level, who = 'agents', board = 'room') => ({ board, who, level });

test('every tool has a line that says what it does to a board', () => {
  const names = mcp.names();
  assert.ok(names.length > 60, `${names.length} tools`);
  for (const { name, looks } of [...names, ...OWN.map((x) => ({ name: x.name, looks: x.annotations.readOnlyHint }))]) {
    assert.ok(Object.hasOwn(TOOLS, name) || APPS.test(name), `${name} has a line in tool-kinds.js`);
    if (looks) assert.deepEqual(TOOLS[name]?.kinds ?? [], [], `${name} only looks`);
  }
  // What changes something and is on no board, written out: one that's added has to be added here too, by someone who thought about it.
  assert.deepEqual(
    names
      .filter(
        (x) => !x.looks && !APPS.test(x.name) && Array.isArray(TOOLS[x.name].kinds) && !TOOLS[x.name].kinds.length,
      )
      .map((x) => x.name)
      .sort(),
    [
      'access_ask',
      'app_use',
      'artifact_keep',
      'board_make',
      'board_send',
      'computer_use',
      'feedback_send',
      'messages_take',
      'note_add_files',
      'people_cut_off',
      'people_invite',
      'people_let_back_in',
    ],
  );
});

test('levels: what a custom one doesn’t name is no', () => {
  assert.equal(levelOf(mayOf({ level: 'suggest' })), 'suggest');
  assert.deepEqual(mayOf({ may: { add: 'yes', notes: 'ask' } }), {
    chats: 'no',
    use: 'no',
    notes: 'no',
    change: 'no',
    add: 'yes',
  });
  for (const l of Object.values(LEVELS)) assert.deepEqual(Object.keys(l.may), Object.keys(MAY));
});

test('Look: every tool that changes the board is refused, and reading and other boards go on', async (t) => {
  const w = await world(t);
  assert.equal(
    (await w.tool('board_get', { board: 'room' })).you_may,
    undefined,
    'nothing was set, so nothing is said',
  );
  const made = await w.tool('artifact_make', {
    about: 'A card to test with',
    name: 'Chart',
    different: 'yes',
    code: '<p>x</p>',
    board: 'room',
  });
  assert.equal(made.status, 200, made.message);
  const wish = w.wishes.act(FRAN, 'POST', { board: 'room', place: { x: 0, y: 0 }, text: 'A clock' });
  assert.equal((await w.put(line('look'))).status, 200, 'allowing less asks for no check');
  const card = w.desk
      .list(FRAN)
      .find((b) => b.id === 'room')
      .layout.panes.find((p) => p.made === made.artifact).id,
    n = w.cards(),
    version = w.desk.list(FRAN).find((b) => b.id === 'room').version;
  const calls = [
    ['board_add_card', { board: 'room', kind: 'slider' }],
    ['artifact_make', { about: 'A card to test with', name: 'Two', code: '<p>y</p>', board: 'room' }],
    ['artifact_update', { artifact: made.artifact, code: '<p>z</p>' }],
    ['artifact_test', { artifact: made.artifact }],
    ['card_history', { artifact: made.artifact, before: made.artifact }],
    ['board_set_card', { board: 'room', card: 't1', every: 9 }],
    ['board_set_card', { card: 't1', every: 9 }],
    ['board_card_look', { board: 'room', card: 'b1', colour: 'red' }],
    ['board_stack', { board: 'room', cards: ['b1', 't1'], name: 'S' }],
    ['board_look', { board: 'room', colour: 'red' }],
    ['board_cords', { board: 'room', plug: [{ from: 'b1', out: 'press', to: 't1', in: 'x' }] }],
    ['board_remove_card', { board: 'room', card: 'b1' }],
    ['board_swap_card', { board: 'room', card, artifact: made.artifact }],
    ['card_use', { card: 'b1' }],
    ['video_make', { card: 'b1' }],
    ['card_working', { card: 'b1', doing: 'x' }],
    ['card_chat_add', { card: 'b1', answer: 'x' }],
    ['board_working', { board: 'room', tasks: [{ task: 'x' }] }],
    ['board_show', { board: 'room', about: 'x' }],
    ['view_ask', { board: 'room', why: 'x' }],
    ...(wish?.id
      ? [
          ['wish_comment', { wish: wish.id, words: 'A slider does it' }],
          ['wish_take', { wish: wish.id }],
          ['wish_done', { wish: wish.id }],
          ['wish_plan', { wish: wish.id, cards: [] }],
        ]
      : []),
  ];
  for (const [tool, args] of calls)
    for (const conn of [w.conn, '']) {
      const r = await w.tool(tool, args, conn);
      assert.equal(r.status, 403, `${tool} ${JSON.stringify(r)}`);
      assert.match(r.message, /Fran doesn’t let you/, tool);
    }
  assert.ok(wish?.id, 'a wish was tried too');
  assert.equal(w.cards(), n);
  assert.equal(w.desk.list(FRAN).find((b) => b.id === 'room').version, version);
  const got = await w.tool('board_get', { board: 'room' });
  assert.equal(got.status, 200);
  assert.deepEqual([...new Set(Object.values(got.you_may))], ['no']);
  assert.equal((await w.tool('board_add_card', { board: 'other', kind: 'slider' })).status, 200);
});

test('notes: a change to one is stopped where any board it’s on says no', async (t) => {
  const w = await world(t);
  for (const tool of ['pieces_write_note', 'pieces_edit_note', 'pieces_restore_version', 'pieces_move_to_bin'])
    assert.equal((await w.begins(tool, { id: NOTE })).status, 200, tool);
  assert.equal(w.users.noteOfChats(FRAN, NOTE), true);
  await w.put(line('suggest'));
  w.board('two', [pane('n2', 'note', 0, { piece: NOTE })]);
  assert.equal(w.users.noteOfChats(FRAN, NOTE), false, 'nor does a Work chat suggest one');
  assert.equal(w.users.noteOfChats(FRAN, 'another'), true);
  for (const tool of [
    'pieces_write_note',
    'pieces_edit_note',
    'pieces_restore_version',
    'pieces_name_version',
    'pieces_move_to_bin',
    'pieces_take_from_bin',
  ])
    for (const args of [
      { id: NOTE },
      { id: [NOTE] },
      { id: [[NOTE]] },
      { id: `pieces:note:${NOTE}` }, // as search gives it
      { ids: Array.from({ length: 12 }, (_, i) => i + 1), id: NOTE }, // the log keeps ten
      { ids: Array.from({ length: 12 }, (_, i) => i + 1), id: `pieces:note:${NOTE}` },
    ]) {
      const r = await w.begins(tool, args);
      assert.equal(r.status, 403, tool);
      assert.match(r.error, /write in the notes of/);
    }
  assert.equal((await w.begins('pieces_write_note', { title: 'New' })).status, 200);
  assert.equal(
    (await w.begins('pieces_write_note', { id: 'fedcba9876543210' })).status,
    200,
    'one that’s on no such board',
  );
});

test('Suggest: what can wait does, and what can’t is refused', async (t) => {
  const w = await world(t);
  assert.equal((await w.put(line('suggest'))).status, 200);
  const r = await w.tool('board_add_card', { board: 'room', kind: 'slider' });
  assert.equal(r.status, 200, r.message);
  assert.equal(r.suggested, true, 'with “Ask before AIs change my boards” off');
  assert.equal(w.cards(), 3);
  const other = await w.tool('board_add_card', { board: 'other', kind: 'slider' });
  assert.equal(other.suggested, undefined);
  for (const [tool, args] of [
    ['card_use', { card: 'b1' }],
    ['card_history', { artifact: 'x', before: 'y', board: 'room' }],
  ])
    assert.equal((await w.tool(tool, args)).status, 403, tool);
  assert.equal((await w.tool('card_working', { card: 'b1', doing: 'a chart' })).status, 200);
  const x = w.live.state(FRAN).gate.offers[0],
    done = w.boardGate.answer(FRAN, { do: 'apply', id: x.id, stamp: x.stamp, n: 1 });
  assert.equal(done.status, 200, done.error);
  assert.equal(w.cards(), 4, 'Apply goes through');
  // Allowing less drops what waits.
  await w.tool('board_add_card', { board: 'room', kind: 'slider' });
  assert.equal(w.live.state(FRAN).gate.offers.length, 1);
  await w.put(line('look'));
  assert.equal(w.live.state(FRAN).gate.offers.length, 0);
});

test('new code for a card on such a board waits', async (t) => {
  const w = await world(t);
  const made = await w.tool('artifact_make', {
    about: 'A card to test with',
    name: 'Chart',
    different: 'yes',
    code: '<p>x</p>',
    board: 'room',
  });
  await w.put(line('suggest'));
  const r = await w.tool('artifact_update', { artifact: made.artifact, code: '<p>new</p>', from_version: 1 });
  assert.equal(r.status, 200, r.message);
  assert.ok(w.made.waitsOn(FRAN, made.artifact), 'it waits');
  assert.equal(w.made.get(FRAN, made.artifact).code, '<p>x</p>');
});

test('an agent that may change nothing leaves a board’s pin alone, and one that suggests may set it', async (t) => {
  const w = await world(t),
    pin = () => w.tool('board_pin', { board: 'room' });
  await w.put(line('look'));
  assert.equal((await pin()).status, 403);
  await w.sure(line('suggest'));
  assert.equal((await pin()).pinned, true);
});

test('new code waits there with “Use new card versions at once” on too, an agent’s and a Work chat’s, and says why', async (t) => {
  const w = await world(t),
    made = await w.tool('artifact_make', {
      about: 'A card to test with',
      name: 'Chart',
      different: 'yes',
      code: '<p>1</p>',
      board: 'room',
    }),
    id = made.artifact,
    is = () => w.made.get(FRAN, id).code,
    change = (n) => w.tool('artifact_update', { artifact: id, code: `<p>${n}</p>`, from_version: 1 });
  w.undoing.set(FRAN, true);
  await w.put(line('suggest'));
  const r = await change(2);
  assert.equal(r.status, 200, r.message);
  assert.match((await w.undoing.take(FRAN, id, w.conn)).why || 'it went in', /this board/); // as after each artifact_update (version-notes.js)
  assert.match(w.undoing.asks(FRAN, w.made.offered(FRAN)[0]).because, /this board/);
  assert.equal(is(), '<p>1</p>', 'an agent’s');
  const chat = async (level) => {
    await w.put(line(level));
    await w.made.suggest(FRAN, { artifact: id, code: `<p>${level}</p>`, from_version: 1 }, 'agent');
    return w.undoing.take(FRAN, id, 'agent');
  };
  assert.match((await chat('suggest')).why, /this board/);
  assert.match((await chat('look')).why, /this board/);
  assert.equal(is(), '<p>1</p>', 'a Work chat’s');
  await w.sure(line('edit'));
  assert.equal((await w.undoing.take(FRAN, id, 'agent')).version, 2, 'under Edit it goes in');
});

test('allowing more takes a check for that board, that user and that level, each time', async (t) => {
  const w = await world(t);
  await w.put(line('look'));
  const r = await w.put(line('edit'));
  assert.equal(r.status, 428);
  await w.call(`/login?check=${r.check.step}&of=${encodeURIComponent(r.check.of)}&rd=/`);
  assert.equal((await w.put(line('suggest'))).status, 428, 'another level');
  assert.equal((await w.put(line('edit', w.conn))).status, 428, 'another user');
  assert.equal((await w.put(line('edit'))).status, 200);
  await w.put(line('look'));
  assert.equal((await w.put(line('edit'))).status, 428, 'and once more');
  assert.equal((await w.put(line(null))).status, 428, 'taking a stricter line away allows more too');
  const said = w.log.filter((x) => x.do === 'board-users');
  assert.deepEqual(
    { ...said[0], checked: undefined },
    { do: 'board-users', who: FRAN, board: 'room', whose: 'agents', was: 'none', is: 'look', checked: undefined },
  );
  assert.equal(said[1].was, 'look');
  assert.ok(said[1].checked);
});

test('Edit takes the check also while nothing asks, since it goes on once something does', async (t) => {
  const w = await world(t),
    adds = async (board) => !(await w.tool('board_add_card', { board, kind: 'slider' })).suggested;
  assert.equal(await adds('room'), true, 'nothing asks yet');
  for (const who of ['agents', w.conn]) {
    assert.equal((await w.put(line('edit', who))).status, 428, who);
    assert.equal((await w.sure(line('edit', who))).status, 200, who);
  }
  assert.equal(w.users.beyond(FRAN).length, 2, 'both are listed: an agent’s own goes on without the group’s');
  w.boardGate.set(FRAN, { on: true });
  assert.deepEqual([await adds('room'), await adds('other')], [true, false]);
  w.boardGate.drop(FRAN); // Stop everything
  assert.deepEqual(w.users.beyond(FRAN), [], 'what allowed more is gone, whichever was set first');
  assert.equal(await adds('room'), false);
  assert.equal((await w.put(line('suggest'))).status, 200, 'less takes none');
});

test('Work chats’ switch hears what a board’s level says', async (t) => {
  const w = await world(t);
  assert.deepEqual(w.users.chatLevels(FRAN), {});
  await w.put(line('suggest'));
  const is = w.users.chatLevels(FRAN);
  assert.equal(is.b1, 'ask');
  assert.equal(is.room, 'ask');
  assert.equal(is.other, undefined);
});

test('an agent’s own line counts first, and one that comes in its place takes over the stricter', async (t) => {
  const w = await world(t);
  await w.put(line('suggest'));
  await w.sure(line('edit', w.conn));
  assert.equal((await w.tool('board_add_card', { board: 'room', kind: 'slider' })).suggested, undefined);
  assert.equal(w.cards(), 4);
  const again = 'c-0123456789abcdef',
    twin = w.users.wants(FRAN, again, 'board_add_card', {}, 'room');
  assert.equal(twin, 'ask', 'a looser line doesn’t go along');
  await w.put(line('look', w.conn));
  w.auth._testGrant(FRAN, 'hetu', GRAPH);
  const next = w.auth
    .connections(FRAN)
    .map((c) => c.conn)
    .find((c) => c !== w.conn);
  assert.equal(
    w.users.wants(FRAN, next, 'board_add_card', {}, 'room'),
    'ask',
    'programs without a name aren’t the same',
  );
  w.db.exec("UPDATE oauth_grants SET program = 'Claude'");
  await w.sure(line('suggest', w.conn));
  await w.put(line('look', w.conn)); // it's kept with the name now
  assert.equal(w.users.wants(FRAN, next, 'board_add_card', {}, 'room'), 'no', 'the stricter one does');
  assert.equal((await w.get('room')).agents.find((a) => a.conn === next).by, 'twin');
  w.db.prepare('DELETE FROM oauth_grants WHERE conn = ?').run(w.conn);
  assert.equal(w.users.wants(FRAN, next, 'board_add_card', {}, 'room'), 'no', 'also once the first is gone');
});

test('a copy of a board takes the stricter lines along, until it has its own', async (t) => {
  const w = await world(t);
  await w.put(line('look'));
  const tag = 'ab'.repeat(16);
  w.db.prepare("INSERT INTO desk_tags VALUES (?, 'board', 'room', ?)").run(FRAN, tag);
  w.db.prepare("INSERT INTO desk_origins VALUES (?, 'other', ?, 1, 'room', '', 1)").run(FRAN, tag);
  assert.equal((await w.tool('board_add_card', { board: 'other', kind: 'slider' })).status, 403);
  assert.equal((await w.get('other')).agents[0].by, 'copy');
  assert.equal((await w.sure(line('edit', 'agents', 'other'))).status, 200);
  assert.equal((await w.tool('board_add_card', { board: 'other', kind: 'slider' })).status, 200);
});

test('moving cards between boards takes the right on both, and where one asks, Fran’s yes', async (t) => {
  const w = await world(t),
    made = await w.tool('artifact_make', {
      about: 'A card to test with',
      name: 'Chart',
      not_these: [],
      why_new: 'For this.',
      code: '<p>x</p>',
      place: false,
    });
  assert.ok(made.artifact, made.message);
  const one = pane('m1', 'made', 5, { made: made.artifact, title: 'Chart' }),
    on = (id) =>
      w.desk
        .list(FRAN)
        .find((b) => b.id === id)
        .layout.panes.some((p) => p.id === 'm1'),
    move = () => w.tool('board_move_cards', { board: 'room', cards: ['m1'], to: 'other' });
  w.board('room', [one]);
  await w.put(line('look', 'agents', 'other'));
  assert.equal((await move()).status, 403, 'the board they go to');
  await w.sure(line('edit', 'agents', 'other'));
  await w.put(line('look'));
  assert.equal((await move()).status, 403, 'the board they leave');
  await w.sure(line('suggest'));
  const no = await move();
  assert.match(no.message, /Fran wants to see changes/);
  assert.equal(on('room'), true);
  const refusal = /refusal "([\w-]{12})"/.exec(no.message)[1],
    q = await w.tool('access_ask', { refusal, why: 'Tidier' });
  assert.equal(w.asks.answer(FRAN, { id: q.asked, yes: true }).status, 200);
  const yes = await move();
  assert.equal(yes.status, 200, yes.message);
  assert.deepEqual([on('room'), on('other')], [false, true]);
});

test('it’s looked at again where the board is saved', async (t) => {
  const w = await world(t);
  await w.put(line('look', w.conn, 'other'));
  const r = await w.users.around(
    FRAN,
    w.conn,
    'board_add_card',
    { board: 'room', kind: 'slider' },
    w.made.boardOf,
    async () => {
      await w.put(line('look')); // meanwhile
      return w.made.tool(FRAN, 'board_add_card', { board: 'room', kind: 'slider', author: 'claude', conn: w.conn });
    },
  );
  assert.equal(r.status, 400, JSON.stringify(r));
  assert.match(r.message, /doesn’t let you/);
  assert.equal(w.cards(), 3);
});

test('what a line allows beyond the rest ends with a pause and with Stop everything, and what it forbids stays', async (t) => {
  const w = await world(t);
  await w.call('/desk/api/ais/boards', { method: 'PUT', body: { on: true }, headers: { origin: w.base } });
  const may = { chats: 'yes', use: 'no', notes: 'no', change: 'yes', add: 'yes' };
  assert.equal((await w.sure({ board: 'room', who: w.conn, may })).status, 200);
  assert.equal((await w.tool('board_add_card', { board: 'room', kind: 'slider' })).suggested, undefined);
  assert.deepEqual(
    w.users.beyond(FRAN).map((x) => x.board),
    ['room'],
  );
  w.boardGate.stopFor(FRAN, w.conn);
  assert.deepEqual(w.users.beyond(FRAN), []);
  assert.equal((await w.get('room')).lines[0].level, 'suggest', 'notes and use stay off');
  await w.sure(line('edit'));
  w.boardGate.drop(FRAN);
  assert.deepEqual(w.users.beyond(FRAN), []);
  assert.equal((await w.tool('board_add_card', { board: 'room', kind: 'slider' })).suggested, true);
});

test('a card that leads into another board is used only where both allow it', async (t) => {
  const w = await world(t);
  w.board(
    'outer',
    [pane('s1', 'slider', 0), pane('in', 'folder', 1, { board: 'room' })],
    [{ from: 's1', out: 'value', to: 'in', in: 'x' }],
  );
  await w.put(line('look'));
  const cords = w.desk.list(FRAN).find((b) => b.id === 'outer').layout.cables.length;
  const r = await w.tool('card_use', { card: 's1' });
  assert.equal(r.status === 403, cords > 0, `${cords} cords, ${JSON.stringify(r)}`);
  assert.equal(
    (await w.tool('board_cords', { board: 'outer', plug: [{ from: 's1', out: 'value', to: 'in', in: 'x' }] })).status,
    403,
  );
});

test('the desk: only its own page changes a line, and only for boards and agents there are', async (t) => {
  const w = await world(t);
  const foreign = await w.call('/desk/api/ais/users', {
    method: 'PUT',
    body: line('look'),
    headers: { origin: 'https://x.example' },
  });
  assert.equal(foreign.status, 403);
  assert.equal((await w.put(line('look', 'agents', 'gone'))).status, 409);
  assert.equal((await w.put(line('look', 'c-0123456789abcdef'))).status, 409);
  assert.equal((await w.put(line('boss'))).status, 400);
  assert.equal((await w.put({ board: 'room', who: 'agents', may: { chats: 'yes' } })).status, 400);
  assert.equal((await w.get('gone')).status, 404);
  const s = await w.get('room');
  assert.deepEqual(s.lines, []);
  assert.equal(s.agents[0].may.change, 'yes');
  assert.equal(
    BOARD_TOOLS.some((x) => /user|level/.test(x.name)),
    false,
    'no tool for it',
  );
});
