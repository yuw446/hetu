// A routine that runs only when Start is pressed, and the Routine card that has the button (src/agents/routines.js, desk/agents/routine-rules.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { keepLook, migrate } from '../../desk/boards/layout.js';
import { stepsOf } from '../../desk/agents/routine-rules.js';
import { NEVER, OFTEN, PRESS, nextAt } from '../../src/agents/routine-times.js';
import { E, ROUTINE, boot, until } from './routine-boot.js';

const DAY = 24 * 3600_000,
  PRESSED = { ...ROUTINE, often: PRESS };

test('no clock starts it, and a press does, each time', async (t) => {
  const w = await boot(t),
    id = w.begun(PRESSED);
  assert.equal(w.one(id).next, undefined, 'there’s no next time to show');
  for (const days of [1, 8, 400]) {
    w.box.t += days * DAY;
    w.box.r.tick();
  }
  assert.equal(w.jobs.length, 0);
  for (const n of [1, 2]) {
    w.act({ do: 'run', id });
    const job = await until(() => w.jobs[n - 1]);
    await w.say(job, { took: true });
    await w.say(job, { done: true, text: 'Nothing to change.' });
    await until(() => !w.one(id).on);
    w.box.r.tick();
    assert.equal(w.jobs.length, n, 'and not again by itself');
  }
});

test('turning it on takes the check, a press after that doesn’t, and a time of its own takes it again', async (t) => {
  const w = await boot(t),
    { id } = w.act({ do: 'save', ...PRESSED }),
    asks = (a) => w.box.r.asks(E, a);
  assert.notEqual(w.box.r.act(E, { do: 'run', id }).status, 200, 'not before it’s on');
  assert.equal(asks({ do: 'on', id }), true);
  w.act({ do: 'on', id, seen: w.one(id) });
  assert.equal(asks({ do: 'run', id }), false);
  const same = { do: 'save', id, ...PRESSED, computer: w.computer };
  assert.equal(asks({ ...same, often: 'day' }), true, 'from now on by itself');
  assert.equal(asks({ ...same, words: 'Else' }), true);
});

test('waiting for its computer, it can be told not to', async (t) => {
  const w = await boot(t),
    id = w.begun(PRESSED);
  w.leave();
  await until(() => !w.box.c.computers(E)[0]?.on);
  w.act({ do: 'run', id });
  assert.ok(w.one(id).held, 'it says that it waits');
  w.act({ do: 'stop', id });
  assert.ok(!w.one(id).held);
  await w.join();
  await w.offers();
  w.box.r.tick();
  assert.equal(w.jobs.length, 0);
});

test('its next time is never, and the security check can’t be set to it', () => {
  assert.equal(nextAt({ often: PRESS, time: '08:00', tz: 'UTC' }, Date.now()), NEVER);
  assert.ok(!OFTEN.includes(PRESS));
});

test('the board keeps which routine a card starts, and nothing else of it', () => {
  const pane = { id: 'p1', app: 'routine', x: 0, y: 0, w: 360, h: 264 },
    kept = (routine, more) => migrate({ panes: [{ ...pane, routine, ...more }], deck: [], cables: [] }).panes[0],
    ID = `r-${'0a'.repeat(8)}`;
  assert.equal(kept(ID, { words: 'Private words' }).routine, ID);
  assert.equal(kept(ID, { words: 'Private words' }).words, undefined);
  assert.equal(kept('check').routine, 'check');
  for (const bad of ['r-1', `${ID}0`, 'toString', { a: 1 }, 7, null]) assert.equal(kept(bad).routine, undefined);
  const stored = migrate({ panes: [{ ...pane, routine: ID }], deck: [], cables: [] }),
    old = { ...stored, v: 87, panes: [{ ...pane }] };
  assert.equal(keepLook(old, stored).panes[0].routine, ID, 'an older page doesn’t lose it');
  assert.equal(keepLook({ ...old, v: 88 }, stored).panes[0].routine, undefined, 'a page of today may');
});

test('its words as steps', () => {
  assert.deepEqual(stepsOf('1. Sort them\n\n - Name them\n• 2 icons each\n2026 stays'), [
    'Sort them',
    'Name them',
    '2 icons each',
    '2026 stays',
  ]);
  assert.deepEqual(stepsOf(undefined), []);
});
