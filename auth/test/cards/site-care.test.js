// The warning for fonts that came with a computer (desk/settings/site-care.js): found in the shapes that the font cards save and send, and not where one is only named.
import test from 'node:test';
import assert from 'node:assert/strict';
import { fontsIn } from '../../desk/settings/site-care.js';

const letters = Object.fromEntries([...'ABCDEFGHIJKL'].map((c) => [c, '!9_9wPB4PC4D']));

test('fonts from a computer are found in what the font cards save and send', () => {
  const sent = {
    kind: 'pixel-font',
    now: 0,
    fonts: [
      { name: 'Brick', h: 9, g: letters },
      { name: 'Lucida Grande 10', h: 13, g: letters },
    ],
  };
  assert.deepEqual(fontsIn(JSON.stringify(sent)), ['Lucida Grande 10']);
  assert.deepEqual(fontsIn({ fonts: [{ name: 'DIN Condensed 10', h: 10, p: 'x'.repeat(300) }] }), ['DIN Condensed 10']);
  // Font to pixels: the font's name is under `from`, and its letters one step inside.
  assert.deepEqual(fontsIn({ from: 'Helvetica Neue', tall: 10, call: '', made: { h: 13, stem: 1, g: letters } }), [
    'Helvetica Neue',
  ]);
});

test('a setting that only names a font isn’t one', () => {
  for (const v of [
    { font: 'Helvetica', size: 3, more: { a: 1 } },
    { from: 'Georgia', made: null },
    { title: 'New York', words: 'a long text about the city, with spaces between all of its words' },
    { from: 'My own', made: { g: letters } },
    'Helvetica',
    null,
  ])
    assert.deepEqual(fontsIn(v), [], JSON.stringify(v));
});
