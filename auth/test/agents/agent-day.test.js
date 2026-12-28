// The day's number of answers of Claude Code on a computer (src/system/agent-day.js): the client holds it, and Hetu waits by what it says.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dayIn } from '../../src/system/agent-day.js';
import { boot, until } from './agent-boot.js';

const LEFT = { look: [11, 40], opens: true };

test('a message waits once the answers in chats are used up, though board answers are left, and goes when there are more', async (t) => {
  const d = await boot(t);
  await d.join();
  await d.offers({ day: { card: [20, 20], ...LEFT } });
  const id = await d.write('Hello'),
    agent = async () => (await d.api('/desk/api/talks')).agent;
  const now = await agent();
  assert.deepEqual([now.there, now.day, now.all[id].how], ['limit', { used: 20, most: 20, opens: true }, 'limit']);
  assert.equal(d.jobs.length, 0);
  // The owner's press has the computer show its own window. No number goes along.
  assert.equal((await d.api('/desk/api/agent', 'POST', { do: 'day', card: d.one })).error, undefined);
  assert.deepEqual(await until(() => d.heard.find((x) => x.type === 'show')), { type: 'show', what: 'agent-day' });
  await d.offers({ day: { card: [20, 100], ...LEFT } });
  await d.next(0);
  assert.equal((await agent()).day, undefined);
});

test('a refusal because of the day isn’t tried again, also from an app that says it in words alone', async (t) => {
  for (const no of [
    { error: 'No more today.', needs: 'limit' },
    {
      error:
        'Today’s limit of 20 answers with Claude Code is reached. You can change it in the Hetu client on that computer.',
    },
  ]) {
    const d = await boot(t, { limits: { rest: 1 } });
    await d.join();
    await d.offers();
    const id = await d.write('Hello');
    await d.say(await d.next(0), { took: true }, { ...no, offline: true });
    const how = await until(async () => {
      const x = (await d.api('/desk/api/talks')).agent.all[id];
      return x.how === 'failed' && x;
    });
    assert.equal(how.why, no.error);
    d.agent.tick();
    assert.equal(d.jobs.length, 1);
    assert.match((await d.api('/desk/api/agent', 'POST', { do: 'day', card: d.one })).error, /can’t be reached/);
  }
});

test('what a computer says of its day is checked', () => {
  assert.deepEqual(dayIn({}), {});
  assert.deepEqual(dayIn({ day: 'x' }), {});
  assert.deepEqual(dayIn({ day: { card: [1, 2, 3], look: [-1, 4], full: 'yes', opens: 1 } }), { day: {} });
  assert.deepEqual(dayIn({ day: { card: [1, 1e6], look: ['1', 2], other: [1, 2] } }), { day: {} });
  assert.deepEqual(dayIn({ day: { card: [1, 2], full: true } }), { day: { card: [1, 2], full: true } });
});
