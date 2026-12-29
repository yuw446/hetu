// How a changed passage of a note reads in a Work chat (desk/agents/note-offer.js): what stays, what goes and what comes, word by word.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { changeIn } from '../../desk/agents/words-changed.js';

const said = (was, now) =>
  changeIn(was, now)
    .map((x) => ({ same: x.text, was: `[-${x.text}-]`, now: `[+${x.text}+]` })[x.is])
    .join('');
test('whole words change, and the rest of the line stays', () => {
  assert.equal(said('Water, five bottles', 'Water, six bottles'), 'Water, [-five-][+six+] bottles');
  assert.equal(said('The 9:40 train', 'The 10:10 train'), 'The [-9:40-][+10:10+] train');
  assert.equal(said('买五瓶水', '买五瓶水。'), '买五瓶水[+。+]');
});
test('little words between changes go with them, and when little stays it’s one text and then the other', () => {
  assert.equal(
    said('We leave at nine or ten today', 'We leave by six or two today'),
    'We leave [-at nine or ten-][+by six or two+] today',
  );
  assert.equal(said('One thing here', 'Quite other words'), '[-One thing here-][+Quite other words+]');
});
test('nothing is left out, whatever the texts are', () => {
  for (const [was, now] of [
    ['a b c d e f', 'a x c y e z'],
    ['', 'New'],
    ['One\nTwo\nThree', 'One\nThree\nFour'],
    ['x '.repeat(700), 'y'],
  ]) {
    const all = changeIn(was, now),
      of = (but) =>
        all
          .filter((x) => x.is !== but)
          .map((x) => x.text)
          .join('');
    assert.deepEqual([of('now'), of('was')], [was, now]);
  }
});
