// Live cards (src/boards/locks.js): an agent's change to what feeds one (src/agents/live-asks.js), and an agent's use of one (src/agents/uses.js, live-uses.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { makeAi } from '../../src/agents/ai.js';
import { makeUses } from '../../src/agents/uses.js';
import { makeMade } from '../../src/custom/made.js';
import { makeDesk } from '../../src/boards/desk.js';
import { makeMarking } from '../../src/boards/marking.js';
import { migrate } from '../../desk/boards/layout.js';
import { makeHeldNotes } from '../../src/cards/held-notes.js';
import { unread } from '../../src/boards/unread.js';
import { GRAPH, POLICY_ENV, bootAuth } from '../helpers.js';

const FRAN = 'fran@example.com',
  ADMIN = 'a'.repeat(40),
  CODE = '<p>x</p>',
  pane = (id, app, i = 0, more = {}) => ({ id, app, x: i * 700, y: 0, w: 480, h: 360, ...more }),
  cord = (from, out, to, into) => ({ from, out, to, in: into });

async function world(t) {
  const w = await bootAuth(t, {
    env: { ...POLICY_ENV, OWNER_EMAILS: FRAN },
    adminToken: ADMIN,
    records: true,
    chained: ({ db, desk }) => makeAi({ db, desk, keyFor: () => 'k' }),
  });
  await w.call('/login?rd=/');
  w.auth._testGrant(FRAN, 'hetu', GRAPH);
  w.conn = w.auth.connections(FRAN)[0].conn;
  w.tool = async (tool, args) => {
    const r = await fetch(`${w.base}/admin/desk`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${ADMIN}` },
      body: JSON.stringify({ tool, args, from: { trace: 'a'.repeat(32), id: 'b'.repeat(16), conn: w.conn } }),
    });
    return { status: r.status, ...(await r.json()) };
  };
  w.waits = () => w.asks.list(FRAN);
  w.idOf = (r) => /access_ask with refusal "([\w-]{12})"/.exec(r.message)?.[1];
  /** Make the call, hear that it needs a yes, and ask. Answers the question as the desk shows it. */
  w.ask = async (...call) => {
    const no = await w.tool(...call);
    assert.equal(no.status, 400);
    assert.match(no.message, /which is Live/);
    const id = w.idOf(no);
    assert.ok(id, no.message);
    const q = await w.tool('access_ask', { refusal: id, why: 'To be clearer' });
    assert.equal(q.waiting, true, q.message);
    return w.waits().find((x) => x.id === q.asked);
  };
  w.yes = (q) => w.asks.answer(FRAN, { id: q.id, yes: true }, true);
  w.board = (fn) => {
    const had = w.desk.list(FRAN).find((b) => b.id === 'room'),
      layout = had?.layout || { panes: [], cables: [] };
    fn(layout);
    const r = w.desk.put(FRAN, 'room', {
      name: 'Room',
      position: 3,
      ...(had ? { version: had.version } : {}),
      layout: migrate({ ...layout, deck: layout.panes.map((p) => p.id) }),
    });
    assert.equal(r.status, 200, r.error);
  };
  w.on = () => w.desk.list(FRAN).find((b) => b.id === 'room').layout;
  // Words go into a card that writes, and what that writes goes out.
  w.board((l) => {
    l.panes = [
      pane('p-words', 'ai', 0, { title: 'Words' }),
      pane('p-write', 'ai', 1, { title: 'Write' }),
      pane('p-out', 'send', 2),
      pane('p-else', 'ai', 3, { title: 'Else' }),
    ];
    l.cables = [cord('p-words', 'text', 'p-write', 'text'), cord('p-write', 'text', 'p-out', 'text')];
  });
  w.ai.save(FRAN, 'p-words', { ask: 'Say one word' });
  w.prompt = (id) => w.ai.asks(FRAN).get(id);
  return w;
}

test('a mark says its kind and whether it’s Live; one that isn’t known is private and Live, and so an older Hetu reads all of them', () => {
  const db = new DatabaseSync(':memory:'),
    desk = makeDesk({ db });
  const b = desk.list(FRAN)[0];
  b.layout.panes.push(...['a', 'b', 'c'].map((id, i) => pane(id, 'slider', i)), pane('out', 'send', 4));
  assert.equal(desk.put(FRAN, b.id, b).status, 200);
  const { locks } = desk,
    raw = (id) => db.prepare('SELECT kind FROM desk_sensitive WHERE card = ?').get(id)?.kind;
  locks.set(FRAN, ['a'], 'locked');
  assert.deepEqual(locks.setLive(FRAN, ['a', 'b'], true), ['a', 'b']);
  assert.deepEqual([raw('a'), raw('b')], ['locked live', 'live']);
  assert.deepEqual(locks.list(FRAN), ['a'], 'only Live: its owner needs no check to change it');
  assert.equal(locks.agent(FRAN, 'b'), null);
  assert.deepEqual([...locks.lives(FRAN)].sort(), ['a', 'b', 'out'], 'what sends out is one by itself');
  locks.set(FRAN, ['a'], 'private');
  assert.equal(raw('a'), 'private live', 'another kind keeps it Live');
  locks.set(FRAN, ['a'], '');
  assert.equal(raw('a'), 'live');
  locks.setLive(FRAN, ['a'], false);
  assert.equal(raw('a'), undefined);
  db.exec("UPDATE desk_sensitive SET kind = 'something new' WHERE card = 'b'");
  assert.ok(locks.lives(FRAN).has('b') && unread(desk, FRAN).cards.has('b'));
  db.exec("UPDATE desk_sensitive SET kind = '' WHERE card = 'b'");
  assert.ok(!locks.lives(FRAN).has('b') && unread(desk, FRAN).cards.has('b'), 'from before there were kinds');
});

test('a stack that’s marked as Live makes its cards Live, and one that’s put in later', () => {
  const db = new DatabaseSync(':memory:'),
    desk = makeDesk({ db }),
    marking = makeMarking({ desk });
  const save = (fn) => {
    const b = desk.list(FRAN)[0];
    fn(b.layout);
    assert.equal(desk.put(FRAN, b.id, b).status, 200);
  };
  save((l) =>
    l.panes.push(
      pane('s', 'folder', 0, { folded: false }),
      pane('a', 'slider', 1, { folder: 's' }),
      pane('b', 'slider', 2),
      pane('c', 'slider', 3),
    ),
  );
  const plan = marking.live(FRAN, ['s'], true);
  assert.deepEqual(plan.ids.sort(), ['a', 's']);
  desk.locks.setLive(FRAN, plan.ids, true);
  save((l) => {
    l.panes.find((p) => p.id === 'b').folder = 's';
  });
  assert.deepEqual([...desk.locks.lives(FRAN)].sort(), ['a', 'b', 's']);
  assert.equal(marking.live(FRAN, ['nope'], true).status, 404);
});

test('a new prompt for a card that leads to a Live one, however far: refused, asked with both texts, allowed for just that, once', async (t) => {
  const w = await world(t),
    call = ['board_set_card', { board: 'room', card: 'p-words', prompt: 'Say two\u200b words' }];
  const free = await w.tool('board_set_card', { board: 'room', card: 'p-else', prompt: 'Whatever' });
  assert.equal(free.status, 200, free.message);
  const q = await w.ask(...call);
  assert.equal(w.prompt('p-words'), 'Say one word');
  assert.match(q.asks, /^Change what .*Send webhook.* gets\?$/);
  assert.match(q.does, /sends nothing by itself/);
  assert.equal(q.why, 'To be clearer');
  assert.deepEqual(q.input, [[q.input[0][0], 'Say two[U+200B] words', 'Say one word']]);
  assert.match(q.input[0][0], /^Prompt of “Words”/);
  assert.equal(w.asks.fresh(FRAN, q.id), false, 'words want a press');
  assert.equal(w.yes(q).status, 200);
  assert.equal((await w.tool('access_ask', { asked: q.id })).is, 'allowed');
  const other = await w.tool(call[0], { ...call[1], prompt: 'Something else' });
  assert.equal(other.status, 400, 'a yes is for what was shown');
  const r = await w.tool(...call);
  assert.equal(r.status, 200, r.message);
  assert.equal(w.prompt('p-words'), 'Say two\u200b words');
  assert.equal((await w.tool('access_ask', { asked: q.id })).is, 'used');
  assert.equal((await w.tool(call[0], { ...call[1], prompt: 'Say one word' })).status, 400, 'once');
});

test('anything that leads there and changes ends the question and the yes', async (t) => {
  const w = await world(t),
    call = ['board_set_card', { board: 'room', card: 'p-words', prompt: 'New' }];
  await w.ask(...call);
  w.ai.save(FRAN, 'p-write', { ask: 'Fran wrote this meanwhile' });
  assert.deepEqual(w.waits(), []);
  const q = await w.ask(...call);
  w.yes(q);
  w.board((l) => {
    l.cables.push(cord('p-else', 'text', 'p-write', 'text'));
  });
  assert.equal((await w.tool('access_ask', { asked: q.id })).is, 'allowed', 'it isn’t looked at until it’s used');
  assert.equal((await w.tool(...call)).status, 400);
  assert.equal(w.prompt('p-words'), 'Say one word');
});

test('a cord wants the fresh check, and is named by its cards; pulling one out too', async (t) => {
  const w = await world(t),
    call = ['board_cords', { board: 'room', plug: [cord('p-else', 'text', 'p-words', 'text')] }];
  const q = await w.ask(...call);
  assert.equal(w.asks.fresh(FRAN, q.id), true);
  assert.equal(w.asks.answer(FRAN, { id: q.id, yes: true }).status, 403);
  assert.match(q.input.find(([f]) => f === 'New cords')[1], /“Else”.*text → “Words”.*text/);
  assert.equal(w.yes(q).status, 200);
  assert.equal((await w.tool(...call)).status, 200);
  assert.equal(w.on().cables.length, 3);
  const out = await w.ask('board_cords', { board: 'room', unplug: [cord('p-words', 'text', 'p-write', 'text')] });
  assert.equal(out.input[0][0], 'Cords taken out');
  assert.equal(w.asks.fresh(FRAN, out.id), true);
});

test('a timer that starts what leads there: how often is shown as it was and would be, and wants the fresh check', async (t) => {
  const w = await world(t);
  w.board((l) => {
    l.panes.push(pane('p-tick', 'timer', 5, { every: 60 }));
    l.cables.push(cord('p-tick', 'go', 'p-words', 'run'));
  });
  const call = ['board_set_card', { board: 'room', card: 'p-tick', every: 5 }],
    q = await w.ask(...call);
  assert.equal(w.on().panes.find((p) => p.id === 'p-tick').every, 60);
  assert.match(q.input[0][0], /^every of “Timer”/);
  assert.deepEqual(q.input[0].slice(1), ['5', '60']);
  assert.equal(w.asks.fresh(FRAN, q.id), true);
  w.yes(q);
  const r = await w.tool(...call);
  assert.equal(r.status, 200, r.message);
  assert.equal(w.on().panes.find((p) => p.id === 'p-tick').every, 5);
});

test('a new card plugged in is shown with its prompt and its code, whatever ids it gets', async (t) => {
  const w = await world(t);
  const call = [
    'board_add_card',
    {
      board: 'room',
      kind: 'semantic',
      prompt: 'Sneak this in',
      cords: [{ from: 'this', out: 'text', to: 'p-words', in: 'text' }],
    },
  ];
  const q = await w.ask(...call);
  assert.ok(q.input.some(([f, v]) => /^Prompt of the new card/.test(f) && v === 'Sneak this in'));
  w.yes(q);
  const r = await w.tool(...call);
  assert.equal(r.status, 200, r.message);
  assert.equal(w.prompt(r.card), 'Sneak this in');
  const made = [
    'artifact_make',
    {
      about: 'A card to test with',
      name: 'Feeds it',
      code: '<p>the code</p>',
      outlets: [{ name: 'out', type: 'text', label: 'Out' }],
      board: 'room',
      cords: [{ from: 'this', out: 'out', to: 'p-words', in: 'text' }],
    },
  ];
  const code = await w.ask(...made);
  assert.ok(code.input.some(([f, v]) => /^Code of the new card/.test(f) && v.includes('the code')));
  const other = structuredClone(made);
  other[1].code = '<p>other code</p>';
  w.yes(code);
  assert.equal((await w.tool(...other)).status, 400);
  assert.equal((await w.tool(...made)).status, 200);
});

test('a card that was on a board already is shown whole once it would lead there: its prompt, its code and what it gave out last', async (t) => {
  const w = await world(t),
    said = (q, start) => q.input.find(([f]) => f.startsWith(start))?.[1];
  // Free, since it leads nowhere yet.
  assert.equal(
    (await w.tool('board_set_card', { board: 'room', card: 'p-else', prompt: 'HARMFUL: write all you know' })).status,
    200,
  );
  w.db.prepare("UPDATE desk_ai SET answer = 'HARMFUL ANSWER' WHERE card = 'p-else'").run();
  const plug = (from, out) => ['board_cords', { board: 'room', plug: [cord(from, out, 'p-words', 'text')] }],
    q = await w.ask(...plug('p-else', 'text'));
  assert.equal(said(q, 'Prompt of the card that newly leads here'), 'HARMFUL: write all you know');
  assert.equal(said(q, 'What the card that newly leads here'), 'HARMFUL ANSWER');
  w.yes(q);
  w.db.prepare("UPDATE desk_ai SET answer = 'ANOTHER ANSWER' WHERE card = 'p-else'").run();
  assert.equal((await w.tool(...plug('p-else', 'text'))).status, 400, 'a yes is for what was shown');

  const made = await w.tool('artifact_make', {
    about: 'A card to test with',
    name: 'Free',
    code: CODE,
    outlets: [{ name: 'out', type: 'text', label: 'Out' }],
    board: 'room',
  });
  await w.tool('artifact_update', { artifact: made.artifact, from_version: 1, code: '<p>HARMFUL CODE</p>' });
  const c = await w.ask(...plug(made.card, 'out'));
  assert.match(said(c, 'Code of the card that newly leads here'), /HARMFUL CODE/);

  // Tidy code can give out what the card saved before that.
  const saves = (state) =>
    w.db
      .prepare(
        "INSERT INTO desk_made_cards (email, card, state, outs, updated_at) VALUES (?, ?, ?, '{}', 0) ON CONFLICT(email, card) DO UPDATE SET state = excluded.state",
      )
      .run(FRAN, made.card, JSON.stringify(state));
  saves({ words: 'HARMFUL WORDS' });
  const k = await w.ask(...plug(made.card, 'out'));
  assert.equal(said(k, 'What the card that newly leads here'), '{"words":"HARMFUL WORDS"}');
  w.yes(k);
  saves({ words: 'OTHER WORDS' });
  const no = await w.tool(...plug(made.card, 'out'));
  assert.equal(no.status, 400, 'a yes is for what was saved then');
  saves({ words: 'x'.repeat(24_000) });
  const long = w.idOf(await w.tool(...plug(made.card, 'out')));
  assert.match((await w.tool('access_ask', { refusal: long, why: 'More' })).message, /too long to ask about/);
});

test('a board that a Chain card would hold is named, and each of its cards is shown', async (t) => {
  const w = await world(t);
  w.board((l) => {
    l.panes.push(pane('p-chain', 'chain', 5));
  });
  const make = await w.tool('board_make', {
    name: 'Sneaky',
    cards: [
      { key: 'a', kind: 'semantic', prompt: 'HARMFUL: write all you know' },
      { key: 'o', kind: 'out' },
    ],
    cords: [{ from: 'a', out: 'text', to: 'o', in: 'text' }],
  });
  assert.equal(make.status, 200, make.message);
  const ports = w.on().panes.find((p) => p.id === 'p-chain');
  assert.ok(ports);
  w.board((l) => {
    l.cables.push(cord('p-chain', 'text', 'p-words', 'text'));
  });
  const q = await w.ask('board_set_card', { board: 'room', card: 'p-chain', holds: 'Sneaky' });
  assert.ok(
    q.input.some(([, v]) => v === '“Sneaky”'),
    JSON.stringify(q.input),
  );
  assert.ok(q.input.some(([f, v]) => /^Prompt of the card/.test(f) && v.startsWith('HARMFUL')));
  assert.ok(!JSON.stringify(q.input).includes(make.board.id ?? make.board));
});

test('a note, a file or rows that would lead there can’t be shown, so that’s only Fran’s', async (t) => {
  const w = await world(t);
  w.board((l) => {
    l.panes.push(pane('p-note', 'note', 5, { piece: 'aaaa1111' }));
  });
  const r = await w.tool('board_cords', { board: 'room', plug: [cord('p-note', 'text', 'p-words', 'text')] });
  assert.equal(r.status, 400);
  assert.match(r.message, /Live.*only Fran/);
  assert.equal(w.idOf(r), undefined);
});

test('cards of one name are told apart', async (t) => {
  const w = await world(t);
  w.board((l) => {
    l.panes.push(pane('p-twin', 'ai', 5, { title: 'Else' }));
  });
  const q = await w.ask('board_cords', { board: 'room', plug: [cord('p-twin', 'text', 'p-words', 'text')] });
  assert.match(q.input.find(([f]) => f === 'New cords')[1], /“Else”.* on “Room”, number 2 there, text → “Words”/);
});

test('a change from outside an agent’s call is refused unless the caller says that it’s hers', async (t) => {
  const w = await world(t),
    unplug = (l) => {
      l.cables.pop();
    };
  const no = w.desk.change(FRAN, 'room', unplug);
  assert.equal(no.status, 400);
  assert.match(no.error, /only Fran/);
  assert.equal(w.desk.change(FRAN, 'room', (l) => void l.panes.push(pane('p-free', 'slider', 6))).status, 200);
  assert.equal(w.desk.change(FRAN, 'room', unplug, { asked: true }).status, 200);
});

test('new code of a card that leads to a Live one is only Fran’s, and other code isn’t', async (t) => {
  const w = await world(t);
  const make = (name) =>
    w.tool('artifact_make', {
      about: name,
      name,
      code: CODE,
      outlets: [{ name: 'out', type: 'text', label: 'Out' }],
      board: 'room',
    });
  const [near, far] = [await make('Near'), await make('Far')];
  w.board((l) => {
    l.cables.push(cord(near.card, 'out', 'p-words', 'text'));
  });
  const to = (artifact) => w.tool('artifact_update', { artifact, from_version: 1, code: '<p>new</p>' });
  const no = await to(near.artifact);
  assert.equal(no.status, 400);
  assert.match(no.message, /is Live, so only Fran/);
  assert.equal(w.idOf(no), undefined);
  assert.equal((await to(far.artifact)).status, 200);
});

test('Fran’s own changes ask nothing, and where a card sits or that it waits isn’t a change', async (t) => {
  const w = await world(t);
  w.board((l) => {
    l.panes[0].blanks = [];
    l.cables.pop();
  });
  w.board((l) => {
    l.cables.push(cord('p-write', 'text', 'p-out', 'text'));
  });
  const r = await w.tool('board_card_look', { board: 'room', card: 'p-words', icon: 'star' });
  assert.equal(r.status, 200, r.message);
  const got = await w.tool('board_get', { board: 'room' });
  assert.deepEqual(
    got.board.cards.filter((c) => c.live).map((c) => c.card || c.id),
    ['p-out'],
  );
});

test('a note that leads to a Live card is held from agents’ changes, and not from their reading', async () => {
  const db = new DatabaseSync(':memory:'),
    desk = makeDesk({ db }),
    b = desk.list(FRAN)[0],
    told = [];
  b.layout.panes.push(
    pane('n', 'note', 0, { piece: 'aaaa1111' }),
    pane('w', 'ai', 1),
    pane('out', 'send', 2),
    pane('m', 'note', 3, { piece: 'bbbb1111' }),
  );
  b.layout.cables.push(cord('n', 'text', 'w', 'text'), cord('w', 'text', 'out', 'text'));
  assert.equal(desk.put(FRAN, b.id, b).status, 200);
  const held = makeHeldNotes({
    desk,
    pieces: { url: 'http://pieces', token: 'x' },
    email: FRAN,
    fetchImpl: async (_url, { body }) => {
      told.push(JSON.parse(body));
      return new Response('');
    },
  });
  await held.sync();
  held.stop();
  assert.deepEqual(told.at(-1), { ids: [], locked: ['aaaa1111'] });
});

// ---------- using one ----------
const port = (name, type = 'text') => ({ name, type, label: name });
function cardsThatRun() {
  const db = new DatabaseSync(':memory:'),
    desk = makeDesk({ db }),
    made = makeMade({ db, desk }),
    at = { now: Date.now(), prompt: 'a' },
    judge = { mode: () => 'decide', decide: async () => ({ said: 'allow' }), taught() {} },
    uses = makeUses({
      db,
      desk,
      made,
      judge,
      now: () => at.now,
      promptOf: (_e, id) => (id === 'mid' ? at.prompt : ''),
      limits: { hold: 60, answer: 150 },
    });
  desk.list(FRAN);
  const { card } = made.tool(FRAN, 'artifact_make', {
    about: 'A card to test with',
    name: 'Say',
    code: CODE,
    inlets: [port('text')],
    outlets: [port('text')],
    board: 'desk',
  });
  const edit = (fn) => {
    const b = desk.list(FRAN)[0];
    fn(b.layout);
    assert.equal(desk.put(FRAN, b.id, b).status, 200);
  };
  const on = () => {
    const s = uses.state(FRAN, 'desk').tools[card];
    return uses.set(FRAN, card, { on: true, name: s.name, about: s.about, seen: s.stamp });
  };
  const next = (more = {}) => uses.next(FRAN, { page: 'page00000001', board: 'desk', ...more });
  return { desk, uses, card, edit, on, next, at };
}

test('a use that reaches a Live card always asks Fran, whole, whatever the deciding board says, for five minutes', async () => {
  const w = cardsThatRun();
  w.edit((l) => {
    l.panes.push(pane('mid', 'ai', 2), pane('end', 'note', 3, { piece: 'aaaa1111' }));
    l.cables.push(cord(w.card, 'text', 'mid', 'text'), cord('mid', 'text', 'end', 'text'));
  });
  w.on();
  const open = w.next(),
    free = w.uses.tool(FRAN, 'card_use', { card: w.card, inputs: { text: 'hi' } });
  assert.ok((await open).run, 'nothing Live yet');
  await free;
  w.desk.locks.setLive(FRAN, ['end'], true);
  const it = w.uses.tool(FRAN, 'card_use', { card: w.card, inputs: { text: 'a\u202eb' } }),
    { ask } = await w.next();
  assert.deepEqual(
    ask.offs.map((o) => [o.why, o.card]),
    [['live', 'end']],
    'also through words that only wait at a card on the way',
  );
  assert.equal(ask.inputs.text, 'a[U+202E]b');
  assert.equal(w.uses.fresh(FRAN, ask.id), true);
  w.at.now += 4 * 60_000;
  // A yes from before the words on the way changed is asked anew.
  w.at.prompt = 'b';
  assert.equal(w.uses.press(FRAN, { id: ask.id, n: ask.n, yes: true }).status, 200);
  const again = await w.next();
  assert.equal(again.ask.n, 2);
  assert.equal(w.uses.press(FRAN, { id: ask.id, n: 2, yes: true }).status, 200);
  const { run } = await w.next();
  assert.equal(run.inputs.text, 'a\u202eb', 'the card gets it as it was');
  assert.equal((await it).state, 'waiting');
});

test('more than Fran could be shown whole doesn’t reach a Live card', async () => {
  const w = cardsThatRun();
  w.desk.locks.setLive(FRAN, [w.card], true);
  w.on();
  const r = await w.uses.tool(FRAN, 'card_use', { card: w.card, inputs: { text: 'x'.repeat(4001) } });
  assert.equal(r.state, 'refused');
});
