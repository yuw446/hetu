// The story of a custom card going on into the one whose place it took (src/custom/lineage.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { makeDesk } from '../../src/boards/desk.js';
import { makeMade } from '../../src/custom/made.js';

const E = 'fran@example.com';
function boot(more = {}) {
  const db = new DatabaseSync(':memory:');
  let at = 1_000_000;
  const now = () => (at += 1000),
    desk = makeDesk({ db, now }),
    made = makeMade({ db, desk, now, ...more }),
    tool = (name, args) => made.tool(E, name, args),
    ok = (r) => {
      assert.equal(r.status, 200, r.message);
      return r;
    },
    make = (name, ...codes) => {
      const a = ok(tool('artifact_make', { name, code: codes[0] }));
      codes
        .slice(1)
        .forEach((code, i) => ok(tool('artifact_update', { artifact: a.artifact, code, from_version: i + 1 })));
      return a;
    },
    join = (a, b, more = {}) => tool('card_history', { artifact: a.artifact, before: b.artifact, ...more }),
    story = (a, notes = () => []) => {
      const versions = made.versionsOf(E, a.artifact);
      return { versions, before: made.before(E, a.artifact, versions, notes) };
    },
    names = (a) => story(a).before.map((x) => x.name);
  return { db, desk, made, tool, ok, make, join, story, names };
}

test('a swap joins the two stories, and swapping back takes them apart', () => {
  const b = boot(),
    old = b.make('Old', '<p>1</p>', '<p>2</p>'),
    next = b.make('Next', '<p>3</p>');
  const signed = b.db.prepare('SELECT * FROM desk_made_versions ORDER BY id, n').all();
  b.ok(b.tool('board_swap_card', { card: old.card, artifact: next.artifact, different: true }));
  const [x] = b.story(next).before;
  assert.deepEqual([x.id, x.name, x.versions.map((v) => v.n)], [old.artifact, 'Old', [1, 2]]);
  assert.deepEqual(b.db.prepare('SELECT * FROM desk_made_versions ORDER BY id, n').all(), signed, 'no version moved');
  // What's done to the older card after is its own.
  b.ok(b.tool('artifact_update', { artifact: old.artifact, code: '<p>4</p>', from_version: 2 }));
  assert.equal(b.story(next).before[0].versions.length, 2);
  b.ok(b.tool('board_swap_card', { card: old.card, artifact: old.artifact, different: true }));
  assert.deepEqual([b.names(next), b.names(old)], [[], []]);
});

test('several copies become one: each is there once, and one with nothing of its own is one line', () => {
  const b = boot(),
    next = b.make('Next', '<p>1</p>', '<p>2</p>'),
    copy = b.make('Copy', '<p>1</p>\n'),
    other = b.make('Other', '<p>1</p>', '<p>x</p>');
  b.ok(b.join(next, copy));
  b.ok(b.join(next, other));
  b.ok(b.join(next, other));
  const got = b.story(next).before;
  assert.deepEqual(got.map((x) => [x.name, !!x.same, x.versions?.length]).sort(), [
    ['Copy', true, undefined],
    ['Other', false, 2],
  ]);
  // A copy with a note of its own keeps its part.
  const noted = b.story(next, (id) => (id === copy.artifact ? [{ version: 1, what: 'Mine' }] : [])).before;
  assert.equal(noted.find((x) => x.name === 'Copy').notes[0].what, 'Mine');
});

test('it goes on through more cards, never round in a circle, and says when one was deleted', () => {
  const b = boot(),
    [one, two, three] = ['One', 'Two', 'Three'].map((n) => b.make(n, `<p>${n}</p>`));
  b.ok(b.join(two, one));
  b.ok(b.join(three, two));
  assert.deepEqual(b.names(three), ['Two', 'One']);
  assert.equal(b.join(one, three).status, 400);
  assert.equal(b.join(one, one).status, 400);
  b.made.remove(E, one.artifact);
  assert.deepEqual(
    b.story(three).before.map((x) => [x.name, !!x.gone]),
    [
      ['Two', false],
      ['One', true],
    ],
  );
  b.ok(b.join(three, two, { undo: true }));
  assert.deepEqual(b.names(three), []);
  assert.equal(b.join(three, two, { undo: true }).status, 400);
});

