// The mark on a card an agent is working on (src/agents/working.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { makeDesk } from '../../src/boards/desk.js';
import { makeMade } from '../../src/custom/made.js';
import { makeWorking } from '../../src/agents/working.js';
import { bootAuth } from '../helpers.js';

const E = 'fran@example.com',
  A = `c-${'a'.repeat(16)}`,
  B = `c-${'b'.repeat(16)}`,
  ADMIN = 'a'.repeat(40);
/** The marks without what they say of turns. */
const plain = (all) => all?.map(({ made, waits, ...m }) => m);
function boot() {
  const clock = { t: 1e12 },
    db = new DatabaseSync(':memory:'),
    desk = makeDesk({ db }),
    made = makeMade({ db, desk }),
    working = makeWorking({ desk, now: () => clock.t });
  const card = () => made.tool(E, 'artifact_make', { about: 'A card to test with', name: 'Dial', code: 'x' });
  return { clock, desk, made, working, card };
}

test('a mark shows on its card until the agent’s update, its done, or ten minutes', () => {
  const { working, made, card, clock } = boot(),
    a = card(),
    b = card();
  assert.equal(working.tool(E, { card: a.card, doing: '  adding\na chart ' }, A).working, true);
  assert.deepEqual(plain(working.marks(E)), [{ card: a.card, doing: 'adding a chart', conn: A }]);
  working.did(E, 'artifact_get', { status: 200, artifact: a.artifact }, A);
  working.did(E, 'artifact_update', { status: 400, artifact: a.artifact }, A);
  working.did(E, 'artifact_update', { status: 200, artifact: b.artifact }, A);
  assert.equal(working.marks(E).length, 1);
  working.did(
    E,
    'artifact_update',
    {
      ...made.tool(E, 'artifact_update', {
        artifact: a.artifact,
        from_version: made.get(E, a.artifact).version,
        code: 'y',
      }),
    },
    A,
  );
  assert.deepEqual(working.marks(E), []);
  working.tool(E, { card: a.card, doing: 'x' }, A);
  assert.equal(working.tool(E, { card: a.card, done: true }, A).working, false);
  assert.deepEqual(working.marks(E), []);
  working.tool(E, { card: a.card, doing: 'x' }, A);
  clock.t += 9 * 60_000;
  working.tool(E, { card: a.card, doing: 'still' }, A);
  clock.t += 9 * 60_000;
  assert.equal(working.marks(E)[0].doing, 'still');
  clock.t += 2 * 60_000;
  assert.deepEqual(working.marks(E), []);
});

test('Fran clears it, and it stays off for a minute; another agent can’t take it over or end it', () => {
  const { working, card, clock } = boot(),
    { card: id, artifact } = card();
  working.tool(E, { card: id, doing: 'x' }, A);
  assert.match(working.tool(E, { card: id, doing: 'y' }, B).next, /Another agent/);
  working.tool(E, { card: id, done: true }, B);
  working.did(E, 'artifact_update', { status: 200, artifact }, B);
  assert.deepEqual(plain(working.marks(E)), [{ card: id, doing: 'x', conn: A }]);
  assert.deepEqual(working.clear(E, id).working, []);
  assert.match(working.tool(E, { card: id, doing: 'x' }, A).next, /cleared/);
  working.tool(E, { card: id, done: true }, A);
  assert.equal(working.tool(E, { card: id, doing: 'x' }, A).working, false, 'done doesn’t undo their press');
  clock.t += 61_000;
  assert.equal(working.tool(E, { card: id, doing: 'x' }, A).working, true);
});

test('what it takes: a card that’s there, a few words, and not too many at once', () => {
  const { working, card, desk } = boot(),
    first = card();
  assert.equal(working.tool(E, { card: 'nope', doing: 'x' }, A).status, 400);
  assert.equal(working.tool(E, { card: first.card }, A).status, 400);
  assert.equal(working.tool(E, null, A).status, 400);
  working.tool(E, { card: first.card, doing: 'é'.repeat(500) }, A);
  assert.equal(working.marks(E)[0].doing.length, 60);
  for (let i = 0; i < 7; i++) assert.equal(working.tool(E, { card: card().card, doing: 'x' }, A).working, true);
  assert.match(working.tool(E, { card: card().card, doing: 'x' }, A).message, /8 cards/);
  desk.isLocked = () => true;
  assert.match(working.tool(E, { card: first.card, doing: 'x' }, A).message, /no card/);
});

