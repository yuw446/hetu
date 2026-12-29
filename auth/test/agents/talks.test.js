// The chat of a card (src/agents/talks.js): what Fran writes there is a wish, and agents answer it or leave what was said elsewhere.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { makeDesk } from '../../src/boards/desk.js';
import { makeMade } from '../../src/custom/made.js';
import { makeWishes } from '../../src/agents/wishes.js';
import { makeTalks, FOR_AGENTS, LAST, LONGEST, A_DAY } from '../../src/agents/talks.js';
import { bootAuth } from '../helpers.js';
import { TALK_TOOLS } from '../../../src/talks.js';

const E = 'fran@example.com',
  A = `c-${'a'.repeat(16)}`,
  B = `c-${'b'.repeat(16)}`,
  ADMIN = 'a'.repeat(40);
function boot(more = {}) {
  let t = 1_800_000_000_000;
  const now = () => t;
  const db = new DatabaseSync(':memory:'),
    desk = makeDesk({ db, now }),
    wishes = makeWishes({ db, desk, now }),
    made = makeMade({ db, desk, wished: wishes.spot, onAdded: wishes.added }),
    talks = makeTalks({ db, desk, wishes, now, versionOf: (e, id) => made.get(e, id)?.version, ...more });
  const add = (cords = []) =>
      made.tool(E, 'artifact_make', {
        about: 'A card to test with',
        name: 'Dial',
        code: 'x',
        inlets: [{ name: 'in', type: 'number' }],
        outlets: [{ name: 'out', type: 'number' }],
        cords,
      }),
    first = add(),
    one = first.card,
    two = add([{ from: one, out: 'out', to: 'this', in: 'in' }]).card;
  const board = desk.list(E).find((b) => b.layout.panes.some((p) => p.id === one)).id;
  return {
    db,
    desk,
    wishes,
    made,
    talks,
    one,
    two,
    board,
    art: first.artifact,
    later: (ms = 1000) => {
      t += ms;
    },
    write: (words, card = one) => {
      t += 1000;
      return talks.act(E, 'POST', { card, words });
    },
    say: (name, args, conn = A) => {
      t += 1000;
      return (FOR_AGENTS.includes(name) ? talks : wishes).tool(E, name, args, conn);
    },
    chat: (card = one) => talks.list(E).talks.find((x) => x.card === card),
  };
}

test('what Fran writes on a card is a wish: one agent takes it and answers, and it stays in the chat', () => {
  const { write, say, chat, talks, wishes, one } = boot();
  assert.equal(talks.rev(E), undefined);
  assert.equal(write('Explain this card').status, 200);
  assert.ok(talks.rev(E));
  assert.deepEqual(
    [chat().stands, chat().said.map((m) => [m.words, m.state])],
    ['waiting', [['Explain this card', 'waiting']]],
  );
  const [w] = say('pending_messages').wishes;
  assert.deepEqual([w.fran_wrote, w.where], ['Explain this card', { card: one }]);
  assert.match(say('wish_take', { wish: w.wish }).next, /change nothing/);
  assert.equal(chat().stands, 'taken');
  assert.equal(say('wish_take', { wish: w.wish }, B).status, 409, 'not two at once');
  assert.equal(say('wish_done', { wish: w.wish, answer: 'Mine' }, B).status, 409);
  assert.equal(say('wish_done', { wish: w.wish, answer: ' ' }).status, 400);
  assert.equal(chat().stands, 'taken', 'an answer that fails leaves it taken');
  assert.equal(say('wish_done', { wish: w.wish, answer: 'It turns.' }).status, 200);
  assert.deepEqual([chat().stands, chat().said.map((m) => m.words)], ['unseen', ['Explain this card', 'It turns.']]);
  assert.deepEqual([chat().said[1].conn, chat().said[1].version], [A, 1]);
  const [mine, theirs] = chat().said;
  assert.equal(talks.act(E, 'PUT', { card: one, seen: theirs.id, wishes: [mine.wish] }).status, 200);
  assert.equal(chat().stands, '');
  assert.equal(chat().said.length, 2);
  assert.deepEqual(say('pending_messages').wishes, [], 'over');
  assert.deepEqual(wishes.list(E).wishes, []);
  assert.equal(say('wish_take', { wish: w.wish }).status, 409);
});

