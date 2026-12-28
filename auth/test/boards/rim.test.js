import test from 'node:test';
import assert from 'node:assert/strict';
import { guestsOn, whoSays } from '../../desk/boards/rim.js';

const T = 1e12,
  con = (n, more = {}) => ({
    conn: `c${n}`,
    name: `“AI ${n}”`,
    at: { board: 'desk', card: '', until: T + 300_000 },
    ...more,
  }),
  on = (connections, calls = [], now = T) =>
    guestsOn({ connections, calls, pages: [{ id: 1 }, { id: 2 }], computers: [{ id: 'pc', on: true }] }, 'desk', now);

test('the line is for AIs on this board, not for their own pages, computers, or AIs elsewhere', () => {
  assert.deepEqual(on([]), { names: [], busy: false, next: Infinity });
  assert.deepEqual(
    on([
      con(1),
      con(2, { at: { board: 'other', card: '', until: T + 1 } }),
      con(3, { at: undefined }),
      con(4, { paused: 5 }),
      con(5, { conn: 'c-5', ended: true }),
    ]).names,
    ['“AI 1”'],
  );
  assert.deepEqual(on([con(1)], [], T + 300_000).names, [], 'it leaves without news');
  assert.deepEqual(
    on([con(1, { conn: 'legacy', ended: true })]).names,
    ['“AI 1”'],
    'one from before connections had ids has nothing to look up, and is here all the same',
  );
});
test('Claude Code on one’s own computer is here while it works on a card of this board', () => {
  const x = (pc) => ({ connections: [], calls: [], computers: [{ id: 'pc', on: true, cards: ['p-1'], ...pc }] }),
    names = (pc) => guestsOn(x(pc), 'desk', T, (id) => id === 'p-1').names;
  assert.deepEqual(names({ agents: ['p-1'] }), ['Claude Code']);
  assert.deepEqual(names({ agents: ['p-2'] }), [], 'on another board');
  assert.deepEqual(names({ agents: [] }), [], 'a model that answers a card isn’t someone on the board');
  assert.deepEqual(names({}), []);
  assert.deepEqual(names({ on: false, agents: ['p-1'] }), []);
});
test('it’s brighter while one that’s here changes something, and holds between short calls', () => {
  const call = (more) => ({ conn: 'c1', effect: 'changes', state: 'done', at: T - 9000, done: T - 5000, ...more }),
    busy = (more) => on([con(1)], [call(more)]).busy;
  assert.equal(busy(), true);
  assert.equal(on([con(1)], [call()]).next, 10_000, 'it’s looked at again when that’s over');
  assert.equal(busy({ state: 'running', done: undefined }), true);
  assert.equal(on([con(1)], [call({ state: 'running' })]).next, 300_000);
  assert.equal(busy({ effect: 'looks' }), false);
  assert.equal(busy({ state: 'refused' }), false);
  assert.equal(busy({ state: 'unknown' }), false);
  assert.equal(busy({ conn: 'c9' }), false);
  assert.equal(busy({ done: T - 15_000 }), false);
});
test('it says who, and only how many when there are more than two', () => {
  assert.equal(whoSays(['“Claude”']), '“Claude” is here');
  assert.equal(whoSays(['Laptop', '“Claude”']), 'Laptop and “Claude” are here');
  assert.equal(whoSays(['a', 'b', 'c']), '3 AIs are here');
  assert.equal(whoSays([]), '');
});
