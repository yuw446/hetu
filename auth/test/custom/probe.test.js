import test from 'node:test';
import assert from 'node:assert/strict';
import { frameFigures, keptOf, makeProbe, sizeOf, wordsOf } from '../../desk/custom/probe.js';

test('frames become figures, and a card that says nonsense gives none', () => {
  assert.deepEqual(frameFigures({ per: 1000, frames: 60, ms: 240, longest: 9 }), { work: 4, frames: 60, longest: 9 });
  assert.deepEqual(frameFigures({ per: 1000, frames: 0, ms: 0, longest: 0 }), { work: 0, frames: 0, longest: 0 });
  for (const m of [
    null,
    {},
    { per: 0, frames: 1, ms: 1, longest: 1 },
    { per: 1000, frames: 'x', ms: 1, longest: 1 },
    { per: 1000, frames: 1, ms: -1, longest: 1 },
    { per: 1000, frames: Infinity, ms: 1, longest: 1 },
  ])
    assert.equal(frameFigures(m), null);
});

test('what a card keeps is told by name and size, never by what is in it', () => {
  const told = keptOf({
    'hetu:kept': { value: { city: 'SECRET' }, local: { token: 'SECRET' }, claude: { notes: 'SECRET' } },
  });
  assert.deepEqual(
    told.rows.map((r) => [r.name, r.how]),
    [
      ['Its own', 'hetu.save'],
      ['token', 'localStorage'],
      ['notes', 'window.storage'],
    ],
  );
  assert.equal(told.rows[1].size, 6);
  assert.ok(!JSON.stringify(told).includes('SECRET'));
  assert.deepEqual(keptOf(null), { total: 0, rows: [] });
  assert.equal(keptOf({ a: 1 }).rows.length, 1);
});

test('a request is counted by site, without its path, headers, body or answer', () => {
  let at = 0;
  const p = makeProbe({ now: () => at });
  p.start('a');
  const done = p.asked('a', 'api.example.com', {
    path: '/v1?key=SECRET',
    headers: { authorization: 'SECRET' },
    body: 'SECRET',
  });
  assert.equal(p.of('a').sites[0].last, null);
  at = 40;
  done({ status: 200, body: 'SECRET answer' });
  p.asked('a', 'api.example.com', { path: '/' })({ status: 429, body: '' });
  p.asked('a', 'api.example.com', { path: '/' })({ error: 'It didn’t answer.' });
  const { sites, log } = p.of('a');
  assert.equal(sites.length, 1);
  assert.equal(sites[0].n, 3);
  assert.equal(sites[0].got, 13);
  assert.equal(sites[0].last, 'no');
  assert.deepEqual(
    log.filter((l) => l.is === 'request').map((l) => l.text),
    ['api.example.com answered 429', 'api.example.com: It didn’t answer.'],
  );
  assert.ok(!JSON.stringify(p.of('a')).includes('SECRET'));
});

test('cords are counted both ways, start again with the card, and are kept apart from other cards', () => {
  const p = makeProbe(),
    sent = [],
    port = p.tap('a', { postMessage: (m) => sent.push(m), close() {} });
  p.start('a');
  port.postMessage({ in: 'x', number: 3 });
  port.postMessage({ in: 'x', number: 4 });
  port.postMessage({ rest: true });
  p.heard('a', { out: 'y', value: 'hello' });
  p.heard('a', { save: 1 });
  assert.deepEqual(
    p.of('a').ports.map((x) => [x.way, x.name, x.n, x.value]),
    [
      ['in', 'x', 2, 4],
      ['out', 'y', 1, 'hello'],
    ],
  );
  assert.equal(sent.length, 3);
  assert.deepEqual(p.of('b').ports, []);
  for (let i = 0; i < 200; i++) p.heard('a', { out: `o${i}`, value: i });
  assert.equal(p.of('a').ports.length, 64);
  p.start('a');
  assert.deepEqual(p.of('a').ports, []);
});

test('the log joins repeats and stays short', () => {
  const p = makeProbe();
  p.start('a');
  p.problem('a', 'no');
  p.problem('a', 'no');
  assert.deepEqual(
    p.of('a').log.map((l) => [l.is, l.n]),
    [
      ['start', 1],
      ['problem', 2],
    ],
  );
  for (let i = 0; i < 200; i++) p.problem('a', `p${i} ${'x'.repeat(1000)}`);
  const { log } = p.of('a');
  assert.equal(log.length, 60);
  assert.ok(log.at(-1).text.length <= 301);
});

test('values and sizes in words', () => {
  assert.equal(wordsOf('trigger'), 'a trigger');
  assert.equal(wordsOf('pictures', 2), '2 pictures');
  assert.equal(wordsOf('number', 0.123456), '0.123');
  assert.ok(wordsOf('text', 'a'.repeat(500)).length <= 81);
  assert.equal(wordsOf('value', { a: 1 }), '{"a":1}');
  assert.equal(sizeOf(12), '12 B');
  assert.equal(sizeOf(1500), '1.5 KB');
  assert.equal(sizeOf(2_500_000), '2.5 MB');
});
