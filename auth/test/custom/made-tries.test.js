// Tries and saved versions of a card (src/custom/made-tries.js), and what the desk makes of them (desk/agents/tries.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { goesFor } from '../../src/custom/made-tries.js';
import { folded, foldLine, named, suggestion } from '../../desk/agents/tries.js';
import { boot, E } from '../agents/agent-boot.js';

const range = (from, to, saved) => Array.from({ length: to - from + 1 }, (_, i) => ({ n: from + i, saved }));
const ns = (from, to) => range(from, to).map((r) => r.n);

test('tries never push out a saved version, and the oldest tries go first', () => {
  assert.deepEqual(goesFor(range(1, 49, 1), 1, 50), []);
  assert.deepEqual(goesFor(range(1, 50, 1), 1, 50), [1], 'a saved one goes for a newer saved one, as before');
  assert.deepEqual(goesFor(range(1, 50, 1), 0, 50), [], 'and not for a try');
  assert.deepEqual(goesFor([...range(1, 50, 1), ...range(51, 60, 0)], 0, 50), [51]);
  assert.deepEqual(goesFor([...range(1, 5, 1), ...range(6, 50, 0)], 0, 50), [6]);
  assert.deepEqual(goesFor([...range(1, 5, 0), ...range(6, 50, 1)], 1, 50), [], 'the last ten tries stay');
  assert.deepEqual(goesFor([...range(1, 1, 1), ...range(2, 400, 0)], 0, 50), ns(2, 352));
});

const up = (b, code, more = {}) =>
  b.site.made.tool(E, 'artifact_update', {
    artifact: b.art,
    from_version: b.site.made.get(E, b.art).version,
    code,
    ...more,
  });
const kept = (b) => b.site.made.versionsOf(E, b.art).map((v) => (v.try ? -v.n : v.n));
const save = (b, body) => b.api(`/desk/api/made/${b.art}/keep`, 'POST', body);

test('an agent’s versions are tries until they’re saved as one, and its note is the one of all of them', async (t) => {
  const b = await boot(t);
  for (const code of ['two', 'three', 'four']) assert.equal((await up(b, code)).status, 200);
  assert.deepEqual(kept(b), [1, -2, -3, -4]);
  const talks = () => b.api('/desk/api/talks');
  assert.deepEqual(
    (await talks()).tries[b.art].open.map((x) => x.n),
    [2, 3, 4],
  );
  assert.match((await save(b, { version: 3, what: 'Four' })).error, /changed again/);
  assert.match((await save(b, { version: 4, what: ' ' })).error, /what’s different/);
  const before = (await talks()).rev;
  assert.deepEqual(await save(b, { version: 4, kind: 'new', what: 'It counts to four', suggested: true }), {
    version: 4,
    from: 2,
  });
  assert.deepEqual(kept(b), [1, -2, -3, 4]);
  const now = await talks();
  assert.notEqual(now.rev, before);
  assert.deepEqual(now.tries[b.art], { open: [], past: [2, 3] });
  const { id: _, at: __, ...note } = now.story[b.art].kept.at(-1);
  assert.deepEqual(note, { what: 'It counts to four', kind: 'new', version: 4, whole: 2, by: 'ai' });
  assert.match((await save(b, { version: 4, what: 'Again' })).error, /saved already/);
  assert.equal(b.site.made.get(E, b.art).code, 'four', 'saving changes no code');
});

test('going back keeps the mark of what it goes back to', async (t) => {
  const b = await boot(t);
  await up(b, 'two');
  await up(b, 'three');
  const back = (to, version) => b.api(`/desk/api/made/${b.art}/revert`, 'POST', { to, version });
  await back(2, 3);
  assert.deepEqual(kept(b), [1, -2, -3, -4], 'to a try: still a try');
  await back(1, 4);
  assert.deepEqual(kept(b), [1, -2, -3, -4, 5], 'to a saved version: there’s nothing to save');
});

test('what goes is signed as gone, and the history still checks out', async (t) => {
  const b = await boot(t);
  for (let i = 2; i <= 70; i++) await up(b, `code ${i}`);
  const have = kept(b).map(Math.abs);
  assert.equal(have.length, 50);
  assert.equal(have[0], 1, 'the first version is saved, so it stays');
  assert.equal(have[1], 22);
  const { tries, oldest } = await b.api('/desk/api/talks');
  assert.deepEqual([tries[b.art].kept, oldest], [have, {}], 'the desk hears which are gone');
  assert.equal(b.site.made.get(E, b.art, 5), null);
});

