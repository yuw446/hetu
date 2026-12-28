// Routines (src/agents/routines.js): when one runs, what it's given, and what holds it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { A_DAY } from '../../src/agents/routines.js';
import { E, ROUTINE, T0, boot, until } from './routine-boot.js';

const HOUR = 3600_000;

test('it begins once at its time, on the plan, and what it suggests waits', async (t) => {
  const w = await boot(t),
    id = w.begun();
  assert.equal(w.one(id).next, T0 + HOUR / 2);
  w.box.r.tick();
  assert.equal(w.jobs.length, 0, 'not before');
  const job = await w.due(id);
  w.box.r.tick();
  assert.equal(w.jobs.length, 1, 'once');
  assert.equal(w.one(id).next, T0 + HOUR / 2 + 24 * HOUR, 'the next time is set before it’s done');
  assert.deepEqual([job.request.for, job.request.fresh], ['card', true]);
  assert.equal(job.request.words, `Fran wrote:\n${ROUTINE.words}`, 'nothing but the owner’s words');
  assert.ok(job.request.system.length < 8000);
  const read = await w.use(job, 'card_read');
  assert.deepEqual(
    read.boards.find((b) => b.board === 'try'),
    {
      board: 'try',
      name: 'Try things',
      icon: 'star',
      colour: 'red',
      group: 'g-side',
    },
  );
  assert.equal(read.groups.length, 2);
  const cards = await w.use(job, 'card_read', { board: 'film' });
  assert.match(JSON.stringify(cards.cards), /Speed of the wind/);
  assert.ok(
    (await w.use(job, 'card_suggest', { changes: [{ board: 'film', name: 'Epic, the film', into: 'g-epic' }] })).ok,
  );
  assert.equal(w.nameOf('film'), 'Board 52', 'nothing changes by itself');
  assert.deepEqual(w.box.r.list(E), [], 'nor waits before it’s done');
  await w.say(job, { done: true, text: 'Done.' });
  await until(() => !w.one(id).on);
  const [r] = w.one(id).runs;
  assert.deepEqual([r.state, r.list, r.n], ['done', 'waits', 1]);
  const [waits] = w.box.r.list(E);
  assert.deepEqual([waits.id, waits.n, w.box.r.brief(E).waits], [r.id, 1, [waits]]);
  assert.doesNotMatch(
    JSON.stringify(waits),
    /Epic, the film|Board 52/,
    'the list of all that waits says nothing of what’s in it',
  );
  assert.deepEqual(w.box.forgot, [job.request.chat], 'its conversation is deleted there');
  assert.ok((await w.use(job, 'card_read')).status === 401, 'its pass is over');
  assert.doesNotMatch(JSON.stringify(w.log), /Put new boards|Board 52|the film/, 'no words in the trail');
});

test('no list is made for nothing, and none is left when it fails', async (t) => {
  const w = await boot(t),
    id = w.begun();
  assert.deepEqual([(await w.ran(id)).list, w.box.r.list(E)], [undefined, []]);
  const job = await w.due(id);
  await w.use(job, 'card_suggest', { changes: [{ board: 'film', name: 'New' }] });
  await w.say(job, { error: 'It broke.', offline: false });
  await until(() => !w.one(id).on);
  assert.deepEqual([w.one(id).runs[0].state, w.one(id).runs[0].why, w.box.r.list(E)], ['failed', 'It broke.', []]);
});

test('it waits next to a list, and is off after three that fail', async (t) => {
  const w = await boot(t),
    id = w.begun(),
    r = await w.ran(id, [{ board: 'film', name: 'New' }]);
  w.box.t = w.one(id).next + 1;
  w.box.r.tick();
  assert.equal(w.jobs.length, 1);
  assert.ok(w.one(id).next > w.box.t, 'that time is let go');
  assert.equal(w.box.r.act(E, { do: 'run', id }).status, 409);
  w.act({ do: 'leave', run: r.id, stamp: w.box.r.set(E, r.id).stamp });
  assert.equal(w.nameOf('film'), 'Board 52');
  for (let i = 0; i < 3; i++) {
    const job = await w.due(id);
    await w.say(job, { error: 'It broke.', offline: false });
    await until(() => !w.one(id).on);
  }
  assert.deepEqual(
    [w.one(id).live, w.one(id).ended],
    [false, 'Three runs in a row didn’t work, so it was turned off.'],
  );
});

test('while its computer is away it waits, and makes one run for all it missed', async (t) => {
  const w = await boot(t),
    id = w.begun();
  w.leave();
  await until(() => !w.box.c.computers(E)[0].on);
  for (let i = 0; i < 3; i++) {
    w.box.t += 24 * HOUR;
    w.box.r.tick();
  }
  assert.equal(w.one(id).held, 'away');
  await w.join();
  await until(() => w.box.c.computers(E)[0].on);
  await w.offers();
  w.box.r.tick();
  const job = await until(() => w.jobs[0]);
  await w.say(job, { took: true }, { done: true, text: '' });
  await until(() => !w.one(id).on);
  w.box.r.tick();
  assert.equal(w.jobs.length, 1);
});

