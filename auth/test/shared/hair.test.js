import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { hairAt, READS, MAX_SCALE } from '../../desk/boards/camera.js';
import { deskText } from '../source.js';

const DESK = new URL('../../desk/', import.meta.url),
  read = deskText;
/** As browsers draw a border: cut down to whole pixels of the screen, and only then made smaller. */
const drawn = (scale, dots) => Math.floor(hairAt(scale, dots) * dots) * scale;

test('a thin line in a card takes about a whole pixel or more at every zoom, and doesn’t get heavy', () => {
  for (const dots of [1, 1.25, 1.5, 2, 3])
    for (let s = READS; s <= MAX_SCALE; s += 0.001) {
      const px = drawn(s, dots),
        least = Math.max(1, 0.75 * dots);
      assert.ok(px >= least * 0.85 || hairAt(s, dots) === 1, `${px} pixels at ${s} on ${dots}`);
      assert.ok(px >= 0.85, `${px} pixels at ${s} on ${dots}`);
      assert.ok(hairAt(s, dots) === 1 || px <= least + 1, `${px} pixels at ${s} on ${dots}`);
    }
});
test('close up it’s 1px, and it changes only a few times on the way out', () => {
  for (const dots of [1, 2, 3]) {
    for (const s of [1, 1.03, MAX_SCALE]) assert.equal(hairAt(s, dots), 1);
    assert.ok(new Set(Array.from({ length: 600 }, (_, i) => hairAt(READS + i / 1000, dots))).size <= 4);
  }
  assert.equal(hairAt(0.05, 2), hairAt(READS, 2)); // on the way to the shapes, which have lines of their own
});
test('every thin line uses it: only a card’s own edge is 1px, with a wider one over it (--line)', () => {
  const literal = `${read('desk.css')}${read('guide/card.css')}`
    .split('\n')
    .filter((l) => /\b1px (?:solid|dashed|dotted)\b/.test(l));
  assert.equal(literal.length, 1);
  assert.match(literal[0], /^  border: 1px solid color-mix\(in oklab, var\(--accent\) 55%/);
  for (const f of fs.readdirSync(new URL('guide/examples/', DESK)))
    assert.doesNotMatch(read(`guide/examples/${f}`), /\b1px solid\b/, f);
});
test('a custom card’s page is told it, with its colours', () => {
  assert.match(read('made.js'), /hair: hair\(\)/);
  assert.match(read('made-frame.js'), /\['--hair', data\.hair\]/);
});
