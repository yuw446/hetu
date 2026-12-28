// What people may do on one board (src/agents/board-people.js): whose line counts, what asks for a check, and what ends.
import test from 'node:test';
import assert from 'node:assert/strict';
import { LEVELS_PEOPLE, MAY_PEOPLE, levelOfPeople, mayOfPeople } from '../../desk/agents/user-levels.js';
import { migrate } from '../../desk/boards/layout.js';
import { POLICY_ENV, bootAuth } from '../helpers.js';

const FRAN = 'fran@example.com',
  MIA = 'mia@example.com',
  TOM = 'tom@example.com', // whom Mia invited
  GUEST = 'someone@example.net',
  ALL = { use: true, notes: true, change: true, add: true },
  NO = { use: false, notes: false, change: false, add: false };

async function world(t, { friends = ({ base }) => ({ origin: `${base}/friends`, state: () => null }) } = {}) {
  const log = [],
    trail = {
      act: (x) => (log.push(x), '1'),
      tell: (x) => void log.push(x),
      look() {},
      refused() {},
      around: async (x, go) => go(),
      within: (from, go) => go(),
    };
  const w = await bootAuth(t, { env: { ...POLICY_ENV, OWNER_EMAILS: FRAN }, trail, ...(friends ? { friends } : {}) });
  await w.call('/login?rd=/');
  w.log = log;
  const add = w.db.prepare(
    'INSERT INTO members (email, app, invited_by, depth, can_invite, created_at) VALUES (?, ?, ?, 1, 1, ?)',
  );
  w.invite = (email, by = FRAN, at = Date.now() - 1000) => add.run(email, 'erb', by, at);
  w.invite(MIA);
  w.invite(TOM, MIA);
  for (const id of ['room', 'other'])
    w.desk.put(FRAN, id, { name: id, position: 1, layout: migrate({ panes: [], deck: [], cables: [] }) });
  w.people = w.boardPeople;
  w.set = (who, x, board = 'room') => w.people.set(FRAN, { board, who, ...(typeof x === 'string' ? { level: x } : x) });
  w.may = (address, board = 'room') => {
    const { ai, ...may } = w.people.ofPerson(FRAN, board, { address });
    return may;
  };
  w.ai = (address) => w.people.ofPerson(FRAN, 'room', { address }).ai;
  w.put = async (body) => {
    const r = await w.call('/desk/api/ais/users', { method: 'PUT', body, headers: { origin: w.base } });
    return { status: r.status, ...(await r.json()) };
  };
  return w;
}
const p = (a) => `p:${a}`;

test('levels of people: a custom one says yes only to what it names', () => {
  assert.deepEqual(mayOfPeople({ may: { add: 'yes', notes: 'ask', run: 'yes' } }), {
    use: 'no',
    notes: 'no',
    change: 'no',
    add: 'yes',
  });
  assert.equal(levelOfPeople(mayOfPeople({ level: 'edit' })), 'edit');
  for (const l of Object.values(LEVELS_PEOPLE)) assert.deepEqual(Object.keys(l.may), Object.keys(MAY_PEOPLE));
});

test('whose line counts: a person’s own, then people I invited, then visitors, else nobody does more than look', async (t) => {
  const w = await world(t);
  for (const a of [MIA, TOM, GUEST, '', FRAN]) assert.deepEqual(w.may(a), NO, a);
  w.set('visitors', 'edit');
  for (const a of [MIA, TOM, GUEST, ` ${GUEST.toUpperCase()} `]) assert.deepEqual(w.may(a), ALL, a);
  for (const a of ['', 'nonsense', undefined, null, FRAN])
    assert.deepEqual(w.may(a), NO, `${a} has no address of a friend`);
  assert.deepEqual(w.may(GUEST, 'other'), NO, 'one board only');
  w.set('people', 'look');
  assert.deepEqual(w.may(MIA), NO, 'a stricter line for people I invited counts');
  assert.deepEqual(w.may(TOM), ALL, 'Mia invited them, I didn’t');
  w.set(p(MIA), { may: { use: 'yes', notes: 'yes', change: 'no', add: 'no' } });
  assert.deepEqual(w.may(MIA), { use: true, notes: true, change: false, add: false });
  w.set(p(MIA), { level: null });
  assert.deepEqual(w.may(MIA), NO);
});