test('an agent that goes back and forth between saved versions pushes out none of them', async (t) => {
  const b = await boot(t);
  for (let i = 2; i <= 9; i++) {
    await up(b, `code ${i}`);
    assert.equal((await save(b, { version: i, what: `Code ${i}` })).version, i);
  }
  for (let i = 0; i < 120; i++) assert.equal((await up(b, `code ${i % 2 ? 8 : 9}`)).status, 200);
  const have = kept(b);
  assert.deepEqual(have.slice(0, 9), ns(1, 9), 'all that was saved is there');
  assert.equal(have.length, 50);
  assert.ok(
    have.every((n) => n > 0),
    'the same code shows as saved, so there’s nothing to save',
  );
});

test('versions from before there were tries are saved', () => {
  const db = new DatabaseSync(':memory:');
  db.exec(
    "CREATE TABLE desk_made_versions (email TEXT, id TEXT, n INTEGER, code TEXT, ports TEXT, hosts TEXT, at INTEGER, by TEXT); INSERT INTO desk_made_versions VALUES ('e', 'a', 1, '', '', '', 0, 'claude')",
  );
  return import('../../src/custom/made-tries.js').then(({ makeTries, markTries }) => {
    markTries(db);
    makeTries({ db, who: (e) => e, most: () => 50, owner: () => true });
    assert.equal(db.prepare('SELECT saved FROM desk_made_versions').get().saved, 1);
  });
});

test('the note it suggests: what the agent said of all of them, or the first that isn’t a fix', () => {
  const x = (version, kind, what, soFar) => ({
      version,
      kind,
      what,
      by: 'ai',
      at: version,
      ...(soFar ? { soFar } : {}),
    }),
    open = [{ n: 2 }, { n: 3 }, { n: 4 }];
  const all = [
    x(1, 'new', 'A page'),
    x(2, 'fix', 'It opens'),
    x(3, 'new', 'A brush'),
    x(4, 'fix', 'The brush stays inside'),
  ];
  assert.deepEqual(suggestion(open, all), { kind: 'new', what: 'A brush' });
  assert.deepEqual(suggestion(open, [...all, x(4, 'fix', 'Undo', 'A brush in dots')]), {
    kind: 'new',
    what: 'A brush in dots',
  });
  assert.deepEqual(suggestion([{ n: 2 }], all), { kind: 'fix', what: 'It opens' });
  assert.deepEqual(suggestion([{ n: 9 }], all), { kind: '', what: '' });
});

test('tries fold under the version they led to, in the Story and in its window', () => {
  const x = (id, version, more) => ({ id, version, by: 'ai', kind: 'fix', what: id, at: version, ...more }),
    said = { id: 'mine', version: 3, by: 'you', what: 'mine', at: 3 };
  const got = folded([x('a', 1), x('b', 2), x('c', 3), said, x('d', 4), x('w', 4, { whole: 2 }), x('e', 5)], {
    open: [{ n: 5 }],
    past: [2, 3],
  });
  assert.deepEqual(
    got.entries.map((r) => [r.x.id, r.tries.map((y) => y.id)]),
    [
      ['a', []],
      ['mine', []],
      ['w', ['b', 'c', 'd']],
    ],
  );
  assert.deepEqual(
    got.open.map((y) => y.id),
    ['e'],
  );
  // The newest first there, as the window has it.
  const v = (n, more) => ({ n, version: { n, ...more } });
  const line = foldLine([v(5, { try: true }), v(4), v(3, { try: true }), v(2, { try: true }), v(1)]);
  assert.deepEqual(
    line.map((r) => [r.head?.n ?? 0, r.tries.map((y) => y.n)]),
    [
      [0, [5]],
      [4, [3, 2]],
      [1, []],
    ],
  );
});

test('folded tries say which versions they are', () => {
  assert.equal(named([8, 6, 7], 'earlier '), '3 earlier tries, versions 6 to 8');
  assert.equal(named([4, 3], 'earlier '), '2 earlier tries, versions 3 and 4');
  assert.equal(named([2], 'earlier '), '1 earlier try, version 2');
  assert.equal(named([2]), '1 try, version 2');
  assert.equal(named([2, 5, 6, 7]), '4 tries, versions 2 and 5 to 7');
  assert.equal(named([1, 3, 5, 7], 'earlier '), '4 earlier tries', 'too scattered to name');
  assert.equal(named([0, 0]), '2 tries', 'their numbers aren’t known');
});
