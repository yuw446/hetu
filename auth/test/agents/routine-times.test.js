// When a routine is due (src/agents/routine-times.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { OFTEN, isTime, isZone, nextAt } from '../../src/agents/routine-times.js';

const NY = 'America/New_York',
  at = (s) => Date.parse(s),
  next = (often, time, after, tz = NY) => new Date(nextAt({ often, time, tz }, at(after))).toISOString();

test('the next time is later, on the right day where its owner is', () => {
  // Monday, December 28, 2026, 8:05 AM in New York
  const now = '2026-12-28T13:05:00Z';
  assert.equal(next('day', '08:06', now), '2026-12-28T13:06:00.000Z');
  assert.equal(next('day', '08:05', now), '2026-12-29T13:05:00.000Z', 'not the same moment again');
  assert.equal(next('mon', '08:00', now), '2027-01-04T13:00:00.000Z');
  assert.equal(next('sun', '08:00', now), '2027-01-03T13:00:00.000Z');
  assert.equal(next('month', '08:00', now), '2027-01-01T13:00:00.000Z');
  assert.equal(next('month', '08:00', '2027-01-01T13:00:00Z'), '2027-02-01T13:00:00.000Z');
  assert.equal(next('weekdays', '08:00', '2027-01-01T13:00:00Z'), '2027-01-04T13:00:00.000Z', 'Friday to Monday');
  assert.equal(next('day', '00:30', '2026-12-28T04:00:00Z'), '2026-12-28T05:30:00.000Z', 'it’s still Sunday there');
  assert.equal(next('mon', '08:00', '2027-01-03T23:30:00Z', 'Asia/Shanghai'), '2027-01-04T00:00:00.000Z');
});

test('when the clock changes, each day still has one', () => {
  for (const [often, time, from] of [
    ['day', '02:30', '2027-03-12T12:00:00Z'], // skipped on March 14
    ['day', '01:30', '2027-11-05T12:00:00Z'], // twice on November 7
  ]) {
    let t = at(from);
    const days = [];
    for (let i = 0; i < 5; i++) {
      t = nextAt({ often, time, tz: NY }, t);
      days.push(new Intl.DateTimeFormat('en-CA', { timeZone: NY, dateStyle: 'short' }).format(t));
    }
    assert.equal(new Set(days).size, 5, days.join());
  }
  assert.equal(next('day', '02:30', '2027-03-14T06:00:00Z'), '2027-03-14T07:30:00.000Z', 'an hour on, at 3:30');
  assert.equal(next('day', '01:30', '2027-11-07T04:00:00Z'), '2027-11-07T05:30:00.000Z', 'the first of the two');
});

test('only what’s known counts as a time', () => {
  for (const x of ['08:00', '23:59', '00:00']) assert.ok(isTime(x));
  for (const x of ['8:00', '24:00', '08:60', '', null, ['08:00']]) assert.ok(!isTime(x));
  assert.ok(isZone(NY));
  for (const x of ['Mars/Base', '', null, 'x'.repeat(100)]) assert.ok(!isZone(x));
  for (const often of OFTEN) assert.ok(nextAt({ often, time: '08:00', tz: NY }, 0) > 0);
});
