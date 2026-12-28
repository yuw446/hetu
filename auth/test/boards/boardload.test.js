import test from 'node:test';
import assert from 'node:assert/strict';
import { WINDOW, LIMITS, heapOf, heavy, loadOf } from '../../desk/boards/boardload.js';
import { megabytes, noticeOf } from '../../desk/boards/load-words.js';

const seconds = (s, n = WINDOW) => Array.from({ length: n }, () => ({ fps: 60, work: 50, memory: 40e6, ...s }));

test('what a card says of its second becomes figures, and nonsense gives none', () => {
  assert.deepEqual(loadOf({ per: 1000, ms: 200, between: 50, canvases: 8e6, heap: 30e6, frames: 30, longest: 12 }), {
    work: 250,
    canvases: 8e6,
    heap: 30e6,
    draw: 200,
    draws: 30,
    longest: 12,
  });
  assert.deepEqual(loadOf({ per: 2000, ms: 200, between: 0, canvases: 0, heap: null }), {
    work: 100,
    canvases: 0,
    heap: null,
    draw: 100,
    draws: 0,
    longest: 0,
  });
  assert.equal(loadOf({ per: 1000, ms: 9e9, between: 0, canvases: 0 }).work, 1000, 'a card has one thread');
  for (const m of [
    null,
    {},
    { per: 0, ms: 1, between: 1, canvases: 1 },
    { per: 1000, ms: '5', between: 1, canvases: 1 },
    { per: 1000, ms: -1, between: 1, canvases: 1 },
    { per: 1000, ms: 1, between: NaN, canvases: 1 },
    { per: 1000, ms: 1, between: 1 },
  ])
    assert.equal(loadOf(m), null);
});

test('memory is one figure for all cards, counted once, and none where the browser doesn’t tell', () => {
  assert.equal(heapOf(null, [null, null]), null);
  assert.equal(heapOf(10e6, [120e6, 121e6, null]), 131e6, 'cards share a process');
  assert.equal(heapOf(131e6, [131e6, 130e6]), 131e6, 'and here the page shares it too');
  assert.equal(heapOf(10e6, []), 10e6);
});

test('a board is heavy for its code, its memory, or few frames, and not for one hitch', () => {
  assert.equal(heavy(seconds({})), '');
  assert.equal(heavy(seconds({ work: LIMITS.work }, WINDOW - 1)), '', 'not looked at long enough');
  assert.equal(heavy(seconds({ work: LIMITS.work })), 'work');
  assert.equal(heavy(seconds({ fps: 20, work: LIMITS.some })), 'work');
  assert.equal(heavy(seconds({ fps: 30 })), '', 'an iPad saving power');
  assert.equal(heavy(seconds({ fps: 12 })), 'slow');
  assert.equal(heavy(seconds({ fps: 1 })), '', 'held back by the browser, out of sight');
  assert.equal(heavy(seconds({ memory: LIMITS.memory })), 'memory');
  assert.equal(heavy([...seconds({}, WINDOW - 2), ...seconds({ fps: 5, work: 1000 }, 2)]), '');
});

test('the notice names the cards that take the most, and says when it doesn’t know', () => {
  const s = { fps: 14, work: 820, memory: 1.2e9 },
    cards = [
      { name: 'Room', work: 610, canvases: 200e6 },
      { name: 'Clock', work: 150, canvases: 0 },
      { name: 'Quiet', work: 2, canvases: 0 },
    ];
  assert.match(
    noticeOf('work', s, cards).join(' '),
    /takes 82% of a processor core here\. Most: Room \(61%\) and Clock \(15%\)\./,
  );
  assert.doesNotMatch(noticeOf('work', s, cards)[1], /Quiet/);
  assert.match(noticeOf('memory', s, cards).join(' '), /at least 1\.2 GB.*Room \(200 MB\)/);
  assert.doesNotMatch(noticeOf('memory', s, [])[1], /told apart/);
  assert.match(noticeOf('slow', s, cards).join(' '), /only 14 times a second.*can’t see/);
  assert.match(noticeOf('work', s, cards, true)[0], /^This board and what runs in the background take 82% of/);
  assert.match(noticeOf('memory', s, cards, true).join(' '), /hold at least 1\.2 GB.*stopping boards/);
  assert.equal(megabytes(999.6e6), '1.0 GB');
  assert.equal(megabytes(12.4e6), '12 MB');
});
