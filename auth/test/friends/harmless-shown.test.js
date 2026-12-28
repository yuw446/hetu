// Agents press nothing on a board while it's shown to friends, only to watch or to work on together (src/agents/harmless.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeHarmless, WHY } from '../../src/agents/harmless.js';
import { E, boot } from './boot.js';

for (const together of [false, true])
  test(`a slider is left alone during a show ${together ? 'to work on together' : 'to watch'}, also one that isn’t in it`, async (t) => {
    const w = await boot(t),
      harmless = makeHarmless({
        db: w.db,
        desk: w.desk,
        made: w.made,
        // As stays.js's seenBy says it: this desk has no board that stays shared (harmless-stays.test.js has).
        shown: (e, board, card) => {
          const s = w.friends.state(e);
          return s && (s.board === board || s.cards.includes(card)) ? 'now' : '';
        },
        limits: { take: 40, run: 40 },
      }),
      use = (card) => harmless.use(E, { card, inputs: { level: 0.4 } }, null);
    w.change((l) => l.panes.push({ id: 'apart00001', app: 'slider', value: 0.5, x: 800, y: 0, w: 288, h: 168 }));
    for (const id of ['dialdial01', 'apart00001']) assert.equal((await use(id)).state, 'done', id);
    await w.begin({ together, ...(together ? { writes: [] } : {}) });
    assert.equal(!!w.friends.state(E).together, together);
    for (const id of ['dialdial01', 'apart00001']) assert.equal((await use(id)).next, WHY.shown, id);
    assert.deepEqual(harmless.list(E).harmless, []);
    w.friends.stop(E);
    assert.equal((await use('apart00001')).state, 'done');
  });
