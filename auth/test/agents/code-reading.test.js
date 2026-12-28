// Who may read Hetu's own code, and how much (src/agents/code-reading.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { makeCodeReading, HOURLY, DAILY } from '../../src/agents/code-reading.js';
import { makeAiRules } from '../../src/agents/ai-rules.js';
import { fromGraph } from '../../src/system/trail-calls.js';

const E = 'fran@example.com',
  ONE = `c-${'1'.repeat(16)}`,
  TWO = `c-${'2'.repeat(16)}`,
  HOUR = 3600_000;
function world(more = {}) {
  const db = new DatabaseSync(':memory:'),
    clock = { t: 1e12 },
    did = [],
    trail = { act: (x) => did.push(x), tell: (x) => did.push(x), look: (x) => did.push(x) },
    parts = { db, trail, now: () => clock.t, told: (e) => did.push(`told ${e}`), ...more },
    code = makeCodeReading(parts),
    rules = makeAiRules({ db, trail, code, now: parts.now });
  let n = 0;
  /** A call as the graph reports it: asked first, then told with its size. */
  const call = (tool = 'hetu_code', { conn = ONE, gave = 100 } = {}) => {
    const b = { trace: 'a'.repeat(32), id: String(++n).padStart(16, '0'), conn, tool, effect: 'looks', who: E },
      said = fromGraph(trail, { ...b, phase: 'ask' }, undefined, rules);
    if (said.status === 200) fromGraph(trail, { ...b, phase: 'look', ended: 'done', gave }, undefined, rules);
    return said;
  };
  return { db, clock, did, code, call, parts };
}

test('the switch stops the code from the next call, for every connection, and nothing else', () => {
  const w = world();
  assert.equal(w.call().status, 200);
  assert.equal(w.code.set(E, { on: false }).status, 200);
  for (const conn of [ONE, TWO]) {
    const no = w.call('hetu_code', { conn });
    assert.deepEqual([no.status, no.why], [403, 'code-off']);
    assert.match(no.error, /Only Fran can turn it on/);
  }
  assert.equal(w.call('search').status, 200);
  assert.ok(!makeCodeReading(w.parts).on(E), 'a restart doesn’t turn it on');
  assert.equal(w.code.set(E, { on: true }).status, 200);
  assert.equal(w.call().status, 200);
  assert.deepEqual(
    w.did.filter((x) => /^code/.test(x.do)).map((x) => x.do),
    ['code-off', 'code-on'],
  );
  assert.equal(w.code.set(E, { on: 'yes' }).status, 400);
});
test('it can always be turned off, and on only when that’s written down', () => {
  const act = () => {
      throw Object.assign(new Error('full'), { unwritten: true });
    },
    w = world({ trail: { act, tell() {} } });
  assert.equal(w.code.set(E, { on: false }).status, 200);
  assert.equal(w.code.set(E, { on: true }).status, 503);
  assert.ok(!w.code.on(E));
});
test('the switch is for all profiles of its person', () => {
  const w = world({ together: () => [E, 'space:1'] });
  w.code.set('space:1', { on: false });
  assert.ok(!w.code.on(E));
  assert.deepEqual(
    w.did.filter((x) => typeof x === 'string'),
    [`told ${E}`, 'told space:1'],
  );
});
test('each connection has its calls an hour, also after a restart', () => {
  const w = world();
  for (let i = 0; i < HOURLY; i++) {
    assert.equal(w.call().status, 200);
    w.clock.t += 1000;
  }
  const no = w.call();
  assert.deepEqual([no.status, no.why], [403, 'code-limit']);
  assert.match(no.error, /120 times an hour.*in 58 minutes/);
  assert.equal(w.call('search').status, 200);
  assert.equal(w.call('hetu_code', { conn: TWO }).status, 200);
  assert.equal(makeCodeReading(w.parts).no(E, ONE).why, 'code-limit');
  w.clock.t += HOUR - HOURLY * 1000 + 1;
  assert.equal(w.call().status, 200);
});
test('and its characters a day, with room again as the oldest gets a day old', () => {
  const w = world();
  w.call('hetu_code', { gave: DAILY - 10 });
  w.clock.t += 2 * HOUR;
  assert.equal(w.call('hetu_code', { gave: 20 }).status, 200);
  const no = w.call();
  assert.equal(no.status, 403);
  assert.match(no.error, /in 22 hours/);
  assert.equal(w.call('hetu_code', { conn: TWO }).status, 200);
  w.clock.t += 22 * HOUR;
  assert.equal(w.call().status, 200);
});
test('the Work chats go by the same switch and limits, together', async () => {
  const w = world();
  let asked = 0;
  const read = w.code.forChats(async (a) => {
    asked++;
    if (a.slow) w.code.set(E, { on: false });
    return { found: [a.find] };
  });
  assert.deepEqual(await read(E, { find: 'x' }), { found: ['x'] });
  assert.match((await read(E, { slow: true })).problem, /turned off/, 'off while it was looked up');
  assert.match((await read(E, {})).problem, /turned off/);
  assert.equal(asked, 2);
  w.code.set(E, { on: true });
  for (let i = 2; i < HOURLY; i++) await read(E, {});
  assert.match((await read(E, {})).problem, /120 times/);
  assert.equal(asked, HOURLY);
  assert.equal(w.code.forChats(null), null);
});
