// Agents press nothing on a board that stays shared (src/agents/harmless.js, src/friends/stays.js): friends may be on it at any time, also when its owner isn't.
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeHarmless, WHY } from '../../src/agents/harmless.js';
import { boot, DAY, E, MIRA } from './stays-boot.js';

const APART = 'apart00001', // on the shared board, and never ticked
  other = { id: 'otherdial1', app: 'slider', value: 0.5, x: 0, y: 0, w: 288, h: 168 };

async function start(t, take = 40) {
  const w = await boot(t),
    harmless = makeHarmless({
      ...{ db: w.db, desk: w.desk, made: w.made },
      shown: (...a) => w.friends.seenBy(...a),
      limits: { take, run: 40 },
    });
  w.change((l) => l.panes.push({ ...other, id: APART, x: 800 }));
  assert.equal(
    w.desk.put(E, 'b-00000000000000aa', {
      name: 'Other',
      version: 0,
      layout: { panes: [other], cables: [], order: [other.id] },
    }).status,
    200,
  );
  return Object.assign(w, { harmless, press: (card) => harmless.use(E, { card, inputs: { level: 0.4 } }, null) });
}

test('no control on it is pressed, ticked or not, until it ends, also while it’s paused', async (t) => {
  const w = await start(t),
    none = async (when) => {
      for (const id of ['dialdial01', APART]) assert.equal((await w.press(id)).next, WHY.stays, `${id} ${when}`);
      assert.deepEqual(
        w.harmless.list(E).harmless.map((c) => c.card),
        [other.id],
        when,
      );
      assert.equal((await w.press(other.id)).state, 'done', 'a board of the owner’s own goes on as before');
    };
  for (const id of ['dialdial01', APART]) assert.equal((await w.press(id)).state, 'done', id);
  await w.start();
  await none('while nobody is on it');
  await w.enter(MIRA);
  await none('while a friend is on it');
  await w.restart();
  await none('after a restart');
  w.clock.at += 31 * DAY;
  w.friends.tick();
  assert.equal(w.friends.stays.shared(MIRA)[0].ready, false);
  await none('while it’s paused');
  w.friends.stays.change(E, w.share().id, { do: 'end' });
  assert.equal((await w.press('dialdial01')).state, 'done', 'it’s the owner’s alone again');
});

test('a press that waits when the board becomes shared never happens', async (t) => {
  const w = await start(t, 5000),
    was = w.pane('dialdial01').value,
    pressed = w.press('dialdial01');
  const [waits] = w.harmless.state(E).waits;
  assert.equal(waits.card, 'dialdial01');
  await w.start();
  assert.equal(w.harmless.answer(E, { take: waits.id, page: 'page12345678' }).status, 409);
  assert.equal((await pressed).next, WHY.stays);
  assert.equal(w.pane('dialdial01').value, was);
});