test('a computer that goes away in the middle: nothing is kept, and it tries again there', async (t) => {
  const w = await boot(t),
    id = w.begun(),
    job = await w.due(id);
  await w.use(job, 'card_suggest', { changes: [{ board: 'film', name: 'New' }] });
  w.leave();
  await until(() => !w.one(id).on);
  assert.deepEqual([w.one(id).runs[0].state, w.box.r.list(E), w.one(id).held], ['away', [], 'away']);
  assert.equal((await w.use(job, 'card_suggest', { changes: [{ board: 'film', name: 'New' }] })).status, 401);
  assert.equal(w.one(id).live, true);
});

test('a restart in the middle: it’s said, and that time doesn’t begin twice', async (t) => {
  const w = await boot(t),
    id = w.begun();
  await w.due(id);
  const again = w.box.make(),
    r = again.state(E).routines[0];
  assert.deepEqual(
    [r.runs[0].state, r.runs[0].why, r.live],
    ['failed', 'Hetu started anew in the middle of it.', true],
  );
  again.tick();
  await new Promise((go) => setTimeout(go, 30));
  assert.equal(w.jobs.length, 1);
});

test('stopping everything ends a run, and what’s missed isn’t made up for', async (t) => {
  const w = await boot(t),
    id = w.begun(),
    job = await w.due(id);
  w.box.halted = 1;
  assert.equal(w.box.r.allOver(E), 1);
  await until(() => w.one(id).runs[0].state === 'stopped');
  assert.equal((await w.use(job, 'card_read')).status, 401);
  assert.equal(w.box.r.act(E, { do: 'run', id }).status, 409);
  w.box.t = w.one(id).next + HOUR;
  w.box.r.tick();
  w.box.halted = 0;
  w.box.r.tick();
  await new Promise((go) => setTimeout(go, 30));
  assert.equal(w.jobs.length, 1);
  assert.ok(w.one(id).next > w.box.t);
});

test('only so many a day, and only with an app that knows of it', async (t) => {
  const w = await boot(t),
    id = w.begun();
  for (let i = 0; i < A_DAY; i++) {
    w.act({ do: 'run', id });
    const job = await until(() => w.jobs[i]);
    await w.say(job, { took: true }, { done: true, text: '' });
    await until(() => !w.one(id).on);
  }
  w.act({ do: 'run', id });
  await new Promise((go) => setTimeout(go, 30));
  assert.deepEqual([w.jobs.length, w.one(id).held], [A_DAY, 'day']);
  await w.offers({ alone: undefined });
  const two = w.act({ do: 'save', ...ROUTINE }).id,
    no = w.box.r.act(E, { do: 'on', id: two });
  assert.deepEqual([no.status, /Update the Hetu app on Fran’s Mac/.test(no.error)], [409, true]);
});

test('what lets it do more takes the check, and what lets it do less doesn’t', async (t) => {
  const w = await boot(t),
    { id } = w.act({ do: 'save', ...ROUTINE }),
    asks = (a) => w.box.r.asks(E, a),
    same = { do: 'save', id, ...ROUTINE, computer: w.computer };
  assert.equal(asks({ ...same, words: 'Else' }), false, 'it’s off');
  assert.equal(asks({ do: 'on', id }), true);
  const shown = w.one(id);
  assert.equal(
    w.box.r.act(E, { do: 'on', id, seen: { ...shown, words: 'Other words.' } }).status,
    409,
    'not what was shown',
  );
  w.act({ do: 'on', id, seen: shown });
  assert.equal(asks({ ...same, name: 'Another name' }), false);
  for (const more of [{ words: 'Else' }, { time: '09:00' }, { often: 'mon' }, { computer: 'other' }])
    assert.equal(asks({ ...same, ...more }), true, JSON.stringify(more));
  for (const what of ['off', 'delete', 'run', 'stop', 'leave', 'undo', 'apply'])
    assert.equal(asks({ do: what, id }), false);
});

test('through the desk: its owner, from its own page', async (t) => {
  const w = await boot(t);
  assert.deepEqual((await w.api()).computers, [{ id: w.computer, name: 'Fran’s Mac' }]);
  const { id, status } = await w.api({ do: 'save', ...ROUTINE });
  assert.equal(status, 200);
  assert.equal((await w.api({ do: 'save', ...ROUTINE, time: '25:00' })).status, 400);
  assert.equal((await w.api({ do: 'on', id })).status, 428, 'a fresh check first');
  assert.equal((await w.api({ do: 'constructor', id })).status, 404);
  const r = await w.site.call('/desk/api/routines', {
    method: 'POST',
    body: { do: 'delete', id },
    headers: { origin: 'https://else.example' },
  });
  assert.equal(r.status, 403);
  assert.equal((await w.api()).routines.length, 1);
  assert.equal((await w.api({ do: 'delete', id })).routines.length, 0);
  assert.equal(w.box.r.act('friend@example.com', { do: 'save', ...ROUTINE }).status, 403);
});

test('cut off, and nothing stays', async (t) => {
  const w = await boot(t),
    id = w.begun();
  await w.ran(id, [{ board: 'film', name: 'New' }]);
  w.box.r.forget(E);
  for (const x of ['desk_routines', 'desk_routine_runs'])
    assert.equal(w.site.db.prepare(`SELECT COUNT(*) AS n FROM ${x}`).get().n, 0);
});
