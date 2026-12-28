import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { clean, cordsFor, boardOf, makeMaps } from '../../src/boards/map.js';
import { place, CARD } from '../../src/boards/place.js';
import { makeDesk, migrate } from '../../src/boards/desk.js';
import { refusal } from '../../desk/cords/patch.js';
import { frameOf } from '../../desk/boards/folder.js';

const part = (key, more = {}) => ({ key, name: key.toUpperCase(), says: `About ${key}.`, by: 'source', ...more });
const HERBS = {
  title: 'Wind-cold',
  source: { name: 'A book', at: '1750' },
  groups: [{ key: 'f', name: 'Formulas' }],
  parts: [
    part('sign', { kind: 'sign' }),
    part('gui', { group: 'f', by: 'other' }),
    part('ma', { group: 'f', by: 'ai' }),
  ],
  links: [
    { from: 'gui', to: 'sign', name: 'treats', source: 'line 12', by: 'source', facts: [['dose', '9 g']] },
    { from: 'sign', to: 'gui', name: 'points to' },
    { from: 'gui', to: 'nowhere' },
  ],
};

test('a map of anything becomes a board, with circles in it', () => {
  const map = clean(HERBS),
    { layout, cords } = boardOf(map, 'm0123456789');
  assert.equal(map.links.length, 2);
  assert.deepEqual(map.links[0], {
    from: 'gui',
    to: 'sign',
    name: 'treats',
    by: 'source',
    source: 'line 12',
    facts: [['dose', '9 g']],
    weight: 1,
  });
  assert.deepEqual(
    map.parts.map((p) => p.by),
    ['source', 'other', 'ai'],
  );
  assert.equal(cords, 2);
  const kept = migrate(layout);
  assert.equal(kept.panes.length, 4);
  assert.equal(kept.cables.length, 2);
  assert.deepEqual(
    kept.panes.filter((p) => p.app === 'part').map((p) => [p.part, p.title, p.folder]),
    [
      ['m0123456789-0', 'SIGN', undefined],
      ['m0123456789-1', 'GUI', 'm0123456789-g0'],
      ['m0123456789-2', 'MA', 'm0123456789-g0'],
    ],
  );
});
test('a person can draw such a cord too, also in a circle, but only between parts', () => {
  const { layout } = boardOf(clean({ ...HERBS, links: [HERBS.links[0]] }), 'm0123456789'),
    [sign, gui] = layout.panes.filter((p) => p.app === 'part');
  assert.equal(refusal(layout, { from: sign.id, out: 'uses', to: gui.id, in: 'used' }), '');
  layout.panes.push({ id: 'n', app: 'ai' });
  assert.match(refusal(layout, { from: sign.id, out: 'uses', to: 'n', in: 'text' }), /takes text/);
});
test('what doesn’t fit a map is left out', () => {
  for (const bad of [null, 3, {}, { parts: 'x' }, { parts: [null, 3] }]) assert.deepEqual(clean(bad).parts, []);
  const m = clean({
    groups: Array(20).fill({ key: 'g' }),
    parts: Array.from({ length: 90 }, (_, i) =>
      part(`p${i}`, { url: 'javascript:alert(1)', icon: 'nope', colour: 'red', by: 'me', says: 'x'.repeat(999) }),
    ),
  });
  assert.ok(m.parts.length + m.groups.length <= 40);
  assert.equal(m.parts[0].url, undefined);
  assert.equal(m.parts[0].icon, undefined);
  assert.equal(m.parts[0].colour, 'red');
  assert.equal(m.parts[0].by, 'source');
  assert.ok(m.parts[0].says.length <= 180);
});
test('with too many links, the strongest get cords, and every part has one', () => {
  const parts = Array.from({ length: 12 }, (_, i) => part(`p${i}`)),
    links = parts.flatMap((a, i) =>
      parts.filter((b) => b !== a).map((b, j) => ({ from: a.key, to: b.key, weight: i + j + 1 })),
    );
  const { cords, all } = cordsFor(clean({ parts, links }));
  assert.equal(all, 132);
  assert.ok(cords.length < 30);
  for (const p of parts)
    assert.ok(
      cords.some((c) => c.from === p.key || c.to === p.key),
      p.key,
    );
});

const apart = (a, b) => a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y;
test('cards never lie on each other, sit on the grid, and land the same way each time', () => {
  let seed = 7;
  const rnd = (n) => {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    return seed % n;
  };
  for (let round = 0; round < 40; round++) {
    const n = 1 + rnd(36),
      g = rnd(5),
      groups = Array.from({ length: g }, (_, i) => ({ key: `g${i}` }));
    const parts = Array.from({ length: n }, (_, i) => ({
        key: `k${i}`,
        ...(g && rnd(4) ? { group: `g${rnd(g)}` } : {}),
      })),
      links = Array.from({ length: rnd(80) }, () => ({
        from: `k${rnd(n)}`,
        to: `k${rnd(n)}`,
        weight: 1 + rnd(5),
      })).filter((l) => l.from !== l.to);
    const at = place({ parts, links, groups }),
      boxes = parts.map((p) => ({ key: p.key, ...at.cards.get(p.key), ...CARD }));
    for (const [i, a] of boxes.entries()) {
      assert.ok(a.x % 24 === 0 && a.y % 24 === 0 && Number.isFinite(a.x + a.y), a.key);
      for (const b of boxes.slice(i + 1)) assert.ok(apart(a, b), `${a.key} on ${b.key} in round ${round}`);
    }
    const frames = [...at.frames];
    for (const [i, [, a]] of frames.entries()) for (const [, b] of frames.slice(i + 1)) assert.ok(apart(a, b));
    for (const [key, f] of frames)
      for (const b of boxes)
        assert.equal(
          !apart(f, b),
          parts.find((p) => p.key === b.key).group === key,
          'a frame holds its own cards only',
        );
    assert.deepEqual(at, place({ parts, links, groups }));
  }
});
test('what asks stands above what it asks, and a frame is as the desk draws it', () => {
  const parts = ['a', 'b', 'c', 'd', 'e', 'f'].map((key) => ({ key })),
    at = place({
      parts,
      links: [
        { from: 'c', to: 'a' },
        { from: 'c', to: 'b' },
        { from: 'b', to: 'e' },
      ],
    }).cards;
  assert.ok(at.get('c').y < at.get('a').y && at.get('c').y < at.get('b').y);
  const { layout } = boardOf(clean(HERBS), 'm0123456789'),
    folder = layout.panes.find((p) => p.app === 'folder'),
    f = frameOf(layout, folder.id);
  assert.deepEqual([f.x, f.y], [folder.x, folder.y]);
});
test('maps are kept while a board shows them', () => {
  const db = new DatabaseSync(':memory:'),
    desk = makeDesk({ db }),
    maps = makeMaps({ db, desk }),
    me = 'fran@example.com';
  desk.list(me);
  const first = maps.make(me, HERBS).board.id,
    id = (b) => b.slice(2);
  let second = '';
  for (let i = 0; i < 65; i++) {
    const b = maps.make(me, HERBS).board.id;
    second ||= b;
    desk.remove(me, b);
  }
  assert.equal(maps.get(me, id(first)).status, 200);
  assert.equal(maps.get(me, id(second)).status, 404);
  assert.equal(maps.last(me, 'A book').id, first);
  assert.equal(maps.last(me, 'Another'), null);
});
