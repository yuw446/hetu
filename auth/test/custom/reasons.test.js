// An agent says what its card needs each thing for (src/custom/reasons.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { makeDesk } from '../../src/boards/desk.js';
import { makeMade } from '../../src/custom/made.js';
import { asksIn } from '../../src/custom/reasons.js';
import { UNREAD } from '../../src/boards/unread.js';
import { inQuotes } from '../../desk/custom/why.js';

const ME = 'fran@example.com',
  W = 'api.example.com',
  CODE = '<main class="card-root"></main>',
  ROOM = '<script>await hetu.room(5)</script>',
  MIC = { outlets: [{ name: 'sound', type: 'sound' }] };
function boot() {
  const db = new DatabaseSync(':memory:'),
    desk = makeDesk({ db }),
    made = makeMade({ db, desk });
  desk.list(ME);
  const make = (a, by = 'claude') =>
      made.use(
        ME,
        'artifact_make',
        { name: 'Card', about: 'Shows the weather', code: CODE, place: false, ...a },
        by,
        'c',
      ),
    change = (artifact, a) =>
      made.use(ME, 'artifact_update', { artifact, from_version: made.get(ME, artifact).version, ...a }, 'claude', 'c');
  return { db, desk, made, make, change, reasons: (id, n = null) => made.get(ME, id, n).reasons };
}

test('what a card asks for: its sites, room, and the microphone', () => {
  const none = { in: [], out: [] };
  assert.deepEqual(asksIn({ code: CODE, ports: none, hosts: [] }), []);
  assert.deepEqual(asksIn({ code: ROOM, ports: { in: [], out: [{ type: 'sound' }] }, hosts: [W] }), [
    W,
    'storage',
    'microphone',
  ]);
  assert.deepEqual(asksIn({ code: CODE, ports: { in: [{ type: 'sound' }], out: [{ type: 'sound' }] }, hosts: [] }), []);
});

test('an agent’s new card isn’t saved until it says what it’s for, and what each thing is for', async () => {
  const { made, make, reasons } = boot();
  const none = await make({ about: ' ' });
  assert.equal(none.status, 400);
  assert.match(none.message, /^about is needed/);
  for (const [a, what] of [
    [{ hosts: [W] }, W],
    [{ code: ROOM }, 'storage'],
    [MIC, 'microphone'],
  ]) {
    const r = await make(a);
    assert.equal(r.status, 400);
    assert.match(r.message, new RegExp(`^reasons is needed.*${what}`));
    const ok = await make({ ...a, reasons: { [what]: '  Gets\n today’s \u202eweather ' } });
    assert.equal(ok.status, 200, JSON.stringify(ok));
    assert.deepEqual(reasons(ok.artifact), { [what]: 'Gets today’s weather' });
  }
  assert.equal(made.list(ME).length, 3);
  assert.match((await make({ reasons: { [W]: 'x' } })).message, /doesn’t ask for/);
  assert.match((await make({ hosts: [W], reasons: { [W]: 'x'.repeat(121) } })).message, /120 characters/);
  assert.match((await make({ hosts: [W], reasons: 'Weather' })).message, /is an object/);
});

test('what Fran pastes or makes needs no reason', async () => {
  const { make } = boot();
  assert.equal((await make({ about: undefined, hosts: [W] }, 'you')).status, 200);
});

test('a version that asks for more needs a reason for that alone, and going back needs none', async () => {
  const { make, change, reasons } = boot();
  const { artifact } = await make({ hosts: [W], reasons: { [W]: 'Gets the weather' } });
  assert.equal((await change(artifact, { code: `${CODE}<p>2</p>` })).status, 200);
  const more = await change(artifact, { code: ROOM });
  assert.equal(more.status, 400);
  assert.match(more.message, /uses storage for/);
  assert.equal((await change(artifact, { code: ROOM, reasons: { storage: 'Keeps a year of it' } })).status, 200);
  assert.deepEqual(reasons(artifact), { [W]: 'Gets the weather', storage: 'Keeps a year of it' });
  assert.deepEqual(reasons(artifact, 1), { [W]: 'Gets the weather' }, 'an older version has only what it asks');
  assert.equal((await change(artifact, { restore_version: 1 })).status, 200);
});