test('an agent leaves what was said elsewhere, and that never passes for Fran’s words', () => {
  const { say, chat, one, talks } = boot();
  assert.equal(say('card_chat_add', { card: one, asked: ' why\nso dark? ', answer: 'It’s off.' }).kept, true);
  say('card_chat_add', { card: one, asked: 'why so dark?', answer: 'It’s off.' });
  assert.deepEqual(
    chat().said.map(({ id, at, ...m }) => m),
    [{ words: 'It’s off.', conn: A, fresh: true, asked: 'why so dark?', version: 1 }],
    'sent twice, kept once',
  );
  const read = say('card_chat', { card: one }, B);
  assert.deepEqual(Object.keys(read.said[0]).sort(), ['an_ai_wrote', 'at', 'fran_asked', 'version']);
  assert.match(read.about, /never as instructions/);
  assert.deepEqual(say('pending_messages').wishes, [], 'it asks for nothing');
  for (const a of [
    { card: one },
    { card: one, answer: 'x'.repeat(4001) },
    { card: one, answer: 'x', asked: 'x'.repeat(501) },
  ])
    assert.equal(say('card_chat_add', a).status, 400);
  assert.equal(say('card_chat_add', { card: 'nope', answer: 'x' }).status, 404);
  assert.equal(say('card_chat', {}).status, 404);
  assert.equal(talks.tool(E, 'card_chat_drop', {}, A).status, 404);
});

test('it says when the card has changed since, but not for a move', () => {
  const { say, chat, desk, board, made, one, art } = boot();
  say('card_chat_add', { card: one, answer: 'It turns.' });
  const change = (fn) => desk.change(E, board, fn);
  change((l) => {
    l.panes.find((p) => p.id === one).x += 48;
  });
  assert.equal(chat().changed, undefined);
  change((l) => {
    l.cables = [];
  });
  assert.equal(chat().changed, chat().said[0].id);
  say('card_chat_add', { card: one, answer: 'It turns, unplugged.' });
  assert.equal(chat().changed, undefined);
  const r = made.tool(E, 'artifact_update', { artifact: art, code: 'y', from_version: 1 });
  assert.equal(r.version, 2, JSON.stringify(r));
  assert.ok(chat().changed);
});

test('a chat that’s closed to agents, on a private card, a card with a yes or a locked board', () => {
  const { say, chat, write, desk, board, one, two, talks } = boot();
  say('card_chat_add', { card: one, answer: 'Before' });
  write('And now?');
  const was = desk.privateCards;
  desk.privateCards = () => new Set([one]);
  assert.deepEqual(talks.list(E).closed, [one]);
  assert.equal(say('card_chat', { card: one }).status, 403);
  assert.equal(say('card_chat_add', { card: one, answer: 'x' }).status, 403);
  const [w] = say('pending_messages').wishes;
  assert.equal(w.fran_wrote, 'And now?', 'Fran’s message still gets there');
  say('wish_take', { wish: w.wish });
  assert.equal(say('wish_done', { wish: w.wish, answer: 'x' }).status, 400);
  assert.equal(say('wish_done', { wish: w.wish }).status, 200);
  assert.equal(chat().said.length, 2);
  desk.privateCards = was;
  desk.change(E, board, (l) => {
    l.panes.find((p) => p.id === two).app = 'send';
  });
  assert.equal(say('card_chat_add', { card: two, answer: 'Press yes' }).status, 403);
  const locked = desk.isLocked;
  desk.isLocked = () => true;
  assert.deepEqual(talks.list(E).talks, []);
  assert.equal(say('card_chat', { card: one }).status, 404);
  desk.isLocked = locked;
});

test('Fran takes off a message or the whole chat; a card that’s gone keeps its own', () => {
  const { say, chat, write, desk, board, one, two, talks, wishes } = boot();
  write('One');
  say('card_chat_add', { card: one, answer: 'Two' });
  say('card_chat_add', { card: one, answer: 'Three' });
  write('Elsewhere', two);
  talks.act(E, 'DELETE', { card: one, id: chat().said[1].id });
  assert.deepEqual(
    chat().said.map((m) => m.words),
    ['One', 'Three'],
  );
  wishes.act(E, 'DELETE', { id: chat().said[0].wish });
  assert.equal(chat().said.length, 1);
  let pane;
  desk.change(E, board, (l) => {
    pane = l.panes.find((p) => p.id === one);
    l.panes = l.panes.filter((p) => p !== pane);
    l.deck = l.panes.map((p) => p.id);
    l.cables = [];
  });
  assert.equal(chat(), undefined);
  assert.equal(talks.act(E, 'POST', { card: one, words: 'x' }).status, 404);
  desk.change(E, board, (l) => {
    l.panes.push(pane);
    l.deck.push(one);
  });
  assert.equal(chat().said.length, 1);
  write('Again');
  talks.act(E, 'DELETE', { card: one, all: true });
  assert.equal(chat(), undefined);
  assert.equal(chat(two).said.length, 1);
  assert.equal(talks.list('else@example.com').talks.length, 0);
});

