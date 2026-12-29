// One odd word is put everywhere on a card that Fran marks as sensitive. Then every tool of Hetu's MCP is called, and the graph is read: the word is in no
// answer (auth/src/boards/unread.js). The calls are made for each tool in the list itself, so a new tool fails here until it's given its calls.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../src/server.js';
import { freshBoards } from '../src/sync.js';
import { BOARD_TOOLS, makeBoards } from '../src/boards.js';
import { toGraph as notesGraph } from '../src/adapters/pieces.js';
import { tempStore } from './helpers.js';
import { bootAuth, POLICY_ENV } from '../auth/test/helpers.js';
import { makeAi } from '../auth/src/agents/ai.js';
import { makeUses } from '../auth/src/agents/uses.js';

const E = 'fran@example.com',
  WORD = 'Quokkabloom',
  ADMIN = 'a'.repeat(40),
  TOKEN = 'x'.repeat(40),
  NOTE = 'abcd1234';
const pane = (id, app, more = {}) => ({ id, app, x: 5, y: 5, w: 400, h: 300, ...more });
const quiet = { warn() {} };

async function world(t) {
  const notes = [];
  const site = await bootAuth(t, {
    adminToken: ADMIN,
    env: { ...POLICY_ENV, OWNER_EMAILS: E },
    chained: ({ db, desk }) => makeAi({ db, desk, keyFor: () => '', readNote: null }),
    uses: (d) => makeUses({ ...d, limits: { hold: 60, answer: 150 } }),
    apps: {},
  });
  await site.call('/login?rd=/');
  const { desk, made, wishes } = site,
    port = (name) => ({ name, type: 'text', label: `${WORD} ${name}` });
  const tool = (name, args) => {
    const r = made.tool(E, name, args);
    assert.equal(r.status, 200, `${name}: ${r.message}`);
    return r;
  };
  const board = tool('board_make', { name: 'Garden' }).board_id;
  const secret = tool('artifact_make', {
    name: `${WORD} card`,
    about: `About ${WORD}`,
    howto: `Press ${WORD}`,
    code: `<p>${WORD}</p>`,
    inlets: [port('q_in')],
    outlets: [port('q_out')],
    board,
  });
  const plain = tool('artifact_make', {
    name: 'Plain',
    code: '<p>plain</p>',
    inlets: [{ name: 'x', type: 'text' }],
    outlets: [{ name: 'y', type: 'text' }],
    board,
  });
  // The same code and the same note on a card that isn't marked, and a stack with the marked one in it and a cord across its edge.
  const twin = tool('board_add_card', { board, artifact: secret.artifact }).card;
  const b = desk.list(E).find((x) => x.id === board);
  b.layout.panes.push(
    pane('ask', 'ai', { title: `${WORD} prompt` }),
    pane('log', 'note', { piece: NOTE, title: `${WORD} note` }),
    pane('log2', 'note', { piece: NOTE, title: `${WORD} note` }),
    pane('text', 'note', { piece: 'open1234', title: 'Shopping' }),
  );
  b.layout.cables.push(
    { from: secret.card, out: 'q_out', to: plain.card, in: 'x' },
    { from: 'ask', out: 'text', to: 'log', in: 'text' },
  );
  assert.equal(desk.put(E, board, { ...b, name: `Chain: ${WORD} prompt` }).status, 200);
  const stack = tool('board_stack', { board, cards: [secret.card, twin], name: 'Stack' }).stack;
  assert.equal(made.keep(E, secret.card, { state: JSON.stringify({ kept: WORD }) }).status === undefined, false);
  await made.keep(E, secret.card, { out: { name: 'q_out', text: `${WORD} out` } });
  await made.keep(E, secret.card, { problem: `Error: ${WORD}`, version: 1 });
  await made.keep(E, secret.card, { called: `${WORD} self` });
  site.ai?.save(E, 'ask', { ask: `Say ${WORD}` });
  tool('board_stack', { board, stack, outlets: [{ card: secret.card, name: 'q_out' }] });
  // The board that holds the chain folded away: its card is called after the first prompt too.
  const outer = tool('board_make', { name: 'Outer' }).board_id,
    o = desk.list(E).find((x) => x.id === outer);
  o.layout.panes.push(pane('folded', 'chain', { board, title: `Chain: ${WORD} prompt` }));
  assert.equal(desk.put(E, outer, o).status, 200);
  const wish = [secret.card, 'ask', 'log'].map(
    (card) => wishes.act(E, 'POST', { board, place: { x: 0, y: 0, card }, text: `Fix ${WORD}` }).id,
  );
  site.talks.tool(E, 'card_chat_add', { card: secret.card, answer: `It says ${WORD}` }, 'c-1');
  notes.push(
    { id: NOTE, type: 'note', title: `${WORD} note`, content: `${WORD} note\nIn it ${WORD}`, tags: [`${WORD} tag`] },
    { id: 'open1234', type: 'note', title: 'Shopping', content: 'Shopping\nmilk', tags: [] },
  );
  const { store, cleanup } = tempStore();
  t.after(cleanup);
  const cfg = { AUTH_ADMIN_URL: site.base, AUTH_ADMIN_TOKEN: ADMIN },
    fresh = () => freshBoards(store, cfg, { log: quiet }),
    readNotes = () => store.replaceSource('pieces', notesGraph({ pieces: notes }));
  const app = createApp(store, {
    token: TOKEN,
    freshen: fresh,
    readBoards: fresh,
    deskToken: ADMIN,
    boards: makeBoards({ url: site.base, token: ADMIN }),
  });
  await new Promise((r) => app.listen(0, '127.0.0.1', r));
  t.after(() => app.close());
  const at = `http://127.0.0.1:${app.address().port}`;
  const post = async (path, body, token = TOKEN) =>
    (
      await fetch(at + path, {
        method: 'POST',
        headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
        body: JSON.stringify(body),
      })
    ).text();
  const call = (name, args = {}) =>
    post('/mcp', { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } });
  readNotes();
  await fresh();
  return { ...site, board, outer, secret, plain, twin, stack, wish, store, fresh, readNotes, call, post };
}