test('what allows more asks for a check, also a yes that the group has already', async (t) => {
  const w = await world(t),
    asks = (who, x) => w.people.loosens(FRAN, { board: 'room', who, ...x });
  assert.ok(asks('visitors', { level: 'edit' }));
  assert.ok(!asks('visitors', { level: 'look' }));
  w.set('visitors', 'edit');
  assert.ok(asks(p(GUEST), { level: 'edit' }), 'it would outlast the group’s');
  assert.ok(!asks(p(GUEST), { level: 'look' }));
  w.set('people', 'look');
  assert.ok(asks('people', { level: null }), 'taking a stricter line away lets them do what visitors may');
  assert.ok(asks(p(MIA), { level: 'look', ai: 'look' }));
  w.set(p(GUEST), 'look');
  assert.ok(asks(p(GUEST), { level: null }));
  assert.ok(!asks('visitors', { level: null }));
  const of = (x) => w.people.ofCheck({ board: 'room', who: p(MIA), ...x });
  assert.notEqual(of({ level: 'edit' }), of({ level: 'look' }));
  assert.notEqual(of({ level: 'edit' }), of({ level: 'edit', ai: 'look' }));
  assert.ok(!of({ level: 'edit' }).includes('mia'));
});

test('what isn’t a level, a board or a person is refused', async (t) => {
  const w = await world(t);
  for (const x of [
    { level: 'suggest' },
    { level: 'constructor' },
    { may: { use: 'yes' } },
    { level: 'look', ai: 'edit' },
    {},
  ])
    assert.equal(w.set('visitors', x).status, 400, JSON.stringify(x));
  for (const who of ['agents', 'p:', 'p:nobody', p(FRAN), '__proto__', 'c-0123456789abcdef'])
    assert.equal(w.set(who, 'look').status, 409, who);
  assert.equal(w.set('visitors', 'look', 'gone').status, 409);
  assert.equal(w.set('visitors', { level: 'look', ai: 'look' }).status, 400, 'a group has no AI');
  assert.equal(w.set(p(GUEST), { level: 'look', ai: 'look' }).status, 400, 'nor has someone without an account');
});

test('a person’s own AI: only by their own line, never more than suggesting, or than looking when they only look', async (t) => {
  const w = await world(t);
  w.set('people', 'edit');
  assert.equal(w.ai(MIA), 'no');
  w.set(p(MIA), { level: 'edit', ai: 'suggest' });
  assert.equal(w.ai(MIA), 'suggest');
  w.set(p(MIA), 'look');
  assert.equal(w.ai(MIA), 'look');
  w.set(p(MIA), 'edit');
  assert.equal(w.ai(MIA), 'look', 'a level given later brings no more for it');
  w.set(p(MIA), { level: null });
  assert.equal(w.ai(MIA), 'no');
});

test('someone without an account: their line is in memory only, and goes with the show', async (t) => {
  const w = await world(t);
  w.set(p(GUEST), 'edit');
  assert.deepEqual(w.may(GUEST), ALL);
  assert.equal(w.db.prepare('SELECT COUNT(*) AS n FROM desk_board_people').get().n, 0);
  assert.ok(!JSON.stringify(w.log).includes(GUEST), 'nor in the trail');
  assert.equal(w.people.state(FRAN, 'room').persons.find((x) => x.who === p(GUEST)).account, false);
  w.people.ended(FRAN, 'other');
  assert.deepEqual(w.may(GUEST), ALL);
  w.people.ended(FRAN, 'room');
  assert.deepEqual(w.may(GUEST), NO);
  for (let i = 0; i < 40; i++) assert.equal(w.set(p(`g${i}@example.net`), 'look').status, 200);
  assert.equal(w.set(p(GUEST), 'look').status, 409, 'there’s an end to it');
});

