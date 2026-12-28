import test from 'node:test';
import assert from 'node:assert/strict';
import { whichOf } from '../../desk/agents/card-chip.js';
import { point, pointed } from '../../desk/cords/pointing.js';

const nameOf = (p) => p.name;
const pane = (id, name, x, y, folder) => ({ id, name, x, y, folder });

test('cards with one name are told apart by where they stand', () => {
  const a = pane('a', 'Slider', 0, 0),
    b = pane('b', 'Slider', 20, 300),
    c = pane('c', 'Slider', 40, 600),
    wave = pane('w', 'Wave', 500, 0),
    stacked = pane('s', 'Slider', 0, 900, 'f');
  const which = (p, all) => whichOf(all, p, nameOf);
  assert.equal(which(wave, [a, b, wave]), '');
  assert.equal(which(a, [a, wave, stacked]), '', 'one in a stack is on another surface');
  assert.deepEqual([which(a, [b, a]), which(b, [b, a])], ['upper', 'lower']);
  const beside = pane('r', 'Slider', 400, 10);
  assert.deepEqual([which(a, [beside, a]), which(beside, [beside, a])], ['left', 'right']);
  assert.deepEqual(
    [a, b, c].map((p) => which(p, [c, a, b])),
    ['1st', '2nd', '3rd'],
  );
});

test('what a line names is lit on its board, and nothing on another', () => {
  const l = {
    panes: [pane('a', 'Slider', 0, 0), pane('w', 'Wave', 500, 0), pane('z', 'Note', 0, 500)],
    cables: [{ from: 'a', out: 'level', to: 'w', in: 'speed' }],
  };
  point({ cards: ['a', 'w'], cord: { from: 'a', out: 'level', to: 'w', in: 'speed' } });
  assert.deepEqual([...pointed(l).cards.keys()], ['a', 'w']);
  assert.equal(pointed(l).cords.size, 1);
  assert.equal(pointed({ panes: [], cables: [] }), null);
  point({ cards: ['a', 'w'], cord: { from: 'a', out: 'level', to: 'w', in: 'gone' } });
  assert.equal(pointed(l).cords.size, 0, 'a cord that’s gone');
  point(null);
  assert.equal(pointed(l), null);
});
