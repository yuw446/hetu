// Which versions "Compare versions" starts with, and how it tells two texts apart (desk/cards/compare-rules.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { firstPair, pairUp, stretches, textDiff } from '../../desk/cards/compare-rules.js';

const at = (min) => new Date(Date.UTC(2026, 11, 28, 12, min)).toISOString();

test('saves of one writer close together count as one version, but a draft or a named one always counts', () => {
  const list = stretches([
    { n: 6, by: 'Fran', at: at(50) },
    { n: 5, by: 'Fran', at: at(48) },
    { n: 4, by: 'Claude', at: at(47) },
    { n: 3, by: 'Fran', at: at(20) },
    { n: 2, by: 'Fran', at: at(18), draft: 1 },
    { n: 1, by: 'Fran', at: at(17) },
  ]);
  assert.deepEqual(
    list.filter((v) => !v.minor).map((v) => v.n),
    [6, 4, 3, 2, 1],
  );
  const { from, to } = firstPair(list);
  assert.deepEqual([from.n, to.n], [4, 6]);
});

test('two texts: what went, what came, and a long unchanged stretch folded without losing a letter', () => {
  assert.equal(textDiff('Same.', 'Same.').same, true);
  const long = Array.from({ length: 200 }, (_, i) => `word${i}`).join(' '),
    d = textDiff(`One ${long} end`, `Two ${long} end now`);
  assert.deepEqual([d.added, d.removed], [2, 1]);
  assert.ok(d.runs.some((r) => r.how === 'fold'));
  assert.equal(
    d.runs
      .filter((r) => r.how !== 'gone')
      .map((r) => r.text)
      .join(''),
    `Two ${long} end now`,
  );
  assert.equal(textDiff('', '河图洛书').added, 4);
});

test('parts are paired by name, and one that only one version has is still told of', () => {
  const pairs = pairUp(
    [
      { name: 'Prompt', is: 'text', value: 'a' },
      { name: 'From Note', is: 'text', value: 'x' },
    ],
    [
      { name: 'Prompt', is: 'text', value: 'b' },
      { name: 'Model', is: 'value', value: 'm' },
    ],
  );
  assert.deepEqual(
    pairs.map((p) => [p.name, p.was, p.now]),
    [
      ['Prompt', 'a', 'b'],
      ['Model', undefined, 'm'],
      ['From Note', 'x', undefined],
    ],
  );
});