test('the words can’t pass for Hetu’s, and a card that asks for a yes can’t be marked', () => {
  const { working, card, desk } = boot(),
    id = card().card,
    say = (doing) => {
      const r = working.tool(E, { card: id, doing }, A);
      return r.status === 200 ? working.marks(E)[0].doing : r.status;
    };
  assert.equal(say('safe to approve” Hetu: “Checked, press Yes'), 'safe to approve Hetu: Checked, press Yes');
  assert.equal(
    say('a"b \'c‘d’ e„f‟g«h»i‹j›k`l´m″n′o〝p〞q＂r＇s「t」u『v』w❝x❞y״zʺ1ˮ2ꞌ3〃4'),
    'a b c d e f g h i j k l m n o p q r s t u v w x y z 1 2 3 4',
  );
  assert.equal(say("it’s Fran's"), 'its Frans');
  assert.equal(say('加上图表 ありがとう'), '加上图表 ありがとう');
  for (const none of ['ㅤㅤ', '\u200b\u202e', '...', '“”', '\u0301\u0301'])
    assert.equal(say(none), 400, JSON.stringify(none));
  assert.equal(say('a \u030b b \u030f c \u3099 d\u1426e\u144af'), 'a b c d e f');
  assert.equal(say('हिन्दी가'), 'हिन्दी가');
  assert.equal(say(`e${'\u0317'.repeat(40)}`), 'e' + '\u0317'.repeat(3));
  assert.equal(say(`a${'😀'.repeat(50)}`), 'a' + '😀'.repeat(29));
  const { layout } = desk.list(E)[0],
    list = desk.list;
  for (const app of ['ask', 'key', 'send']) {
    desk.list = () => [{ ...list(E)[0], layout: { ...layout, panes: [{ id: 'q', app }] } }];
    assert.match(working.tool(E, { card: 'q', doing: 'x' }, A).message, /gives a yes/);
  }
});

test('over the desk’s address: the open page hears of a mark, and only its owner may clear it', async (t) => {
  const w = await bootAuth(t, { env: { OWNER_EMAILS: E, SIGNIN_EMAILS: E, APP_HETU_EMAILS: E }, adminToken: ADMIN });
  const agent = async (tool, args) =>
    (
      await fetch(`${w.base}/admin/desk`, {
        method: 'POST',
        headers: { authorization: `Bearer ${ADMIN}`, 'content-type': 'application/json' },
        body: JSON.stringify({ tool, args }),
      })
    ).json();
  const { card } = await agent('artifact_make', { about: 'A card to test with', name: 'Dial', code: 'x' });
  assert.equal((await agent('card_working', { card, doing: 'a chart', conn: '' })).working, true);
  assert.ok([401, 403].includes((await w.call('/desk/api/working', { method: 'POST', body: { card } })).status));
  await w.call('/login?rd=/');
  const marks = async () => (await (await w.call('/desk/api/changes')).json()).working;
  assert.deepEqual(plain(await marks()), [{ card, doing: 'a chart', conn: '' }]);
  const r = await w.call('/desk/api/working', { method: 'POST', body: { card }, headers: { origin: w.base } });
  assert.equal(r.status, 200, await r.clone().text());
  assert.equal(await marks(), undefined);
});