test('an older card’s version comes back as a new one of this card, asking before it runs', async () => {
  const b = boot(),
    old = b.make('Old', '<p>1</p>', '<p>2</p>'),
    next = b.make('Next', '<p>3</p>'),
    stranger = b.make('Else', '<p>9</p>');
  b.ok(b.join(next, old));
  const open = b.made.edit(E, next.artifact),
    put = (from, rev = open.draft.rev) => b.made.draft(E, next.artifact, { rev, code: '<p>1</p>', from });
  assert.equal((await put(`${stranger.artifact}:1`)).status, 404);
  assert.equal((await put(`${old.artifact}:3`)).status, 404);
  const r = await put(`${old.artifact}:1`);
  assert.equal(r.status, 200, r.error);
  assert.deepEqual(r.draft.mixed, ['?']);
  const saved = await b.made.save(E, next.artifact, { rev: r.draft.rev, code: '<p>1</p>' });
  assert.equal(saved.status, 200, saved.error);
  assert.deepEqual(b.story(next).versions.at(-1).before, { n: 1, name: 'Old' });
  assert.equal(b.made.versionsOf(E, old.artifact).length, 2);
});

test('a part of a larger card shows its versions, and can’t go back to them', async () => {
  const b = boot(),
    room = b.make('Room', '<p>1</p>', '<p>2</p>'),
    lamps = b.make('Lamps', '<p>l</p>');
  b.ok(b.join(lamps, room, { part: true }));
  assert.equal(b.story(lamps).before[0].part, true);
  const { draft } = b.made.edit(E, lamps.artifact),
    r = await b.made.draft(E, lamps.artifact, { rev: draft.rev, code: '<p>1</p>', from: `${room.artifact}:1` });
  assert.equal(r.status, 404);
});

test('code that comes back from an older card stays whose it was', async () => {
  const b = boot(),
    row = (a) => b.db.prepare('SELECT given FROM desk_made WHERE id = ?').get(a.artifact).given,
    helped = (a, n) =>
      JSON.parse(
        b.db.prepare('SELECT helped FROM desk_made_versions WHERE id = ? AND n = ?').get(a.artifact, n).helped,
      ),
    put = async (a, from, code) => {
      const { draft } = b.made.edit(E, a.artifact);
      const r = await b.made.draft(E, a.artifact, { rev: draft.rev, code, from });
      assert.equal(r.status, 200, r.error);
      return r.draft.rev;
    },
    save = async (a, rev, code) => assert.equal((await b.made.save(E, a.artifact, { rev, code })).status, 200);
  for (const given of [1, 2]) {
    const old = b.make(`Old ${given}`, `<p>old ${given}</p>`),
      next = b.make(`Next ${given}`, `<p>next ${given}</p>`),
      from = `${old.artifact}:1`,
      code = `<p>old ${given}</p>`;
    b.db.prepare('UPDATE desk_made SET given = ? WHERE id = ?').run(given, old.artifact);
    b.db.prepare("UPDATE desk_made_versions SET wrote_conn = 'c-other' WHERE id = ?").run(old.artifact);
    b.ok(b.join(next, old));
    // A look alone marks nothing, also when something else is saved after it.
    await put(next, from, code);
    b.made.dropDraft(E, next.artifact);
    await put(next, from, code);
    const own = `<p>next ${given}</p>`;
    await save(next, await put(next, 1, own), `${own}<!-- mine -->`);
    assert.equal(row(next), 0);
    // Saved, it's a stranger's, also with a change in it and when the older card was deleted meanwhile.
    const rev = await put(next, from, code);
    assert.equal(row(next), 0);
    b.made.remove(E, old.artifact);
    await save(next, rev, `${code}<!-- mine -->`);
    assert.equal(row(next), given);
    assert.ok(helped(next, 3).includes('c-other'));
  }
});

test('what an agent wrote after reading in an outside app stays marked when it comes back', async () => {
  const went = [],
    b = boot({ carried: (...a) => went.push(a) }),
    old = b.make('Old', '<p>1</p>'),
    next = b.make('Next', '<p>2</p>');
  b.ok(b.join(next, old));
  const { draft } = b.made.edit(E, next.artifact),
    r = await b.made.draft(E, next.artifact, { rev: draft.rev, code: '<p>1</p>', from: `${old.artifact}:1` });
  assert.deepEqual(went, []);
  await b.made.save(E, next.artifact, { rev: r.draft.rev, code: '<p>1</p>' });
  assert.deepEqual(went, [[E, old.artifact, next.artifact]]);
});
