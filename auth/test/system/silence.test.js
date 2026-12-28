// When a computer is said not to respond, and when that isn't its fault.
import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { makeSilence } from '../../src/system/silence.js';
import { makeClients } from '../../src/system/clients.js';

const E = 'fran@example.com',
  ASK = { system: '', messages: [{ role: 'user', content: 'hi' }], maxTokens: 10 },
  rest = (ms) => new Promise((ok) => setTimeout(ok, ms)),
  block = (ms) => {
    for (const until = performance.now() + ms; performance.now() < until;);
  };
function paired(opts) {
  const c = makeClients({ db: new DatabaseSync(':memory:'), ...opts }),
    row = c.from(`Bearer ${c.pair({ code: c.code(E).code, name: 'Not', abilities: ['model'] }).token}`),
    jobs = [];
  c.open(
    row,
    {
      writeHead() {},
      write(s) {
        const m = /^data: (.*)\n\n$/s.exec(s),
          d = m && JSON.parse(m[1]);
        if (d?.type === 'job') jobs.push(d.job);
      },
      end() {},
      on() {},
    },
    'r',
  );
  c.offer(row, { offers: [{ id: 'm', engine: 'model' }] });
  return { c, row, jobs, id: `${row.id}/m`, on: () => c.list(E)[0].on };
}

test('a server that was held up doesn’t blame the computer: what it said meanwhile still counts', async () => {
  const { c, row, jobs, id, on } = paired({ took: 100 });
  const asked = c.ask(E, id, ASK);
  setImmediate(() => block(400));
  await rest(10); // what the computer said lay here while nothing was read
  await new Promise((ok) => setImmediate(ok));
  c.say(row, { says: [{ job: jobs[0], n: 0, took: true }] });
  c.say(row, { says: [{ job: jobs[0], n: 1, text: 'hello', done: true }] });
  assert.equal((await asked).text, 'hello');
  assert.equal(on(), true);
});
test('a computer still sending something else is there, so it gets longer', async () => {
  const { c, row, jobs, id, on } = paired({ took: 100 });
  const first = c.ask(E, id, ASK);
  c.say(row, { says: [{ job: jobs[0], n: 0, took: true }] });
  const second = c.ask(E, id, ASK);
  for (let n = 1; n < 8; n++) {
    await rest(40);
    c.say(row, { says: [{ job: jobs[0], n, text: 'x' }] });
  }
  c.say(row, { says: [{ job: jobs[0], n: 8, done: true }] });
  c.say(row, { says: [{ job: jobs[1], n: 0, took: true }] });
  c.say(row, { says: [{ job: jobs[1], n: 1, text: 'second', done: true }] });
  assert.equal((await first).text, 'xxxxxxx');
  assert.equal((await second).text, 'second');
  assert.equal(on(), true);
});
test('each ending says whose fault it was', async () => {
  const over = (signs, most, during = () => {}) =>
    new Promise((ok) => {
      makeSilence({ signs, most })({ id: 'pc', name: 'Not' }, 80, (why, asleep) => ok({ why, asleep }));
      during();
    });
  assert.deepEqual(await over(() => 0, 1000), {
    why: 'Not didn’t respond. It may have gone to sleep.',
    asleep: true,
  });
  let n = 0;
  const busy = await over(() => ++n, 200);
  assert.match(busy.why, /^“Not” is connected, but was too busy/);
  assert.equal(busy.asleep, false);
  const slow = await over(
    () => 0,
    200,
    () => setImmediate(() => block(600)),
  );
  assert.match(slow.why, /^Hetu’s server was too slow/);
  assert.equal(slow.asleep, false);
});
