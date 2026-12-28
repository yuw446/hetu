// Which cards on a board wait, and for what (desk/boards/due.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { dueOf, lackOf } from '../../desk/boards/due.js';

const pane = (id, app = 'ai', more = {}) => ({ id, app, x: 0, y: 0, w: 1, h: 1, ...more });
const cord = (from, to, out = 'text', into = 'text') => ({ from, out, to, in: into });
const on = (panes, cables, said) =>
  Object.fromEntries(
    [...dueOf({ panes, cables }, new Map(Object.entries(said)))].map(([id, d]) => [
      id,
      d.is === 'next' ? `next ${d.after}` : `${d.is} ${d.says}`,
    ]),
  );
const running = { state: 'running' },
  waiting = { state: 'waiting' },
  idle = { state: 'idle' };

test('all that comes after a card at work will change, and nothing else', () => {
  const panes = [
    pane('a'),
    pane('b', 'paint'),
    pane('c'),
    pane('n', 'note'),
    pane('m', 'made'),
    pane('n2', 'note'),
    pane('x'),
    pane('before'),
    pane('s', 'style'),
  ];
  const cables = [
    cord('before', 'a'),
    cord('a', 'b'),
    cord('b', 'c', 'image', 'image'),
    cord('c', 'n'),
    cord('n', 'm'),
    cord('m', 'n2'),
    cord('c', 's'),
  ];
  assert.deepEqual(
    on(panes, cables, { a: running }),
    { b: 'next a', c: 'next b', n: 'next c', m: 'next n' },
    'a custom card may give out nothing new, and words are only offered to a Style card',
  );
  assert.deepEqual(on(panes, cables, { a: idle, b: idle }), {});
  assert.deepEqual(on(panes, cables, {}), {});
});
test('what goes out when a card fails changes nothing for now', () => {
  assert.deepEqual(
    on([pane('a'), pane('b'), pane('n', 'note')], [cord('a', 'b', 'failed'), cord('a', 'n', 'failed')], { a: running }),
    {},
  );
});
test('a card in a line says its place, and those after it still will change', () => {
  const panes = ['a', 'b', 'c', 'd', 'e'].map((id) => pane(id)),
    cables = [cord('b', 'c')];
  assert.deepEqual(
    on(panes, cables, {
      a: running,
      b: { state: 'running', line: 'Next in line' },
      d: waiting,
      e: { state: 'waiting', off: 'Mac isn’t connected' },
    }),
    { b: 'queued Next in line', c: 'next b', d: 'queued Waits its turn', e: 'stuck Mac isn’t connected' },
  );
  assert.deepEqual(
    on(panes, cables, {
      b: { state: 'idle', behind: 1 },
      a: { ...running, behind: 2 },
      d: { state: 'idle', behind: 2 },
    }),
    { b: 'queued Next in line', c: 'next b', d: 'queued 2 ahead of it' },
    'one at work is only that',
  );
});
test('a card fed by two waits for the one that isn’t done', () => {
  assert.deepEqual(
    on([pane('a'), pane('b'), pane('c')], [cord('a', 'c'), cord('b', 'c')], { a: idle, b: running, c: waiting }),
    { c: 'next b' },
  );
});
test('nothing is said past a card that may stop there', () => {
  for (const app of ['ask', 'send', 'route', 'source']) {
    const out = app === 'route' ? 'r1' : 'text',
      panes = [pane('a'), pane('g', app), pane('b')],
      cables = [cord('a', 'g'), cord('g', 'b', out)];
    assert.deepEqual(on(panes, cables, { a: running }), { g: 'next a' }, app);
    assert.deepEqual(on(panes, cables, { g: { state: 'idle' } }), {}, `${app}, waiting for a yes`);
  }
});
test('one that waits for Start doesn’t run, and a pinned one stays as it is but passes it on', () => {
  assert.deepEqual(
    on([pane('a'), pane('b', 'ai', { wait: true }), pane('c')], [cord('a', 'b'), cord('b', 'c')], { a: running }),
    {},
  );
  assert.deepEqual(
    on([pane('a'), pane('b'), pane('c')], [cord('a', 'b'), cord('b', 'c')], {
      a: running,
      b: { state: 'idle', kept: true },
    }),
    { c: 'next b' },
  );
});
test('a loop: the rest of its round, and what follows the last one', () => {
  const panes = [pane('l', 'loop'), pane('w'), pane('j'), pane('end', 'note')],
    cables = [cord('l', 'w', 'round'), cord('w', 'j'), cord('j', 'l', 'text', 'back'), cord('l', 'end', 'done')];
  assert.deepEqual(on(panes, cables, { l: { state: 'running', going: true }, w: running }), {
    j: 'next w',
    end: 'next l',
  });
  assert.deepEqual(
    on(panes, cables, { l: { state: 'running', going: true }, j: running }),
    { end: 'next l' },
    'whether there’s another round isn’t known',
  );
});
test('cords in a circle on a stored board come to an end', () => {
  assert.deepEqual(
    on(
      [pane('a'), pane('b'), pane('n', 'note'), pane('n2', 'note')],
      [cord('a', 'b'), cord('b', 'a'), cord('b', 'n'), cord('n', 'n2'), cord('n2', 'n')],
      { a: running },
    ),
    { b: 'next a', n: 'next b', n2: 'next n' },
  );
});
test('a card that can’t go on says what is missing, and what to do', () => {
  assert.equal(lackOf({}), null);
  assert.equal(lackOf(undefined), null);
  assert.equal(lackOf({ waitsFor: 'Mac' }).short, 'Mac isn’t connected');
  assert.match(lackOf({ waitsFor: 'Mac' }).long, /awake and online, with the Hetu app open/);
  assert.equal(lackOf({ waitsFor: 'one of your computers' }).short, 'No computer is connected');
  const app = lackOf({ waitsFor: 'Mac', waitsApp: 'Draw Things' }, 'image');
  assert.equal(app.short, 'Draw Things isn’t ready');
  assert.match(app.long, /^Open Draw Things on Mac, with its API Server on/);
  assert.match(
    lackOf({ waitsFor: 'Mac', waitsApp: 'Draw Things', waitsNeeds: 'browse' }, 'image').long,
    /^In Draw Things on Mac, turn on Enable Model Browser/,
  );
  assert.equal(lackOf({ waitsFor: 'Mac', waitsApp: 'Draw Things', waitsNeeds: 'constructor' }, 'image').long, app.long);
  assert.match(lackOf({ waitsFor: 'Mac', waitsApp: 'gemma' }).long, /such as Ollama/);
});
test('a run behind one that waits for a yes says so, and where', () => {
  const l = { panes: [pane('a'), pane('q', 'ask')], cables: [cord('a', 'q')] };
  const due = (said) => dueOf(l, new Map([['a', said]])).get('a');
  assert.deepEqual(due({ state: 'idle', behind: 1, held: 'q' }), { is: 'asks', says: 'Waits for your yes', at: 'q' });
  assert.equal(due({ state: 'idle', behind: 1 }).says, 'Next in line');
});