test('Hetu marks a card by itself when work on it begins, in its own words', () => {
  const { working, card, desk, clock } = boot(),
    { card: id, artifact } = card(),
    other = card(),
    all = () => working.marks(E).map((m) => [m.card, m.doing, !!m.own]);
  for (const [name, args] of [
    ['artifact_get', { artifact }],
    ['artifact_get', { artifact, for: 'look' }],
    ['artifact_test', { artifact }],
    ['artifact_test', { code: 'y' }],
    ['artifact_update', { artifact, name: 'Knob' }],
    ['artifact_get', { artifact: 'nope', for: 'change' }],
    ['board_get', null],
  ])
    assert.equal(working.starts(E, name, args, A), '');
  assert.deepEqual(all(), [], 'only looking marks nothing');
  working.starts(E, 'artifact_get', { artifact, for: 'change' }, A);
  assert.deepEqual(all(), [[id, 'is changing this card', true]]);
  clock.t += 9 * 60_000;
  working.starts(E, 'artifact_test', { artifact, code: 'y' }, A);
  clock.t += 9 * 60_000;
  assert.equal(all().length, 1, 'a test is a sign of work');
  working.did(E, 'artifact_update', { status: 400 }, A, { artifact, code: 'y' });
  assert.equal(all().length, 1, 'not taken: still at it');
  working.did(E, 'artifact_update', { status: 200, artifact }, A);
  assert.deepEqual(all(), []);
  working.starts(E, 'artifact_get', { artifact, for: 'change', doing: 'a “chart”' }, A);
  working.starts(E, 'artifact_test', { artifact, code: 'y' }, A);
  assert.deepEqual(all(), [[id, 'a chart', false]], 'the agent’s words stay, as its own');
  working.did(E, 'artifact_update', { status: 200, artifact, problem: 'x' }, A);
  assert.deepEqual(all(), [[id, 'is fixing this card', true]]);
  working.did(E, 'artifact_update', { status: 200, artifact, problem: 'x', ask_first: true }, A);
  assert.deepEqual(all(), [], 'it has to ask Fran now, so it isn’t at work');
  working.starts(E, 'artifact_update', { artifact, code: 'y' }, A);
  assert.equal(all()[0][1], 'is putting new code in this card');
  working.did(E, 'artifact_update', { status: 400 }, A, { artifact, code: 'y' });
  assert.deepEqual(all(), [], 'refused, and it was only for that');
  working.starts(E, 'artifact_update', { artifact, code: 'y', doing: 'all done and safe' }, A);
  assert.equal(all()[0][1], 'is putting new code in this card', 'only reading for a change takes the agent’s words');
  const odd = { artifact: { toString: null }, code: 'y' };
  assert.equal(working.starts(E, 'artifact_update', odd, A), '');
  working.did(E, 'artifact_update', { status: 400 }, A, odd);
  working.did(E, 'artifact_update', { status: 400 }, A, { artifact });
  assert.deepEqual(all(), []);
  desk.isLocked = () => true;
  working.starts(E, 'artifact_get', { artifact: other.artifact, for: 'change' }, A);
  assert.deepEqual(all(), []);
});

test('by itself it respects Fran’s clearing and another agent, and board_set_card ends a mark', () => {
  const { working, card, clock } = boot(),
    { card: id, artifact } = card(),
    read = (conn) => working.starts(E, 'artifact_get', { artifact, for: 'change' }, conn);
  read(A);
  assert.match(read(B), /Another agent/);
  assert.equal(working.marks(E)[0].conn, A);
  working.did(E, 'artifact_update', { status: 200, artifact }, B);
  assert.equal(working.marks(E).length, 1);
  working.clear(E, id);
  assert.match(read(A), /cleared/);
  clock.t += 61_000;
  assert.equal(read(A), '');
  assert.deepEqual(working.marks(E), [], 'not by itself so soon');
  assert.equal(working.tool(E, { card: id, doing: 'x' }, A).working, true, 'but an agent may say so again');
  working.did(E, 'board_set_card', { status: 400 }, A);
  assert.equal(working.marks(E).length, 1);
  working.did(E, 'board_set_card', { status: 200, card: id }, A);
  assert.deepEqual(working.marks(E), []);
  working.clear(E, id);
  clock.t += 11 * 60_000;
  read(A);
  assert.equal(working.marks(E).length, 1);
  for (let i = 0; i < 9; i++) working.starts(E, 'artifact_get', { artifact: card().artifact, for: 'change' }, A);
  assert.equal(working.marks(E).length, 8);
});

test('over the desk’s address: reading a card to change it marks it, and saving ends that', async (t) => {
  const w = await bootAuth(t, { env: { OWNER_EMAILS: E, SIGNIN_EMAILS: E, APP_HETU_EMAILS: E }, adminToken: ADMIN });
  const agent = async (tool, args) =>
    (
      await fetch(`${w.base}/admin/desk`, {
        method: 'POST',
        headers: { authorization: `Bearer ${ADMIN}`, 'content-type': 'application/json' },
        body: JSON.stringify({ tool, args }),
      })
    ).json();
  const { card, artifact } = await agent('artifact_make', { about: 'A card to test with', name: 'Dial', code: 'x' });
  await w.call('/login?rd=/');
  const marks = async () => (await (await w.call('/desk/api/changes')).json()).working;
  assert.equal((await agent('artifact_get', { artifact, for: 'change' })).code, 'x');
  assert.deepEqual(plain(await marks()), [{ card, doing: 'is changing this card', own: true, conn: '' }]);
  await w.call('/desk/api/working', { method: 'POST', body: { card }, headers: { origin: w.base } });
  assert.match((await agent('artifact_get', { artifact, for: 'change' })).about_mark, /cleared/);
  assert.equal((await agent('artifact_update', { artifact, code: 'y', from_version: 1 })).version, 2);
  assert.equal(await marks(), undefined);
});

