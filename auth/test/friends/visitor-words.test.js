// The words a visitor wrote on a slider (desk/cards/dial-rules.js): marked as theirs wherever the slider goes, and left out of all that an agent or a file gets.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { savedOf } from '../../desk/basics/open-kinds.js';
import { migrate } from '../../desk/boards/layout.js';
import { dialOf, keepTheirs, theirWords, withoutTheirs, writtenIn } from '../../desk/cards/dial-rules.js';
import { makeCardLooks } from '../../src/agents/card-looks.js';
import { setOf } from '../../src/custom/kinds.js';
import { makeSliderSet } from '../../src/custom/slider-set.js';

const theirs = (dial, more) => ({ id: 's', app: 'slider', x: 0, y: 0, w: 288, h: 168, guest: true, dial, ...more }),
  board = (...panes) => migrate({ version: 86, panes, cables: [] });

test('a word without a mark on a visitor’s slider is theirs, and the mark goes with the word', () => {
  assert.deepEqual(dialOf(theirs({ label: 'Hot', unit: 'm', own: ['unit'] })), {
    label: 'Hot',
    unit: 'm',
    theirs: ['label'],
    own: ['unit'],
  });
  // Both at once can't be: theirs counts. A mark without its word goes.
  assert.deepEqual(theirWords(theirs({ label: 'Hot', theirs: ['label'], own: ['label'] })), ['label']);
  assert.deepEqual(dialOf(theirs({ step: 2, theirs: ['label'] })), { step: 2 });
  // A copy or a linked one, which may not know that a visitor added it, has it in the words themselves.
  const p = board(theirs({ label: 'Hot' })).panes[0];
  assert.deepEqual(theirWords({ app: 'slider', dial: p.dial }), ['label']);
  assert.equal(board(theirs({ label: 'Hot' }, { app: 'wave' })).panes[0].guest, undefined);
});

test('undo and an older version bring the mark back with the words', () => {
  const was = board(theirs({ label: 'Hot' })),
    mine = structuredClone(was);
  mine.panes[0].dial = writtenIn(mine.panes[0], { label: 'Tide' });
  const saved = keepTheirs(board(...mine.panes), was);
  assert.deepEqual(saved.panes[0].dial, { label: 'Tide', own: ['label'] });
  assert.deepEqual(theirWords(keepTheirs(board(...was.panes), saved).panes[0]), ['label']);
  // Claiming a visitor's word as it stands isn't typing it.
  const claimed = board(theirs({ label: 'Hot', own: ['label'] }));
  assert.deepEqual(theirWords(keepTheirs(claimed, was).panes[0]), ['label']);
});

test('no agent gets them: not in its settings, a picture, what it set, or a card made of it', () => {
  const p = theirs({ label: 'Hot', unit: 'm', step: 2 }, { high: 10, value: 4 });
  assert.deepEqual(setOf(p), { high: 10, value: 4, step: 2 });
  assert.equal(savedOf(withoutTheirs(p)).label, '');
  assert.equal(savedOf(p).label, 'Hot'); // the card itself shows it
  const looks = makeCardLooks({ desk: { settings: () => ({}), filmed: { now: () => new Set() } } });
  assert.match(looks.refuses('e', p), /A visitor wrote words/);
  assert.equal(looks.refuses('e', theirs({ step: 2 })), '');
  const layout = { panes: [structuredClone(p)] },
    set = makeSliderSet({
      desk: { locks: { agent: () => null }, change: (e, b, fn) => (fn(layout), { status: 200 }) },
      No: Error,
    });
  assert.deepEqual(set('e', { id: 'b', name: 'B' }, layout.panes[0], { settings: { look: 'large' } }).settings, {
    step: 2,
    look: 'large',
  });
  assert.deepEqual(theirWords(layout.panes[0]), ['label', 'unit']);
  set('e', { id: 'b', name: 'B' }, layout.panes[0], { settings: { label: 'Tide' } });
  assert.deepEqual([layout.panes[0].dial.label, theirWords(layout.panes[0])], ['Tide', ['unit']]);
});
