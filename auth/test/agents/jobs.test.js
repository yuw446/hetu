// The cards that run, as the bar at a board's top right lists them (desk/agents/jobs.js), and the line it folds to.
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeJobs } from '../../desk/agents/jobs.js';
import { lineOf } from '../../desk/agents/doing-bar.js';

const PANES = [
    ['go', 'button'],
    ['a', 'ai'],
    ['b', 'paint'],
    ['c', 'ask'],
    ['loop', 'loop'],
    ['n', 'note'],
    ['clip', 'shot'],
    ['file', 'file'],
  ].map(([id, app]) => ({ id, app })),
  CHAIN = [{ by: ['go'], letter: '', cards: ['a', 'b', 'c'].map((id, i) => ({ id, n: i + 1 })) }];
/** What boards/running.js hands over. */
const at = (more) => ({
  board: 'one',
  layout: { panes: PANES, cables: [] },
  chains: [],
  works: [],
  stays: [],
  due: new Map(),
  said: new Map(),
  nameOf: (id) => id.toUpperCase(),
  by: () => 'Claude Sonnet',
  ...more,
});
const says = (g) =>
  g.all.map((a) => [a.name, a.says, a.tasks.map((t) => `${t.text} ${t.state}${t.note ? ` ${t.note}` : ''}`)]);

test('a card is listed once it takes a moment, with who does it and for how long, and stays a moment when it’s done', () => {
  const on = makeJobs(),
    w = at({ works: ['a'], said: new Map([['a', { began: 1000 }]]) });
  const first = on(w, [], 1000);
  assert.deepEqual(first.all, []);
  assert.equal(first.next, 700, 'it looks again by itself');
  const g = on(w, [], 9000);
  assert.deepEqual(says(g), [['1 card', '', ['A doing 8 s']]]);
  assert.equal(g.all[0].tasks[0].about, 'Claude Sonnet');
  assert.equal(g.all[0].tasks[0].stop, true);
  assert.equal(g.next, 1000, 'the time goes on');
  assert.deepEqual(says(on(at(), [], 10_000)), [['1 card', 'Done', ['A done']]]);
  assert.deepEqual(on(at(), [], 15_001).all, []);
});

test('one that didn’t work says so, and one that was stopped isn’t a fault', () => {
  const on = makeJobs();
  on(at({ works: ['a', 'b'] }), [], 0);
  const g = on(
    at({
      said: new Map([
        ['a', { problem: 'It broke.' }],
        ['b', { problem: 'Stopped.' }],
      ]),
    }),
    [],
    2000,
  );
  assert.deepEqual(says(g)[0][2], ['A done didn’t finish', 'B done stopped']);
  assert.deepEqual(
    g.all[0].tasks.map((t) => t.bad),
    [true, false],
  );
});

test('their computer’s name and usual time come from its line', () => {
  const on = makeJobs(),
    computers = [{ name: 'Studio PC', line: [{ card: 'b', began: 500, usual: 40_000 }] }],
    w = at({ works: ['b'] });
  on(w, computers, 1000);
  const [t] = on(w, computers, 3500).all[0].tasks;
  assert.equal(t.about, 'Studio PC · usually 40 s');
  assert.equal(t.note, '3 s');
});

test('a chain is one part in its order, that goes on from card to card', () => {
  const on = makeJobs(),
    next = (after) => ({ is: 'next', after });
  on(
    at({
      chains: CHAIN,
      works: ['a'],
      due: new Map([
        ['b', next('a')],
        ['c', next('b')],
      ]),
    }),
    [],
    0,
  );
  const w = at({
      chains: CHAIN,
      works: ['b'],
      due: new Map([
        ['c', next('b')],
        ['n', next('b')],
      ]),
    }),
    g = on(w, [], 5000);
  assert.deepEqual(says(g), [['Chain', '1 of 3', ['A done', 'B doing 0 s', 'C todo']]], 'a note isn’t a job');
  assert.deepEqual(g.all[0].stop, ['b', 'c']);
  assert.equal(g.all[0].about, 'from GO');
  assert.deepEqual(lineOf(g.all), { text: 'B', count: '1 of 3', state: 'on' });
  const asks = on(at({ chains: CHAIN, said: new Map([['c', { asking: 1 }]]) }), [], 60_000);
  assert.deepEqual(says(asks)[0][2], ['A done', 'B done', 'C ask Waits for your yes']);
  assert.equal(lineOf(asks.all).text, 'C waits for you');
});

test('a loop says its round', () => {
  const on = makeJobs(),
    w = at({
      chains: [
        {
          by: [],
          letter: 'A',
          cards: [
            { id: 'loop', n: 1 },
            { id: 'a', n: 2 },
          ],
        },
      ],
      works: ['loop', 'a'],
      said: new Map([['loop', { loop: { round: 3, of: 10 } }]]),
    });
  on(w, [], 0);
  const [p] = on(w, [], 1000).all;
  assert.deepEqual([p.name, p.says, p.kind], ['LOOP', 'Round 3 of 10', 'loop']);
});

test('clips and renders are in it, what stays on is only named, and another board starts anew', () => {
  const on = makeJobs(),
    w = at({ works: ['clip', 'file'], stays: ['go'] });
  on(w, [], 0);
  const g = on(w, [], 1000);
  assert.deepEqual(
    g.all[0].tasks.map((t) => [t.text, t.stop]),
    [
      ['CLIP', true],
      ['FILE', false],
    ],
    'a render is stopped on its card',
  );
  assert.deepEqual(g.stays, ['GO']);
  assert.deepEqual(
    on(at({ stays: ['go'] }), [], 2000).all.map((a) => a.says),
    ['Done'],
  );
  assert.deepEqual(on(at({ stays: ['go'] }), [], 9000).all, [], 'that alone doesn’t bring it up');
  on(w, [], 10_000);
  assert.deepEqual(on(at({ board: 'two' }), [], 11_000).all, []);
});
