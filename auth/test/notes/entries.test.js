import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dateOf, entriesOf, isDated, splitAt } from '../../desk/notes/entries.js';
import { makeLocal } from '../../desk/boards/local.js';

/** A note's blocks from lines: "## x" is a heading. */
const blocks = (...lines) =>
  lines.map((l) => {
    const m = /^(#+) (.*)$/.exec(l);
    return { level: m ? m[1].length : 0, text: m ? m[2] : l };
  });
const shown = (b, newest) =>
  entriesOf(b)
    .order(newest)
    .flatMap(({ from, to }) => b.slice(from, to).map((x) => x.text));

test('a heading that starts with a date, however it’s written', () => {
  const is = (text, year, month, day) => assert.deepEqual(dateOf(text), { year, month, day }, text);
  is('December 24, evening: one plane', 0, 12, 24);
  is('December 20 to 22: parts', 0, 12, 20);
  is('Dec 24, 2026', 2026, 12, 24);
  is('Sept. 3rd', 0, 9, 3);
  is('24 December 2026', 2026, 12, 24);
  is('2026-12-24 Shell', 2026, 12, 24);
  is('Thursday, December 24', 0, 12, 24);
  is('2026年12月24日 晚上', 2026, 12, 24);
  is('12月4日', 0, 12, 4);
  for (const t of [
    'Still open',
    'The turns so far',
    'December 2026',
    'May I ask',
    'Marching 12 people',
    '3.14 is pi',
    'Version 2026',
    'On December 24',
    '12月',
  ])
    assert.equal(dateOf(t), null, t);
  assert.equal(
    'December 24, evening: a printed shell'.slice(splitAt('December 24, evening: a printed shell')),
    'a printed shell',
  );
  assert.equal(splitAt('December 24 at 5:06 PM'), 0);
  assert.equal(splitAt('2026-12-24'), 0);
  assert.equal(splitAt('Notes: December 24'), 0);
});

test('entries turn round, and everything else keeps its place', () => {
  const b = blocks(
    'intro',
    '## The turns so far',
    'table',
    '## September 27: seed',
    'a',
    '### Aside',
    'a2',
    '## December 24, morning',
    'b',
    '## December 24, evening',
    'c',
    '## Dropped',
    'd',
    '## Still open',
    'e',
  );
  const found = entriesOf(b);
  assert.equal(found.count, 3);
  assert.equal(found.newest, false);
  assert.deepEqual(
    shown(b, false),
    b.map((x) => x.text),
  );
  assert.deepEqual(shown(b, true), [
    'intro',
    'The turns so far',
    'table',
    'December 24, evening',
    'c',
    'December 24, morning',
    'b',
    'September 27: seed',
    'a',
    'Aside',
    'a2',
    'Dropped',
    'd',
    'Still open',
    'e',
  ]);
});

test('a heading between entries stays between them, and entries stay under their year', () => {
  assert.deepEqual(shown(blocks('## Dec 1', '## Dec 2', '## Ideas', 'x', '## Dec 3'), true), [
    'Dec 3',
    'Dec 2',
    'Ideas',
    'x',
    'Dec 1',
  ]);
  assert.deepEqual(shown(blocks('# 2025', '## May 1', '## May 2', '# 2026', '## May 3', '## May 4'), true), [
    '2025',
    'May 2',
    'May 1',
    '2026',
    'May 4',
    'May 3',
  ]);
});

test('one written with the newest on top is known as that, over a new year too', () => {
  const b = blocks('## January 3', 'c', '## December 30', 'b', '## December 28', 'a');
  assert.equal(entriesOf(b).newest, true);
  assert.deepEqual(
    shown(b, true),
    b.map((x) => x.text),
  );
  assert.deepEqual(shown(b, false), ['December 28', 'a', 'December 30', 'b', 'January 3', 'c']);
  assert.equal(entriesOf(blocks('## 2025-12-30', '## 2026-01-02')).newest, false);
});

test('other notes have none', () => {
  assert.equal(entriesOf(blocks('## December 24', 'x', '## Plan', 'y')), null);
  assert.equal(entriesOf([]), null);
  assert.equal(isDated('text\n\n## Dec 1\na\n\n## Dec 2\nb'), true);
  assert.equal(isDated('- Dec 1\n- Dec 2'), false);
});

test('the open board keeps the choice with the note, without a new version', async () => {
  const kept = {},
    storage = {
      getItem: (k) => kept[k] ?? null,
      setItem: (k, v) => {
        kept[k] = v;
      },
    },
    local = makeLocal({ storage });
  const ask = async (path, method = 'GET', body) =>
    (await local(path, { method, body: body && JSON.stringify(body) })).json();
  const { note } = await ask('/desk/api/notes', 'POST', { title: 'Journal', body: '## Dec 1\n\n## Dec 2' });
  const r = await ask(`/desk/api/notes/${note.id}/entries`, 'PUT', { newest: true });
  assert.deepEqual([r.note.entries, r.note.version, r.note.body], ['newest', note.version, note.body]);
  await ask(`/desk/api/notes/${note.id}`, 'PUT', { title: 'Journal', body: 'x', tags: [], version: note.version });
  assert.equal((await ask(`/desk/api/notes/${note.id}`)).note.entries, 'newest');
});