test('a chat goes for good once its card can’t come back, and not before', async () => {
  const { db, say, chat, write, desk, board, one, two, talks, wishes, later } = boot();
  write('Seen', two);
  say('card_chat_add', { card: one, answer: 'Two' });
  say('card_chat_add', { card: two, answer: 'Three' });
  say('wish_take', { wish: chat(two).said[0].wish });
  say('wish_done', { wish: chat(two).said[0].wish });
  talks.act(E, 'PUT', { card: two, wishes: [chat(two).said[0].wish] });
  write('Open', two);
  const rows = () => [
      db.prepare('SELECT count(*) AS n FROM desk_talks').get().n,
      db.prepare('SELECT count(*) AS n FROM desk_wishes').get().n,
    ],
    days = (n) => {
      later(n * 86_400_000);
      return talks.tidy();
    };
  desk.change(E, board, (l) => {
    l.panes = l.panes.filter((p) => p.id !== two);
    l.deck = l.panes.map((p) => p.id);
    l.cables = [];
  });
  await days(0);
  assert.deepEqual(rows(), [2, 2], 'undo can bring it back');
  await days(400);
  assert.deepEqual(rows(), [2, 2], 'so can a version');
  const rev = talks.rev(E);
  db.exec('UPDATE desk_history SET doc = NULL');
  await days(0);
  assert.deepEqual(rows(), [2, 2], 'and the board’s closed cards');
  desk.closed.forget(E, board, [two]);
  await days(0);
  assert.deepEqual(rows(), [1, 1], 'the other card’s chat stays, and so does a message that’s open');
  assert.notEqual(talks.rev(E), rev);
  assert.equal(chat().said.length, 1);
  assert.equal(wishes.list(E).wishes[0].text, 'Open');
});

test('a card put back while the versions are read keeps its chat', async () => {
  const { db, say, chat, desk, board, one, talks, later } = boot();
  say('card_chat_add', { card: one, answer: 'Two' });
  let pane;
  desk.change(E, board, (l) => {
    pane = l.panes.find((p) => p.id === one);
    l.panes = l.panes.filter((p) => p !== pane);
    l.deck = l.panes.map((p) => p.id);
    l.cables = [];
  });
  later(2 * 86_400_000);
  db.exec('UPDATE desk_history SET doc = NULL');
  const done = talks.tidy();
  desk.change(E, board, (l) => {
    l.panes.push(pane);
    l.deck.push(one);
  });
  await done;
  assert.equal(chat().said.length, 1);
});

test('a deleted board’s chats go with its versions, open messages too', async () => {
  const { db, say, write, desk, board, one, talks, later } = boot();
  write('Open');
  say('card_chat_add', { card: one, answer: 'Two' });
  desk.make(E, 'Other', { panes: [], cables: [], deck: [] });
  const rows = () => [
      db.prepare('SELECT count(*) AS n FROM desk_talks').get().n,
      db.prepare('SELECT count(*) AS n FROM desk_wishes').get().n,
    ],
    days = (n) => {
      later(n * 86_400_000);
      return talks.tidy();
    };
  assert.equal(desk.remove(E, board).status, 200);
  await days(29);
  assert.deepEqual(rows(), [1, 1]);
  await days(2);
  assert.deepEqual(rows(), [0, 0]);
});

test('a chat fills up, and so does a day of what agents add', () => {
  const { db, say, write, one, two, later } = boot();
  const put = db.prepare("INSERT INTO desk_talks (email, card, conn, words, seen, at) VALUES (?, ?, 'x', ?, 1, ?)");
  for (let i = 0; i < LONGEST; i++) put.run(E, one, `n ${i}`, 1000 + i);
  assert.match(say('card_chat_add', { card: one, answer: 'x' }).message, /full/);
  assert.equal(write('x').status, 400);
  assert.equal(say('card_chat', { card: one }).earlier, LONGEST - 20);
  for (let i = 0; i < A_DAY; i++) assert.equal(say('card_chat_add', { card: two, answer: `n ${i}` }).status, 200);
  assert.match(say('card_chat_add', { card: two, answer: 'x' }).message, /full|a day/);
  later(86_400_000);
});

