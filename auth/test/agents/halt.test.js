// Stop everything, and let it go on (src/agents/halt.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { makeHalted, makeHalt, HALTED } from '../../src/agents/halt.js';
import { makeAiRules } from '../../src/agents/ai-rules.js';

import { boot, until } from './agent-boot.js';
import { makeDesk } from '../../src/boards/desk.js';
import { makeAi } from '../../src/agents/ai.js';

const E = 'fran@example.com';
function halts(more = {}) {
  const db = new DatabaseSync(':memory:'),
    did = [],
    halted = makeHalted({ db }),
    halt = makeHalt({
      halted,
      live: { state: () => ({ connections: [{ conn: 'c-1' }] }), poke: () => did.push('told') },
      begun: [
        {
          stopFor() {
            throw new Error('one that breaks');
          },
        },
        { stopFor: (e, conn) => did.push(`end ${conn}`) },
      ],
      agent: { stopAll: () => 2, look: () => did.push('look') },
      ai: { stopAll: (e, b) => (did.push(`end ${b}`), { stopped: 3 }) },
      shots: {
        shut: () => {},
        stop: async (e, card) => void did.push(`clip ${card}`),
      },
      drawn: { ends: (e, session, why) => did.push(`drawn ${session} ${why}`) },
      desk: { list: () => [{ id: 'b-1', layout: { panes: [{ id: 'p-1', app: 'shot' }] } }] },
      trail: {
        tell: (x) => did.push(x.do),
        act: (x) => did.push(x.do),
      },
      ...more,
    });
  return { db, did, halted, halt };
}

test('one press ends all of it, though a part of it breaks, and holds', () => {
  const h = halts();
  assert.deepEqual(h.halt.stop(E), { status: 200, stopped: 5 });
  assert.deepEqual(h.did, [
    'end c-1',
    'drawn null You stopped everything.',
    'end b-1',
    'clip p-1',
    'all-stopped',
    'told',
  ]);
  assert.ok(h.halted.at('Fran@example.com'));
  assert.ok(!h.halted.at('friend@example.com'), 'only theirs');
  assert.ok(makeHalted({ db: h.db }).at(E), 'a restart doesn’t let it go');
  h.did.length = 0;
  assert.equal(h.halt.letGo(E).status, 200);
  assert.deepEqual(h.did, ['all-going', 'look', 'told']);
  assert.equal(h.halted.at(E), 0);
});

test('it ends what is under way in every profile, and holds in each', () => {
  const WORK = `space:${'ab'.repeat(16)}`,
    db = new DatabaseSync(':memory:'),
    ended = [],
    halted = makeHalted({ db, together: () => [E, WORK] }),
    { halt } = halts({ halted, shots: null, ai: { stopAll: (e) => (ended.push(e), { stopped: 1 }) } });
  assert.equal(halt.stop(E).stopped, 6); // of each, two cards and two chats
  assert.deepEqual(ended, [E, WORK]);
  assert.ok(halted.at(WORK));
  halt.letGo(E);
  assert.equal(halted.at(WORK), 0);
});

test('going on is written down first, or it stays stopped', () => {
  const h = halts({
    trail: {
      tell() {},
      act() {
        throw Object.assign(new Error('no room'), { unwritten: true });
      },
    },
  });
  h.halt.stop(E);
  assert.equal(h.halt.letGo(E).status, 503);
  assert.ok(h.halted.at(E));
});

test('a connected AI’s calls are refused meanwhile, and its own rules stay', () => {
  const h = halts(),
    rules = makeAiRules({ db: h.db, halted: h.halted.at });
  assert.ok(rules.enter(E, 'legacy').ok);
  h.halt.stop(E);
  assert.equal(rules.enter(E, 'legacy').why, 'stopped');
  assert.ok(rules.enter('friend@example.com', 'legacy').ok);
  assert.equal(rules.paused(E, 'legacy'), false);
  h.halt.letGo(E);
  assert.ok(rules.enter(E, 'legacy').ok);
  assert.match(HALTED, /Let it go on/);
});

test('a Work chat’s run ends, what’s written meanwhile waits, and it begins once it may go on', async (t) => {
  const b = await boot(t),
    how = async (id) => (await b.api('/desk/api/talks')).agent.all[id]?.how;
  await b.join();
  await b.offers();
  const first = await b.write('One');
  await b.next(0);
  b.halt(true);
  assert.equal(b.agent.stopAll(E), 1);
  await until(async () => (await how(first)) !== 'on');
  const second = await b.write('Two', b.two);
  assert.equal(await how(second), 'halted');
  const no = await b.api('/desk/api/agent', 'POST', { do: 'again', id: first });
  assert.match(no.error, /You stopped everything/);
  assert.equal(b.jobs.length, 1);
  b.halt(false);
  b.agent.look(E);
  assert.equal((await b.next(1)).request.for, 'card');
  assert.equal(await how(first), 'stopped', 'one that was cut off waits for a press');
});

test('no chain begins, by a press or a timer, and one that was missed doesn’t catch up', async () => {
  const db = new DatabaseSync(':memory:'),
    desk = makeDesk({ db }),
    clock = { at: Date.UTC(2026, 11, 22, 12) };
  let on = 1,
    asked = 0;
  desk.list(E);
  const at = (id, app, more = {}) => ({ id, app, x: 0, y: 0, w: 360, h: 360, ...more });
  desk.put(E, 'desk', {
    name: 'Desk',
    version: desk.list(E)[0].version,
    layout: {
      panes: [at('t', 'timer', { on: true, every: 60 }), at('a', 'ai')],
      cables: [{ from: 't', out: 'trigger', to: 'a', in: 'run' }],
    },
  });
  const ai = makeAi({
    db,
    desk,
    keyFor: () => 'k',
    pause: async () => {},
    now: () => clock.at,
    readNote: async () => null,
    halted: () => on,
    fetchImpl: async () => {
      asked++;
      return new Response('', { status: 500 });
    },
  });
  ai.save(E, 'a', { ask: 'Say hello' });
  assert.equal(ai.run(E, 'desk', 'a').error, HALTED);
  await ai.tick();
  clock.at += 2 * 3600_000;
  await ai.tick();
  on = 0;
  await ai.tick();
  assert.equal(asked, 0);
  assert.ok(ai.state(E, 'desk').cards.every((c) => c.state === 'idle'));
  assert.equal(ai.run(E, 'desk', 'a').status, 200);
  ai.stopAll(E, 'desk');
});