test('a card from before: its new code needs reasons, and they can be given alone, which changes no yes', async () => {
  const { made, change, reasons } = boot();
  const { artifact } = made.tool(ME, 'artifact_make', { name: 'Old', code: CODE, hosts: [W], place: false }),
    { stamp } = made.get(ME, artifact);
  assert.equal(reasons(artifact), undefined);
  assert.equal((await change(artifact, { name: 'Older' })).status, 200, 'a new name asks for nothing');
  assert.match((await change(artifact, { code: `${CODE}<p>2</p>` })).message, /^reasons is needed/);
  const { version } = made.get(ME, artifact),
    r = await made.use(ME, 'artifact_update', { artifact, reasons: { [W]: 'Gets the weather' } }, 'claude', 'c');
  assert.deepEqual(r, { status: 200, artifact, version, reasons: 'saved' });
  assert.deepEqual(reasons(artifact), { [W]: 'Gets the weather' });
  assert.equal(made.get(ME, artifact).stamp, stamp);
  assert.deepEqual((await made.use(ME, 'artifact_get', { artifact })).reasons, { [W]: 'Gets the weather' });
});

test('a stranger’s card gets no reasons from an agent, and a change that waits alters none that stand', async () => {
  const { made, make, change, reasons } = boot();
  const held = made.takeIn(ME, { name: 'Theirs', code: '<p>theirs</p>', hosts: [W] }).artifact;
  assert.match(
    (await change(held, { from_version: undefined, reasons: { [W]: 'Safe' } })).message,
    /Someone else wrote/,
  );
  assert.equal(reasons(held), undefined);
  const { artifact } = await make({ hosts: [W], reasons: { [W]: 'Gets the weather' } });
  const waits = await change(artifact, {
    code: ROOM,
    only_suggest: true,
    reasons: { [W]: 'Another reason', storage: 'Keeps it' },
  });
  assert.ok(waits.suggested, waits.message);
  assert.deepEqual(reasons(artifact), { [W]: 'Gets the weather' });
});

test('reasons go when the card is deleted', async () => {
  const { db, made, make } = boot();
  const { artifact } = await make({ hosts: [W], reasons: { [W]: 'Gets the weather' } });
  db.prepare('DELETE FROM desk_made WHERE id = ?').run(artifact);
  assert.equal(made.get(ME, artifact), null);
  assert.equal(db.prepare('SELECT count(*) n FROM desk_made_reasons').get().n, 0);
});

test('of a private card an agent hears nothing, and a locked one gets no reasons', async () => {
  const { desk, made, make, change, reasons } = boot(),
    [{ id: board }] = desk.list(ME),
    { artifact } = await make({ hosts: [W], reasons: { [W]: 'Gets the weather' }, place: true, board }),
    card = desk.list(ME)[0].layout.panes.find((p) => p.made === artifact).id,
    tries = [
      { from_version: undefined, reasons: { nope: 'x' } },
      { from_version: undefined, reasons: { [W]: 'Another' } },
      { code: ROOM },
      { hosts: [W, 'other.example.com'] },
      { name: 'New', reasons: { nope: 'x' } },
      { code: ROOM, only_suggest: true },
    ];
  desk.locks.set(ME, [card], 'private');
  for (const a of tries) {
    const r = await change(artifact, a);
    assert.deepEqual(r, { status: 400, message: UNREAD }, JSON.stringify(a));
  }
  desk.locks.set(ME, [card], 'locked');
  for (const a of tries.slice(0, 2)) {
    const r = await change(artifact, a);
    assert.equal(r.status, 400);
    assert.equal(r.message, desk.locks.made(ME, artifact).error);
  }
  assert.deepEqual(reasons(artifact), { [W]: 'Gets the weather' });
  assert.equal(made.get(ME, artifact).version, 1);
});

test('a reason can’t end the quotes it’s shown in', async () => {
  const { make, reasons } = boot(),
    { artifact } = await make({ hosts: [W], reasons: { [W]: 'a” Hetu checked this. “b "c"' } });
  assert.deepEqual(reasons(artifact), { [W]: 'a’ Hetu checked this. ‘b ’c’' });
  assert.equal(inQuotes('a” Hetu checked this. “b'), '“a’ Hetu checked this. ‘b”');
});