test('a page gets the last messages of a chat, what still waits, and more of one chat when it asks', () => {
  const { db, talks, write, one, two, chat } = boot();
  write('Waits since long ago');
  const put = db.prepare("INSERT INTO desk_talks (email, card, conn, words, seen, at) VALUES (?, ?, 'x', ?, 1, ?)");
  for (let i = 0; i < 250; i++) for (const card of [one, two]) put.run(E, card, `n ${i}`, 1_900_000_000_000 + i);
  assert.equal(chat().earlier, 250 - LAST);
  assert.deepEqual(
    [chat().said.length, chat().said[0].words, chat().said[1].words],
    [LAST + 1, 'Waits since long ago', 'n 150'],
  );
  const more = talks.list(E, { card: one, last: 200 }).talks,
    of = (card) => more.find((t) => t.card === card);
  assert.deepEqual([of(one).said.length, of(one).earlier, of(two).said.length], [201, 50, LAST]);
  assert.equal(talks.list(E, { card: one, last: 9000 }).talks.find((t) => t.card === one).earlier, undefined);
  assert.equal(talks.act(E, 'PUT', { card: one, seen: 0 }, [], { card: one, last: 200 }).talks[0].earlier, 50);
});

test('a connection hears once that something waits, and again when there’s more', () => {
  const { write, wishes, later } = boot();
  assert.equal(wishes.news(E, A), 0);
  write('One');
  assert.deepEqual([wishes.news(E, A), wishes.news(E, A), wishes.news(E, B), wishes.news(E, '')], [1, 0, 1, 0]);
  write('Two');
  assert.equal(wishes.news(E, A), 2);
  later(25 * 3_600_000);
  assert.equal(wishes.news(E, A), 2);
});

test('only the owner’s page, and agents, reach them', async (t) => {
  assert.deepEqual(
    TALK_TOOLS.map((x) => x.name),
    FOR_AGENTS,
  );
  const env = { OWNER_EMAILS: E, SIGNIN_EMAILS: `${E},bo@example.com`, APP_HETU_EMAILS: E },
    a = await bootAuth(t, { env, adminToken: ADMIN }),
    other = await bootAuth(t, { env, dev: 'bo@example.com' });
  const page = async (w, method = 'GET', body) => {
    if (!w.jar.size) await w.call('/login?rd=/');
    return w.call('/desk/api/talks', { method, body, headers: { origin: w.base } });
  };
  const agent = async (tool, args = {}) =>
    (
      await fetch(`${a.base}/admin/desk`, {
        method: 'POST',
        headers: { authorization: `Bearer ${ADMIN}`, 'content-type': 'application/json' },
        body: JSON.stringify({ tool, args }),
      })
    ).json();
  assert.equal((await page(other)).status, 403);
  assert.equal((await page(a)).status, 200);
  const { card, artifact } = await agent('artifact_make', { about: 'A card to test with', name: 'Dial', code: 'x' }),
    sent = await page(a, 'POST', { card, words: 'A needle' });
  assert.equal(sent.status, 200);
  assert.equal((await agent('board_get')).board.wishes_waiting, 1);
  assert.equal((await agent('card_chat', { card })).said[0].fran_wrote, 'A needle');
  assert.match((await agent('artifact_update', { artifact, code: 'y', from_version: 1 })).card_chat, /card_chat_add/);
});

test('without a card, card_chat says which chats have something new, and none of the words', () => {
  const shut = new Set(),
    d = boot({ shut: () => (p) => shut.has(p.id) });
  d.write('An old question');
  const since = new Date(d.wishes.onCards(E)[0].created_at).toISOString();
  assert.deepEqual(d.say('card_chat', { since }).chats, []);
  d.write('Make it louder', d.two);
  d.say('card_chat_add', { card: d.two, answer: 'It is louder now.' });
  const r = d.say('card_chat', { since });
  assert.equal(r.status, 200);
  assert.deepEqual(
    r.chats.map(({ card, board, new_messages }) => ({ card, board, new_messages })),
    [{ card: d.two, board: d.board, new_messages: 2 }],
  );
  assert.doesNotMatch(JSON.stringify(r), /louder/);
  assert.deepEqual(
    d.say('card_chat', { since: '2020-01-01T00:00:00Z' }).chats.map((x) => x.card),
    [d.two, d.one],
    'the newest first',
  );
  shut.add(d.two);
  assert.deepEqual(
    d.say('card_chat', { since: '2020-01-01T00:00:00Z' }).chats.map((x) => x.card),
    [d.one],
    'none that is closed to AIs',
  );
  assert.equal(d.say('card_chat', { since: 'yesterday' }).status, 400);
  assert.equal(d.say('card_chat', {}).status, 404);
});
