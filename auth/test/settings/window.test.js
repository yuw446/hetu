import { test } from 'node:test';
import assert from 'node:assert/strict';

globalThis.document ??= { documentElement: { hasAttribute: () => false } }; // api.js asks whether this is the open board
const { doing, cardsOf, startWith } = await import('../../desk/settings/keys.js');

test('how a key does: refused or locked comes before working, and one nobody tried doesn’t say it works', () => {
  const k = { service: 'anthropic', works: true, usedAt: null, refusedAt: null };
  assert.deepEqual(doing(k), { text: 'Works' });
  assert.equal(doing({ ...k, service: 'other' }).text, 'Not used yet');
  assert.equal(doing({ ...k, service: 'other', usedAt: 1 }).text, 'Works');
  assert.match(doing({ ...k, usedAt: 1, refusedAt: 2 }).text, /^Refused/);
  assert.equal(doing({ ...k, refusedAt: 2 }).bad, true);
  assert.match(doing({ ...k, works: false }).text, /opened/);
});

test('a key’s cards: each once, the most used first, with those plugged in or allowed, and none that’s gone', () => {
  const on = { a: 'Dinner', b: 'Recipe', c: 'Weather' },
    cardAt = (id) => (on[id] ? { title: on[id], board: 'Kitchen' } : null);
  const k = {
    id: 'key-1',
    use: { cards: { b: { calls: 1, cost: 0.01 }, a: { calls: 2, cost: 0.03 }, gone: { calls: 9, cost: 1 } } },
    cards: [
      { card: 'c', title: 'Old name' },
      { card: 'old', title: 'Closed card' },
    ],
  };
  const all = cardsOf(
    k,
    [
      { key: 'key-1', card: 'a' },
      { key: 'key-1', card: 'c' },
      { key: 'key-2', card: 'b' },
    ],
    cardAt,
  );
  assert.deepEqual(
    all.map((c) => c.title),
    ['Dinner', 'Recipe', 'Closed card', 'Weather'],
  );
  assert.deepEqual(
    all.map((c) => [!!c.plugged, !!c.allowed]),
    [
      [true, false],
      [false, false],
      [false, true],
      [true, true],
    ],
    'a closed card that may still use it shows, so it can be stopped',
  );
});

test('a key a card asks for: a known service by its exact address, and never one that only looks like it', () => {
  assert.deepEqual(
    startWith({ host: 'api.openai.com', how: 'query', field: 'x' }, []),
    { which: 'openai', old: null },
    'how it’s sent is Hetu’s to know',
  );
  for (const host of ['api.openai.com.example.net', 'api-openai.com', 'openai.com']) {
    const s = startWith({ host, how: 'bearer' }, []);
    assert.equal(s.which, 'other');
    assert.equal(s.host, host);
  }
  assert.deepEqual(startWith({ host: 'api.weather.example', how: 'query', field: 'appid' }, []), {
    which: 'other',
    old: null,
    name: 'weather.example',
    host: 'api.weather.example',
    how: 'query',
    field: 'appid',
  });
  assert.equal(startWith({ host: 'api.weather.example', how: 'cookie' }, []).how, '');
  const long = startWith({ host: `api.openai.com.${'a'.repeat(60)}.example.net` }, []).name;
  assert.ok(
    long.endsWith('.example.net') && !long.includes('openai') && long.length <= 60,
    'a long address keeps its end, which says whose it is',
  );
  assert.equal(
    startWith({ host: 'api.github.com' }, [{ id: 'k', service: 'github', name: 'GitHub', host: 'api.github.com' }])
      .which,
    'other',
    'the Repo card’s token isn’t replaced',
  );
});

test('a key a card asks for never takes the place of another address’s key', () => {
  const keys = [{ id: 'a', service: 'other', name: 'Weather.example', host: 'www.weather.example' }];
  assert.notEqual(startWith({ host: 'api.weather.example' }, keys).name.toLowerCase(), 'weather.example');
  const long = `${'a'.repeat(60)}.${'b'.repeat(60)}`,
    one = startWith({ host: `${long}.example` }, []),
    two = startWith({ host: `${long}.test` }, [{ id: 'b', service: 'other', name: one.name, host: one.host }]);
  assert.ok(two.name.length <= 60);
  assert.notEqual(two.name, one.name);
  assert.equal(
    startWith({ host: 'www.weather.example' }, keys).old.id,
    'a',
    'one that’s there for the same address is replaced',
  );
  assert.deepEqual(
    startWith({ service: 'anthropic' }, [
      { id: 'c', service: 'anthropic', name: 'Anthropic (Claude)', host: 'api.anthropic.com' },
    ]).old.id,
    'c',
  );
});
