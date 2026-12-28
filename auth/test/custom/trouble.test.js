import { test } from 'node:test';
import assert from 'node:assert/strict';
import { noted, reportText } from '../../desk/custom/trouble.js';

const thrown = (error, stack) => Object.assign(error, { stack });

test('what is reported: the kind of error and where, never its words', () => {
  const words = 'dear diary',
    e = thrown(
      new SyntaxError(`Unexpected token 'd', "${words}" is not valid JSON`),
      `SyntaxError: "${words}" is not valid JSON\n    at JSON.parse (<anonymous>)\n    at show (https://hetu.home.test/desk/v/0123456789ab/notes.js:12:7)\n    at https://hetu.home.test/desk/v/0123456789ab/desk.js:40:3`,
    );
  const n = noted(e),
    text = reportText(n, 'the Notes card');
  assert.equal(text, 'Hetu noted: SyntaxError in the Notes card, at notes.js:12, desk.js:40 (version 0123456789ab).');
  assert.ok(!text.includes(words));
  assert.equal(
    noted(Object.assign(new Error('x'), { name: 'my secret key' })).name,
    'Error',
    'a name with words in it isn’t one',
  );
});
test('Safari’s and Firefox’s stacks are read too, and other people’s code isn’t ours', () => {
  assert.deepEqual(
    noted(
      thrown(
        new Error('x'),
        'start@https://hetu.home.test/desk/listen.js:9:1\n@https://hetu.home.test/desk/listen.js:9:1',
      ),
    ).places,
    ['listen.js:9'],
  );
  assert.deepEqual(noted(thrown(new Error('x'), 'at a (chrome-extension://abc/content.js:1:1)')).places, []);
  assert.deepEqual(noted(undefined, 'https://hetu.home.test/desk/video.js:7').places, ['video.js:7']);
  for (const odd of [null, 'text', { stack: 5 }, 7]) assert.deepEqual(noted(odd).places, []);
});
test('no connection is told apart from a fault', () => {
  for (const words of ['Failed to fetch', 'Load failed', 'NetworkError when attempting to fetch resource.'])
    assert.ok(noted(new TypeError(words)).lost, words);
  assert.ok(!noted(new TypeError('x is not a function')).lost);
});
