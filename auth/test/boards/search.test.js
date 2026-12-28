import test from 'node:test';
import assert from 'node:assert/strict';
import { find, inOrder, prompts } from '../../desk/boards/search.js';

const cards = [
  ['note', 'Note', 'Markdown, every version kept'],
  ['ai', 'Claude', 'Works on what you plug in'],
  ['chain', 'Chain', 'A whole chain in one card'],
  ['spot', 'Look for', 'An object in live video'],
  ['camera', 'Webcam'],
  ['media', 'Image or video'],
  ['mic', 'Mic', 'How loud it is'],
  ['made:abcdef1', 'Café timer', 'Counts down'],
  ['timer', 'Timer', 'Starts one on a schedule'],
  ['app:garden', 'Thought garden', 'garden.home.test'],
].map(([key, name, about]) => ({ key, name, about }));
const first = (q) => find(cards, q)[0]?.key;

test('a card is found by its name, by other words, and by what it is for', () => {
  assert.equal(first('web'), 'camera');
  assert.equal(first('camera'), 'camera');
  assert.equal(first('AI'), 'ai', 'not Chain, which only has the letters');
  assert.equal(first('semantic'), 'ai');
  assert.equal(first('garden'), 'app:garden');
  assert.equal(first('schedule'), 'timer');
  assert.equal(first('笔记'), 'note');
  assert.equal(first('timer'), 'timer', 'the name itself before a longer one');
  assert.equal(first('cafe'), 'made:abcdef1', 'without the accent');
});

test('every word typed has to fit, and nothing fits nonsense', () => {
  assert.deepEqual(
    find(cards, 'live video').map((k) => k.key),
    ['spot'],
  );
  assert.deepEqual(find(cards, 'zzz'), []);
  assert.equal(find(cards, '  ').length, cards.length);
});

test('a typo is looked past, but only when nothing fits as typed', () => {
  for (const [typed, key] of [
    ['wbcam', 'camera'],
    ['webcma', 'camera'],
    ['ntoe', 'note'],
    ['tiemr', 'timer'],
    ['sematnic', 'ai'],
    ['semntic', 'ai'],
    ['micorphone', 'mic'],
    ['imge or vidoe', 'media'],
    ['mci', 'mic'],
    ['garedn', 'app:garden'],
    ['schedle', 'timer'],
  ])
    assert.equal(first(typed), key, typed);
  assert.equal(first('semnt'), 'ai', 'while it is still being typed');
  assert.deepEqual(
    find(cards, 'timer').map((k) => k.key),
    ['timer', 'made:abcdef1'],
  );
});

test('short, Chinese and other words are not bent to fit a card', () => {
  for (const typed of [
    'cat',
    'xy',
    'mix',
    '笔者',
    '记',
    'banana',
    'weather',
    'translate',
    'summarize this note',
    'write me a haiku about rain',
  ])
    assert.deepEqual(
      find(cards, typed).map((k) => k.key),
      [],
      typed,
    );
});

test('a few words can be a prompt, one odd word cannot', () => {
  assert.ok(prompts('write a haiku', false));
  assert.ok(prompts('把这段翻译成英文', false));
  assert.ok(!prompts('zzz', false));
  assert.ok(!prompts('天气', false));
  assert.ok(!prompts('live video', true), 'a card fits it');
  assert.ok(prompts('look for live video', true), 'it could be either');
});

test('before typing: made lately, then the quick menu, then the rest, each once', () => {
  assert.deepEqual(
    inOrder(cards, ['timer', 'gone'], ['note', 'timer', 'ai'])
      .map((k) => k.key)
      .slice(0, 4),
    ['timer', 'note', 'ai', 'chain'],
  );
  assert.equal(inOrder(cards, ['timer'], ['note']).length, cards.length);
});
