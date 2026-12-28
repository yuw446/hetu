import test from 'node:test';
import assert from 'node:assert/strict';
import { boxesIn, tickIn, pictureOn, pressedIn } from '../../desk/notes/note-lines.js';

const NOTE = '\n\n# Steps\n\n- [ ] Cut\n- [x] Solder\n```\n- [ ] an example\n```\n1. [ ] Test\n';
test('one box is ticked, and nothing else in the note changes', () => {
  const seen = NOTE.trim();
  assert.equal(tickIn(seen, NOTE, 2, true).body, NOTE.replace('[ ] Cut', '[x] Cut'));
  assert.equal(tickIn(seen, NOTE, 3, false).body, NOTE.replace('[x] Solder', '[ ] Solder'));
  assert.equal(tickIn(seen, NOTE, 7, true).body, NOTE.replace('1. [ ] Test', '1. [x] Test'));
  assert.deepEqual(tickIn(seen, NOTE, 3, true), { same: true });
});
test('the boxes of a note are counted as they are ticked, without the examples in its code', () => {
  assert.deepEqual(boxesIn(NOTE), [
    { line: 2, on: false },
    { line: 3, on: true },
    { line: 7, on: false },
  ]);
  assert.deepEqual(boxesIn(NOTE.replace(/\n/g, '\r\n')), boxesIn(NOTE));
  assert.deepEqual(boxesIn(''), []);
  for (const { line, on } of boxesIn(NOTE)) assert.ok(tickIn(NOTE.trim(), NOTE, line, !on).body);
});
test('ticks made since don’t matter, and any other change does', () => {
  const seen = NOTE.trim(),
    since = NOTE.replace('[ ] Cut', '[x] Cut');
  assert.equal(tickIn(seen, since, 3, false).body, since.replace('[x] Solder', '[ ] Solder'));
  for (const other of [
    NOTE.replace('Cut', 'Cut it'),
    `- [ ] First\n${NOTE}`,
    NOTE.replace('- [ ] Cut\n', ''),
    NOTE.replace('[ ] an example', '[x] an example'),
    '',
  ])
    assert.deepEqual(tickIn(seen, other, 2, true), { changed: true });
});
test('only a box in the note’s own text can be ticked', () => {
  const seen = `${NOTE.trim()}\n\n- [ ] from another card`;
  assert.ok(tickIn(seen, NOTE, 9, true).no);
  assert.ok(tickIn(seen, NOTE, 5, true).no);
  assert.ok(tickIn(seen, NOTE, 0, true).no);
  for (const line of [-1, 1.5, '2', NaN, undefined, 1e9]) assert.ok(tickIn(seen, NOTE, line, true).no, String(line));
  assert.equal(tickIn(seen, NOTE, 2, true).body, NOTE.replace('[ ] Cut', '[x] Cut'));
});
test('a picture is one of Hetu’s own files, on the line that was named', () => {
  const at = '/desk/files/0123456789abcdef/bar.png',
    text = `One\n![The bar](${at}#800x600)\n![x](https://example.com/a.png)\n[plan](${at})`;
  assert.deepEqual(pictureOn(text, 1), { name: 'The bar', url: at });
  for (const line of [0, 2, 3, 9, -1, undefined, 'length']) assert.equal(pictureOn(text, line), null, String(line));
});
test('only a press in the card itself counts, not one on the desk or in another card', () => {
  const card = {},
    other = {},
    just = { userActivation: { isActive: true } },
    ago = { userActivation: { isActive: false } };
  assert.equal(pressedIn(card, { activeElement: card }, just), true);
  assert.equal(pressedIn(card, { activeElement: card }, ago), false);
  for (const activeElement of [other, null, undefined]) assert.equal(pressedIn(card, { activeElement }, just), false);
  assert.equal(pressedIn(null, { activeElement: null }, just), false);
});