test('cut off: every line of theirs goes, and an invitation later doesn’t bring one back', async (t) => {
  const w = await world(t),
    heard = [];
  w.people.onLower((...a) => heard.push(a));
  w.set(p(MIA), 'edit');
  w.set('people', 'edit');
  // From the one app only: they aren't blocked, but the invitation is gone.
  w.auth.sharing.cutOff(MIA, 'erb', 'test', 'by hand', { block: false });
  assert.deepEqual(w.may(MIA), NO);
  w.invite(MIA, FRAN, Date.now() + 5);
  w.set('people', 'look');
  assert.deepEqual(w.may(MIA), NO, 'the line was for the invitation before');
  w.set('visitors', 'edit');
  w.auth.sharing.cutOff(GUEST, null, 'test', 'by hand');
  assert.deepEqual(w.may(GUEST), NO, 'who is blocked gets nothing from a group');
  heard.length = 0;
  w.people.forget(MIA);
  assert.deepEqual(heard, [[FRAN, MIA, 'room']]);
  assert.equal(w.db.prepare("SELECT COUNT(*) AS n FROM desk_board_people WHERE who LIKE 'p:%'").get().n, 0);
});

test('taken back, and Stop everything: nobody does more than look, and what was forbidden stays', async (t) => {
  const w = await world(t);
  w.set('visitors', 'edit');
  w.set('people', { may: { use: 'yes', notes: 'no', change: 'no', add: 'no' } });
  w.set(p(MIA), { level: 'edit', ai: 'suggest' });
  w.set(p(GUEST), 'edit');
  assert.deepEqual(
    w.people
      .beyond(FRAN)
      .map((x) => x.who)
      .sort(),
    [p(MIA), p(GUEST), 'people', 'visitors'].sort(),
  );
  w.people.takeBack(FRAN, 'room', 'people');
  assert.deepEqual(w.people.state(FRAN, 'room').groups[0].line.level, 'look', 'not up to what visitors may');
  w.people.takeBack(FRAN, 'room', p(MIA));
  assert.deepEqual(w.may(MIA), NO);
  w.set(p(MIA), 'edit');
  w.people.endAll(FRAN);
  for (const a of [MIA, TOM, GUEST]) assert.deepEqual(w.may(a), NO, a);
  assert.deepEqual(w.people.beyond(FRAN), []);
  assert.equal(w.people.state(FRAN, 'room').groups[1].line, null);
});

test('a level that goes down is told, one that goes up isn’t, and one who fails to hear stops nobody', async (t) => {
  const w = await world(t),
    heard = [];
  w.people.onLower(() => {
    throw new Error('test');
  });
  w.people.onLower((...a) => heard.push(a));
  const quiet = t.mock.method(console, 'error', () => {});
  w.set('visitors', 'edit');
  w.set(p(MIA), 'edit');
  assert.deepEqual(heard, []);
  w.set(p(MIA), 'look');
  w.set('visitors', 'look');
  assert.deepEqual(heard, [
    [FRAN, MIA, 'room'],
    [FRAN, '', 'room'],
  ]);
  assert.equal(quiet.mock.callCount(), 2);
});

test('the stamp changes with what the named people may do, and with nothing else', async (t) => {
  const w = await world(t),
    s = (...a) => w.people.stamp(FRAN, 'room', a),
    first = s(MIA, GUEST);
  assert.equal(s(GUEST, MIA, MIA), first);
  w.set(p('other@example.net'), 'edit');
  assert.equal(s(MIA, GUEST), first);
  w.set('visitors', 'edit');
  assert.notEqual(s(MIA, GUEST), first);
});

test('the window: people show once sharing live is set up, and a level that allows more needs the check for just that', async (t) => {
  const w = await world(t),
    b = { board: 'room', who: p(MIA), level: 'edit' };
  const r = await w.put(b);
  assert.equal(r.status, 428, JSON.stringify(r));
  await w.call(`/login?check=${r.check.step}&of=${encodeURIComponent(r.check.of)}&rd=/`);
  assert.equal((await w.put({ ...b, who: 'visitors' })).status, 428, 'not for someone else');
  const got = await w.put(b);
  assert.equal(got.status, 200, JSON.stringify(got));
  assert.deepEqual(
    got.people.persons.filter((x) => x.line).map((x) => [x.who, x.line.level, x.by]),
    [[p(MIA), 'edit', p(MIA)]],
  );
  assert.ok(got.group, 'the agents’ part is there too');
  assert.equal((await w.put({ ...b, level: 'look' })).status, 200, 'less asks for nothing');
  const off = await world(t, { friends: null });
  assert.equal((await off.put({ ...b, level: 'look' })).status, 409);
});