/** The calls for each tool, about everything that's closed and what's beside it. */
function callsOf(w) {
  const cards = [w.secret.card, w.twin, 'ask', 'log', 'log2', w.stack, w.plain.card],
    each = (more = {}) => cards.map((card) => ({ board: w.board, card, ...more })),
    art = w.secret.artifact,
    cord = (from, out, to, i) => ({ from, out, to, in: i });
  return {
    hetu_card: [{}],
    artifact_guide: [{}],
    desk_docs: [{}],
    artifact_make: [
      { name: 'New', code: '<p>new</p>', board: w.board, cords: [cord(w.secret.card, 'nope', 'this', 'nope')] },
    ],
    artifact_update: [
      { artifact: art, name: 'Other' },
      { artifact: art, howto: 'Other' },
      { artifact: art, code: '<p>x</p>' },
      { artifact: art, code: '<p>x</p>', from_version: 1 },
      { artifact: art, restore_version: 9, from_version: 1 },
    ],
    artifact_test: [
      { artifact: art },
      {
        artifact: w.plain.artifact,
        card: w.plain.card,
        with: each()
          .map((x) => x.card)
          .slice(0, 5),
      },
      { artifact: art, steps: [{ in: 'nope', value: 'x' }] },
    ],
    artifact_get: [
      { artifact: art, for: 'look' },
      { artifact: art, for: 'change' },
      { artifact: art, for: 'look', version: 1 },
      { artifact: w.plain.artifact, for: 'look' },
    ],
    artifact_list: [{}],
    card_find: [{ needs: ['a card about this, to press'] }, { needs: ['untitled note', 'plain'], takes: 'text' }],
    artifact_show: [{ artifact: art }, ...each(), { artifact: art, inputs: { nope: 'x' } }],
    artifact_page: [{ view: 'v-0000000000000000', artifact: art, version: 1, part: 0 }],
    artifact_keep: [{ view: 'v-0000000000000000', state: '1' }],
    start_here: [{}],
    privacy_notice: [{}, { whole: 'privacy' }],
    board_get: [
      {},
      { board: w.board },
      { board: 'nowhere' },
      { board: w.outer },
      { board: w.outer, card: 'folded' },
      ...each(),
    ],
    board_make: [
      { name: 'Copy', cards: [{ key: 'a', kind: 'artifact', artifact: art }] },
      { name: 'Copy', cards: [{ key: 'a', kind: 'note', note: NOTE }] },
    ],
    access_ask: [{ refusal: 'x', why: 'x' }, {}],
    board_send: [{ sent: 'x' }, {}],
    card_howto: [{ artifact: art }, ...each()],
    card_check: each(),
    board_performance: [{}, { board: w.board }, { board: w.board, since: '2020-01-01' }, { board: w.outer }],
    board_selected: [{}, { around: true }],
    board_view: [{}],
    board_picture: [...each(), { note: NOTE }],
    web_page_read: each(),
    card_working: each({ note: 'Work' }),
    board_working: each({ tasks: [{ task: 'Work', card: w.secret.card }] }),
    board_show: [
      { board: 'nowhere' },
      { board: w.board, cards: ['nope'] },
      { board: w.board },
      ...each({ cards: [w.secret.card] }),
    ],
    view_ask: [
      { board: 'nowhere', why: 'x' },
      { board: w.board, cards: ['nope'], why: 'x' },
      { board: w.board, why: 'x' },
      ...each({ cards: [w.secret.card], why: 'x' }),
    ],
    card_tools: [{}],
    card_use: each({ inputs: { q_in: 'x' } }),
    computer_performance: [{}],
    plan_usage: [{}],
    computer_tools: [{}],
    computer_use: [{ tool: 'x', inputs: {} }],
    app_tools: [{}],
    app_use: [{ tool: 'x', inputs: {} }, ...each().map((inputs) => ({ tool: 'x/look_up', inputs })), { use: 'x' }],
    board_add_card: [
      { board: w.board, kind: 'artifact', artifact: art },
      { board: w.board, kind: 'note', note: NOTE },
      { board: w.board, kind: 'ai', prompt: 'x', cords: [cord(w.secret.card, 'nope', 'this', 'text')] },
    ],
    board_set_card: [...each({ prompt: 'x' }), ...each({ title: 'x' })],
    board_swap_card: [...each({ artifact: w.plain.artifact }), ...each({ artifact: art, different: true })],
    card_history: [
      { artifact: w.plain.artifact, before: art },
      { artifact: art, before: w.plain.artifact },
      { artifact: art, before: w.plain.artifact, undo: true },
    ],
    card_saves: [...each(), ...each({ version: 1 }), ...each({ ask: true, why: 'x' })],
    video_make: each(),
    video_get: each(),
    file_get: [...each(), { note: NOTE }],
    note_add_files: [{ files: [{ name: 'a.png', size: 5 }] }],
    board_card_look: each({ icon: 'lamp' }),
    board_stack: [
      { board: w.board, stack: w.stack, outlets: [{ card: w.secret.card, name: 'nope' }] },
      { board: w.board, stack: w.stack, shows: w.secret.card },
      { board: w.board, cards: ['ask', 'log'], name: 'Two' },
    ],
    board_look: [{ board: w.board, icon: 'lamp' }],
    board_pin: [{ board: w.board }, { board: w.board, pinned: false }, { board: w.board, before: w.board }],
    board_cords: [
      { board: w.board, plug: [cord(w.secret.card, 'nope', w.plain.card, 'x')] },
      { board: w.board, plug: [cord(w.plain.card, 'y', 'ask', 'nope')] },
      { board: w.board, unplug: [cord(w.secret.card, 'q_out', w.plain.card, 'x')] },
      { board: w.board, plug: [cord(w.plain.card, 'y', 'text', 'text')] },
    ],
    card_chat: [...each(), { since: '2020-01-01T00:00:00Z' }],
    card_chat_add: each({ answer: 'Hello' }),
    pending_messages: [{}, { board: w.board }],
    wish_take: w.wish.map((wish) => ({ wish })),
    wish_done: w.wish.map((wish) => ({ wish, answer: 'Done' })),
    wish_plan: w.wish.map((wish) => ({ wish, cards: [{ name: 'x', how: 'change', id: art }] })),
    wish_plant: [
      { board: w.board, words: 'Something to see this with', place: { x: 0, y: 0 } },
      { board: w.board, words: 'Something to see this with', place: { cord: cord('nope', 'x', 'text', 'text') } },
    ],
    wish_comment: w.wish.map((wish) => ({ wish, words: 'Something about it' })),
    feedback_send: [{ kind: 'idea', text: 'x' }],
    feedback_list: [{}],
    feedback_get: [{ ticket: 'x' }],
    board_move_cards: [
      { board: w.board, cards: [w.secret.card], to: 'nowhere' },
      ...[w.secret.card, w.twin, 'ask', 'log', w.stack, w.plain.card, 'text'].map((card) => ({
        board: w.board,
        cards: [card],
        to: w.outer,
      })),
    ],
    // Last, since they take cards off.
    board_remove_card: each(),
  };
}
const GRAPH = (w) => ({
  search: [{ query: WORD }, { query: 'Untitled note' }, { query: 'Shopping' }],
  get_node: [
    `pieces:note:${NOTE}`,
    `desk:card:${w.secret.card}`,
    'desk:card:ask',
    'desk:card:log',
    `desk:board:${w.board}`,
    `desk:artifact:${w.secret.artifact}`,
  ].map((id) => ({ id })),
  find_path: [
    { from: `desk:card:${w.secret.card}`, to: `desk:board:${w.board}` },
    { from: 'ask', to: 'Shopping' },
  ],
  list_nodes: ['card', 'note', 'board', 'artifact', 'tag'].map((type) => ({ type })),
  graph_stats: [{}],
});
const said = (text) => text.toLowerCase().includes(WORD.toLowerCase()) || /q_(in|out)\b/.test(text);
/** An agent's own words come back in a refusal, so the word is only looked for where it wasn't sent. */
async function leaks(w, calls) {
  const out = new Set();
  for (const [name, all] of Object.entries(calls))
    for (const args of all) {
      const text = await w.call(name, args),
        sent = JSON.stringify(args);
      assert.ok(!text.includes('Internal error'), `${name} ${sent}: ${text}`);
      const heard = text.replace(/\\"/g, '"').replaceAll(sent, '');
      if (said(name === 'board_cords' && args.unplug ? heard.replace(/q_out/g, '') : heard)) out.add(name);
    }
  return [...out].sort();
}

test('what a sensitive card holds is in no answer of any tool, nor in the graph', async (t) => {
  const w = await world(t),
    calls = callsOf(w);
  assert.deepEqual(
    BOARD_TOOLS.map((x) => x.name).filter((x) => !calls[x]),
    [],
    'every tool has its calls here',
  );
  // The word is there to be found, before the cards are marked.
  const { artifact_get, artifact_list, board_get, card_chat, card_howto, pending_messages } = calls;
  assert.deepEqual(
    await leaks(w, { artifact_get, artifact_list, board_get, card_chat, card_howto, pending_messages, ...GRAPH(w) }),
    [
      'artifact_get',
      'artifact_list',
      'board_get',
      'card_chat',
      'card_howto',
      'find_path',
      'get_node',
      'list_nodes',
      'pending_messages',
      'search',
    ],
  );
  w.desk.locks.set(E, [w.secret.card, 'ask', 'log'], true);
  assert.deepEqual(await leaks(w, { ...GRAPH(w), ...calls }), []);
  // Nor in the file the graph is kept in, or after a copy of the notes that was asked for before the mark.
  w.readNotes();
  await w.fresh();
  assert.deepEqual(await leaks(w, GRAPH(w)), []);
  assert.ok(!said(JSON.stringify(w.store.snapshot())));
});

test('a closed card is its kind and what it’s joined to, the same for every way to ask', async (t) => {
  const w = await world(t);
  w.desk.locks.set(E, [w.secret.card], true);
  const { board } = JSON.parse(JSON.parse(await w.call('board_get', { board: w.board })).result.content[0].text),
    one = board.cards.find((c) => c.id === w.secret.card);
  assert.deepEqual(Object.keys(one).sort(), ['id', 'in_stack', 'kind', 'private', 'sensitive']);
  assert.equal(board.cards.find((c) => c.id === w.twin).title, undefined, 'the same code on another card');
  assert.ok(board.cords.some((c) => c.from === w.secret.card && c.to === w.plain.card && !c.out && !c.in));
  assert.equal(board.cards.find((c) => c.id === 'log').title, `${WORD} note`, 'the others are read as before');
  w.desk.locks.set(E, [w.secret.card], false);
  assert.match(await w.call('artifact_get', { artifact: w.secret.artifact, for: 'look' }), new RegExp(WORD));
});

test('a locked card is read as before and not changed', async (t) => {
  const w = await world(t);
  w.desk.locks.set(E, [w.secret.card], 'locked');
  assert.match(await w.call('artifact_get', { artifact: w.secret.artifact, for: 'look' }), new RegExp(WORD));
  assert.match(await w.call('artifact_update', { artifact: w.secret.artifact, name: 'Other' }), /only Fran changes it/);
  assert.match(await w.call('board_get', { board: w.board, card: w.secret.card }), new RegExp(WORD));
});

test('what a private card gave to others is closed, in every tool, and stays so when the cord is pulled', async (t) => {
  const w = await world(t);
  w.desk.locks.set(E, [w.secret.card, 'ask', 'log'], 'private');
  await w.made.keep(E, w.plain.card, { state: JSON.stringify({ got: WORD }) });
  await w.made.keep(E, w.plain.card, { out: { name: 'y', text: `${WORD} on` } });
  await w.made.keep(E, w.plain.card, { problem: `Error: ${WORD}`, version: 1 });
  const { artifact_get, board_get, card_check, card_chat, artifact_show, board_selected } = callsOf(w),
    some = { artifact_get, board_get, card_check, card_chat, artifact_show, board_selected };
  assert.deepEqual(await leaks(w, some), []);
  const b = w.desk.list(E).find((x) => x.id === w.board);
  b.layout.cables = [];
  assert.equal(
    (
      await w.desk.locks.during(
        () => {},
        () => w.desk.put(E, w.board, b),
      )
    ).status,
    200,
  );
  assert.deepEqual(await leaks(w, some), []);
  // Its name and its code stay open: only what it was given is closed.
  assert.match(await w.call('artifact_get', { artifact: w.plain.artifact, for: 'look' }), /<p>plain/);
});

test('it stays closed when the card is closed, and an older copy of the boards doesn’t take the newer one’s place', async (t) => {
  const w = await world(t);
  w.desk.locks.set(E, [w.secret.card], true);
  const b = w.desk.list(E).find((x) => x.id === w.board),
    off = new Set([w.secret.card, w.twin]);
  b.layout.panes = b.layout.panes.filter((p) => !off.has(p.id));
  b.layout.cables = b.layout.cables.filter((c) => !off.has(c.from) && !off.has(c.to));
  assert.equal(
    (
      await w.desk.locks.during(
        () => {},
        () => w.desk.put(E, w.board, b),
      )
    ).status,
    200,
  );
  assert.ok(!said(await w.call('artifact_get', { artifact: w.secret.artifact, for: 'look' })));
  w.store.replaceSource('desk', { nodes: [], at: 2000, closed: ['pieces:note:x'] });
  w.store.replaceSource('desk', { nodes: [{ id: 'desk:card:old', type: 'card', label: 'Old' }], at: 1000, closed: [] });
  assert.equal(w.store.getNode('desk:card:old') !== null, false);
});

test('the desk says that something was closed, and the graph has let go of it when it answers', async (t) => {
  const w = await world(t);
  w.desk.locks.set(E, ['log'], true);
  assert.match(await w.post('/api/boards', {}, TOKEN), /Not here/);
  assert.match(await w.post('/api/boards', {}, ADMIN), /"ok":true/);
  assert.equal(w.store.getNode(`pieces:note:${NOTE}`), null);
  assert.ok(w.store.getNode('pieces:note:open1234'));
});

test('the desk isn’t told ok when the graph has a copy that looks newer, so it says it again', async (t) => {
  const w = await world(t);
  w.store.replaceSource('desk', { nodes: [], at: Date.now() + 60_000 });
  w.desk.locks.set(E, ['log'], true);
  assert.match(await w.post('/api/boards', {}, ADMIN), /couldn’t be read/);
});

test('listing the artifacts looks up what’s closed once, however many there are', async (t) => {
  const w = await world(t);
  w.desk.locks.set(E, [w.secret.card], true);
  w.desk.onClosing(() => {}); // it looks on every change by itself (auth/src/boards/opened-again.js), before the list is asked for
  const { privates } = w.desk.locks;
  let asked = 0;
  w.desk.locks.privates = (...a) => (asked++, privates(...a));
  const count = async () => {
    // Something written, so it's worked out again and not taken from what was kept (auth/src/boards/once.js).
    for (const kind of ['private', '']) w.desk.locks.set(E, ['log'], kind);
    asked = 0;
    await w.call('artifact_list', {});
    return asked;
  };
  const few = await count();
  for (let i = 0; i < 5; i++) await w.call('artifact_make', { name: `More ${i}`, code: '<p>more</p>' });
  assert.ok(few > 0);
  assert.equal(await count(), few);
});
