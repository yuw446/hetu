// The words beside a website's visits (desk/cards/visits.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { besides, dayName } from '../../desk/cards/visits.js';

test('a day by its name, wherever the browser is, and what’s left out of the visits', () => {
  const now = new Date('2027-01-05T12:00:00Z');
  assert.equal(dayName('2027-01-01', now), 'Jan 1');
  assert.equal(dayName('2026-12-28', now), 'Dec 28, 2026');
  assert.equal(besides({ signed: 0, other: 0 }), '');
  assert.equal(besides({ signed: 1200, other: 0 }), '1,200 signed in to Hetu');
  assert.equal(besides({ signed: 2, other: 5 }), '2 signed in to Hetu, 5 by bots');
});