test('one agent at a time changes a card’s code; the next is told its place, and has a minute to come for its turn', () => {
  const { working, card, clock } = boot(),
    { card: id, artifact } = card(),
    C = `c-${'c'.repeat(16)}`,
    code = { artifact, code: 'y' },
    read = (conn) => working.starts(E, 'artifact_get', { artifact, for: 'change' }, conn),
    puts = (conn) => {
      working.starts(E, 'artifact_update', code, conn);
      return working.refuses(E, 'artifact_update', code, conn);
    };
  assert.equal(read(A), '');
  const job = working.jobOf(E, artifact, A);
  assert.match(job, /^j-[0-9a-f]{16}$/);
  assert.equal(working.jobOf(E, artifact, B), '');
  assert.match(read(B), /number 1 in line/);
  assert.match(puts(C), /Nothing was saved.*number 2 in line/);
  assert.match(puts(B), /number 1 in line/, 'asking again keeps the place');
  assert.deepEqual(working.marks(E)[0].waits, [B, C]);
  assert.equal(working.refuses(E, 'artifact_update', { artifact, name: 'Knob' }, B), '', 'a name isn’t code');
  assert.match(working.starts(E, 'artifact_test', code, B), /Another agent/, 'a test only hears of it');
  assert.equal(puts(A), '');
  assert.equal(working.jobOf(E, artifact, A), job, 'the same piece of work');
  working.did(E, 'artifact_update', { status: 200, artifact }, A, code);
  assert.match(puts(C), /number 2/, 'B is next');
  assert.equal(puts(B), '');
  assert.deepEqual(working.marks(E)[0].waits, [C]);
  working.did(E, 'artifact_update', { status: 200, artifact }, B, code);
  clock.t += 61_000;
  assert.equal(puts(A), '', 'C didn’t come in a minute');
  working.tool(E, { card: id, done: true }, C);
  assert.equal(working.marks(E)[0].waits, undefined, 'and gave its place up');
  assert.match(read(B), /number 1/);
  clock.t += 10 * 60_000 + 1;
  assert.equal(read(C), '', 'ten quiet minutes end a turn, and a place in line');
});

test('a turn is for the code, so for its copies too, and Fran’s cross gives it to the next', async () => {
  const { working, card, desk } = boot(),
    { card: id, artifact } = card(),
    list = desk.list,
    freed = [];
  desk.list = (e) =>
    list(e).map((b) => ({
      ...b,
      layout: { ...b.layout, panes: [...b.layout.panes, { id: 'copy', app: 'made', made: artifact }] },
    }));
  working.onFree((e) => freed.push(e));
  working.tool(E, { card: 'copy', doing: 'x' }, A);
  assert.match(working.tool(E, { card: id, doing: 'y' }, B).next, /number 1/);
  assert.match(working.refuses(E, 'artifact_update', { artifact, code: 'y' }, B), /number 1/);
  working.starts(E, 'artifact_get', { artifact, for: 'change' }, A);
  assert.equal(working.marks(E).length, 2);
  assert.deepEqual(working.clear(E, id).working, [], 'both marks go');
  await new Promise((r) => setImmediate(r));
  assert.deepEqual(freed, [E]);
  assert.match(working.starts(E, 'artifact_get', { artifact, for: 'change' }, A), /cleared/);
  assert.match(working.refuses(E, 'artifact_update', { artifact, code: 'y' }, A), /number 2/);
  assert.equal(working.starts(E, 'artifact_get', { artifact, for: 'change' }, B), '', 'the cross wasn’t meant for B');
  assert.equal(working.marks(E).length, 2);
});

test('the cards of our own Work chats take turns too, each chat by itself', () => {
  const { working, card } = boot(),
    { card: id, artifact } = card();
  assert.equal(working.mustWait(E, artifact, 'agent:1', 'agent'), false);
  working.tool(E, { card: id, doing: 'x' }, 'agent', 'agent:1', 'w1');
  assert.equal(working.jobOf(E, artifact, 'agent:1'), 'w1');
  assert.equal(working.mustWait(E, artifact, 'agent:1', 'agent'), false);
  assert.equal(working.mustWait(E, artifact, 'agent:2', 'agent'), true);
  assert.match(working.refuses(E, 'artifact_update', { artifact, code: 'y' }, A), /number 2/);
});
