// What Hetu doesn't do twice: work for each card that one look would do, writing down what hasn't changed, and sending boards a page already has.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { makeClients } from '../../src/system/clients.js';
import { makeDesk } from '../../src/boards/desk.js';
import { makeMade } from '../../src/custom/made.js';
import { makeRecords } from '../../src/cards/records.js';
import { makeUses } from '../../src/agents/uses.js';
import { bootAuth } from '../helpers.js';

const E = 'fran@example.com';
const layout = (panes = []) => ({
  v: 9,
  camera: { x: 0, y: 0, scale: 1 },
  panes,
  cables: [],
  deck: panes.map((p) => p.id),
});

test('a computer that says the same every minute writes nothing, and is still known to be there', () => {
  let t = 1_800_000_000_000;
  const db = new DatabaseSync(':memory:'),
    c = makeClients({ db, now: () => t }),
    { token } = c.pair({ code: c.code(E).code, abilities: ['model'] }),
    from = () => c.from(`Bearer ${token}`),
    written = () => db.prepare('SELECT total_changes() AS n').get().n;
  let heard = 0;
  c.onBack(() => heard++);
  const says = (more = {}) => {
    const row = from(), // a call may write other things of its own
      before = written();
    c.offer(row, { offers: [{ id: 'm', engine: 'model' }], version: '1.0.0', ...more });
    return written() - before;
  };
  assert.equal(says(), 1);
  for (let i = 1; i < 10; i++) {
    t += 60_000;
    assert.equal(says(), 0, `minute ${i}`);
    assert.equal(c.computers(E)[0].seenAt, t);
  }
  assert.equal(heard, 10, 'whoever waits to hear from it hears each time');
  t += 60_000;
  assert.equal(says(), 1, 'the database is never more than ten minutes behind');
  assert.equal(makeClients({ db, now: () => t }).computers(E)[0].seenAt, t, 'after a restart too');
  assert.equal(says({ offers: [{ id: 'n', engine: 'model' }] }), 1);
  assert.equal(says({ offers: [{ id: 'n', engine: 'model' }], keeps: true }), 1);
  assert.equal(says({ offers: [{ id: 'n', engine: 'model' }], keeps: true, version: '1.0.1' }), 1);
  assert.equal(from().version, '1.0.1');
});

test('the boards kept for looking are the same ones each time, also with the closed ones, and can’t be changed', () => {
  const desk = makeDesk({ db: new DatabaseSync(':memory:') });
  desk.list(E);
  const [b] = desk.all(E);
  assert.equal(b, desk.look(E)[0]);
  assert.throws(() => b.layout.panes.push({}), TypeError);
});

test('which cards are tools: the Live ones are looked up once, however many cards there are', () => {
  const db = new DatabaseSync(':memory:'),
    desk = makeDesk({ db }),
    records = makeRecords({ db, desk }),
    made = makeMade({ db, desk, rowsIn: records.count, copyRows: records.snap }),
    uses = makeUses({ db, desk, made, records, limits: { hold: 60, answer: 150 } });
  desk.list(E);
  const text = [{ name: 'text', type: 'text', label: 'text' }];
  for (let i = 0; i < 5; i++)
    made.tool(E, 'artifact_make', {
      name: `Card ${i}`,
      code: `<p>${i}</p>`,
      inlets: text,
      outlets: text,
      board: 'desk',
    });
  let asked = 0;
  const lives = desk.locks.lives;
  desk.locks.lives = (e) => (asked++, lives(e));
  const { tools } = uses.state(E, 'desk');
  assert.ok(Object.keys(tools).length >= 5);
  assert.equal(asked, 1);
});

test('a page gets only the boards it names, of its own, and all of them when it names none', async (t) => {
  const a = await bootAuth(t, { adminToken: 'a'.repeat(40) }),
    boards = async (q = '') => (await (await a.call(`/desk/api/state${q}`)).json()).boards.map((b) => b.id);
  await a.call('/login?rd=/');
  for (const [email, id] of [
    [E, 'b-one'],
    [E, 'b-two'],
    ['friend@example.com', 'b-hers'],
  ]) {
    const r = a.desk.put(email, id, { name: id, position: 1, layout: layout(), version: 0 }, email);
    assert.equal(r.status, 200, r.error);
  }
  const all = await boards();
  assert.ok(all.includes('b-one') && all.includes('b-two') && !all.includes('b-hers'));
  assert.deepEqual(await boards('?boards=b-two'), ['b-two']);
  assert.deepEqual((await boards('?boards=b-one,b-two')).sort(), ['b-one', 'b-two']);
  assert.deepEqual(await boards('?boards=b-hers,nothing'), []);
  assert.deepEqual(await boards('?boards='), []);
});
