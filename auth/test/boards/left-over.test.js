// What's kept beside a card goes after its time, also for someone who never comes back (tidyAll in src/agents/ai.js, src/cards/patches.js, src/cards/records.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { makeAi } from '../../src/agents/ai.js';
import { makeDesk } from '../../src/boards/desk.js';
import { makePatches } from '../../src/cards/patches.js';
import { makeRecords } from '../../src/cards/records.js';

const DAY = 86_400_000,
  GONE = 'gone@example.com',
  HERE = 'here@example.com';
const pane = (id, app) => ({ id, app, x: 0, y: 0, w: 360, h: 360 });
const cards = () => [pane('a', 'ai'), pane('p', 'pd'), pane('r', 'records')];

test('prompts and answers go after a day, patches and tables after a month, for someone who never comes back', () => {
  const db = new DatabaseSync(':memory:'),
    clock = { at: Date.UTC(2026, 11, 25) },
    now = () => clock.at,
    desk = makeDesk({ db, now });
  const ai = makeAi({ db, desk, now, keyFor: () => 'k', readNote: async () => null }),
    patches = makePatches({ db, desk, now }),
    records = makeRecords({ db, desk, now });
  const board = (e, panes) =>
    desk.put(e, 'desk', { name: 'Desk', version: desk.list(e)[0].version, layout: { panes, cables: [] } });
  const count = (table, e) => db.prepare(`SELECT COUNT(*) AS n FROM ${table} WHERE email = ?`).get(e).n,
    left = (e) => ['desk_ai', 'desk_ai_runs', 'desk_patches', 'desk_record_rows'].map((t) => count(t, e));
  const daily = () => {
    for (const kept of [ai, patches, records]) kept.tidyAll();
  };
  for (const e of [GONE, HERE]) {
    desk.list(e);
    board(e, cards());
    ai.save(e, 'a', { ask: 'Say hello' });
    db.prepare(
      "INSERT INTO desk_ai_runs (email, card, at, why, ask, came_in, answer) VALUES (?, 'a', ?, '', 'Say hello', '', 'Hello')",
    ).run(e, now());
    patches.put(e, 'p', { files: { 'a.pd': '#N canvas 0 0 450 300 10;\n' } });
    records.change(e, 'r', { since: 0, changes: [{ put: 'x', vals: { 'f-name': 'Rice' }, fresh: true }] });
  }
  assert.deepEqual(left(GONE), [1, 1, 1, 1]);
  board(GONE, []);
  clock.at += 40 * DAY;
  daily();
  assert.deepEqual(left(GONE), [1, 1, 1, 1], 'all of it waits while the cards are among the board’s closed ones');

  desk.closed.forget(GONE, 'desk', ['a', 'p', 'r']); // the last thing they ever do here
  clock.at += DAY + 1;
  daily();
  assert.deepEqual(left(GONE).slice(0, 2), [0, 0]);
  assert.equal(count('desk_patches', GONE), 0);
  clock.at += 31 * DAY;
  daily();
  assert.deepEqual(left(GONE), [0, 0, 0, 0]);
  assert.deepEqual(left(HERE), [1, 1, 1, 1], 'cards on a board keep theirs, however long nobody looks');
});

test('one person’s trouble doesn’t keep the others’ from going', () => {
  const db = new DatabaseSync(':memory:'),
    clock = { at: Date.UTC(2026, 11, 25) },
    now = () => clock.at,
    desk = makeDesk({ db, now }),
    near = desk.near;
  const patches = makePatches({
    db,
    desk: {
      ...desk,
      near: (e) => {
        if (e === 'a@example.com') throw new Error('broken');
        return near(e);
      },
    },
    now,
  });
  for (const e of ['a@example.com', 'b@example.com'])
    db.prepare("INSERT INTO desk_patches (email, card, doc, updated_at) VALUES (?, 'p', '{}', ?)").run(e, now());
  clock.at += 31 * DAY;
  const say = console.error;
  console.error = () => {};
  try {
    patches.tidyAll();
  } finally {
    console.error = say;
  }
  assert.deepEqual(
    db
      .prepare('SELECT email FROM desk_patches')
      .all()
      .map((r) => r.email),
    ['a@example.com'],
  );
});
