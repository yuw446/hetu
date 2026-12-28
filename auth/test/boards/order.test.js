// The order a board's cards run in, as their numbers show it (desk/boards/order.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { alongWith, chainsOf, follow, letterOf, numbersOf, placeIn } from '../../desk/boards/order.js';

const pane = (id, app = 'ai', more = {}) => ({ id, app, x: 0, y: 0, w: 1, h: 1, ...more }),
  mac = { who: 'client', model: 'pc-1/flux' };
const cord = (from, to, out = 'text', into = 'text') => ({ from, out, to, in: into }),
  go = (from, to) => cord(from, to, 'trigger', 'run');
const said = (panes, cables) =>
  Object.fromEntries([...numbersOf(chainsOf({ panes, cables }), (id) => id)].map(([id, x]) => [id, x.text]));

test('one computer does one at a time, in the order the cords were plugged in', () => {
  const four = ['a', 'b', 'c', 'd'],
    cables = ['a', 'c', 'b', 'd'].map((x) => go('go', x));
  assert.deepEqual(said([pane('go', 'button'), ...four.map((x) => pane(x, 'paint', mac))], cables), {
    a: '1',
    c: '2',
    b: '3',
    d: '4',
  });
  assert.deepEqual(
    said([pane('go', 'button'), ...four.map((x) => pane(x, 'paint'))], cables),
    { a: '1', c: '1', b: '1', d: '2' },
    'elsewhere three go side by side',
  );
});
test('a card comes after all that feed it, and what goes out on a failure isn’t counted', () => {
  assert.deepEqual(
    said(
      ['a', 'b', 'c', 'd', 'bad'].map((x) => pane(x)),
      [cord('a', 'b'), cord('a', 'd'), cord('b', 'c'), cord('c', 'd'), cord('a', 'bad', 'failed')],
    ),
    { a: '1', b: '2', c: '3', d: '4' },
  );
});
test('each chain has a letter, on what starts it too; a card in two shows both', () => {
  const panes = [
    pane('go', 'button'),
    pane('t', 'timer'),
    pane('n', 'note'),
    ...['a', 'b', 'x', 'y'].map((x) => pane(x)),
    pane('alone'),
  ];
  assert.deepEqual(
    said(panes, [go('go', 'a'), cord('a', 'b'), go('t', 'x'), cord('x', 'n'), cord('n', 'y'), cord('y', 'b')]),
    { go: 'A', t: 'B', a: 'A1', b: 'A2 B3', x: 'B1', y: 'B2' },
  );
  assert.deepEqual(
    chainsOf({ panes: panes.slice(0, 5), cables: [go('go', 'a'), go('t', 'a'), cord('a', 'b')] }),
    [
      {
        by: ['go', 't'],
        letter: '',
        cards: [
          { id: 'a', n: 1 },
          { id: 'b', n: 2 },
        ],
      },
    ],
    'two that start the same are one chain',
  );
  assert.equal(letterOf(0) + letterOf(25) + letterOf(26), 'AZAA');
});
test('a loop goes round before what comes after it, and circles end', () => {
  const l = {
    panes: [pane('l', 'loop'), pane('w'), pane('j'), pane('end')],
    cables: [cord('l', 'w', 'round'), cord('w', 'j'), cord('j', 'l', 'text', 'back'), cord('l', 'end', 'done')],
  };
  assert.deepEqual(
    [...follow(l, ['l'])],
    [
      ['l', 1],
      ['w', 2],
      ['j', 3],
      ['end', 4],
    ],
  );
  assert.deepEqual(
    [...follow({ panes: [pane('a'), pane('b')], cables: [cord('a', 'b'), cord('b', 'a')] }, ['a'])].length < 3,
    true,
  );
});
test('how far a chain is, and which cards go with one', () => {
  const chains = chainsOf({
    panes: [pane('go', 'button'), pane('a', 'paint', mac), pane('b', 'paint', mac), pane('x')],
    cables: [go('go', 'a'), go('go', 'b')],
  });
  assert.deepEqual(
    placeIn(chains, ['a', 'b'], (id) => id === 'b'),
    { id: 'b', i: 2, of: 2 },
  );
  assert.equal(
    placeIn(chains, ['a'], (id) => id === 'b'),
    null,
  );
  assert.deepEqual([...alongWith(chains, ['b'])].sort(), ['a', 'b']);
  assert.deepEqual([...alongWith(chains, ['x'])], ['x']);
});
