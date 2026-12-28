// The note an agent writes with each version of a card (src/agents/version-notes.js), and the line of a card's story (desk/agents/card-story.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { makeDesk } from '../../src/boards/desk.js';
import { makeMade } from '../../src/custom/made.js';
import { makeWishes } from '../../src/agents/wishes.js';
import { makeTalks } from '../../src/agents/talks.js';
import { makeStory } from '../../src/agents/story.js';
import { KINDS, wordOf } from '../../desk/agents/kinds-of-change.js';
import { makeVersionNotes, FOR_AGENTS } from '../../src/agents/version-notes.js';
import { lineOf, titleOf, nextOf, span } from '../../desk/agents/card-story.js';
import { BOARD_TOOLS } from '../../../src/boards.js';

const E = 'fran@example.com',
  A = `c-${'a'.repeat(16)}`,
  B = `c-${'b'.repeat(16)}`;
async function boot() {
  const db = new DatabaseSync(':memory:'),
    desk = makeDesk({ db }),
    wishes = makeWishes({ db, desk }),
    made = makeMade({ db, desk }),
    talks = makeTalks({ db, desk, wishes, versionOf: (e, id) => made.get(e, id)?.version ?? 0 });
  const story = makeStory({
    db,
    talks,
    code: (e, id, n) => made.get(e, id, n)?.code ?? null,
    waits: (e, id) => made.waitsOn(e, id)?.id || '',
  });
  const notes = makeVersionNotes({ story, wishes, made, locked: desk.locks.made });
  const say = async (tool, args, { conn = A, problem } = {}) => {
    const { r, settle } = await notes.around(E, tool, args, conn, () => made.use(E, tool, args, 'claude', conn));
    return settle(problem && r.status === 200 ? { ...r, problem } : r);
  };
  const first = await say('artifact_make', {
      about: 'A card to test with',
      name: 'Dial',
      code: 'one',
      changes: 'A dial you can turn',
      why: 'For the lamp',
    }),
    id = first.artifact,
    kept = () => story.list(E)[id]?.kept ?? [];
  const wish = (text = 'make it green', card = first.card) => {
    const board = desk.list(E).find((b) => b.layout.panes.some((p) => p.id === card)).id,
      w = wishes.act(E, 'POST', { board, text, place: { x: 1, y: 1, card } }).wishes.at(-1);
    return w.id;
  };
  return { db, desk, wishes, made, talks, story, say, first, id, kept, wish };
}

test('a version’s note has its kind, and goes in the Story', async () => {
  const { say, first, id, kept } = await boot();
  assert.equal(first.status, 200);
  assert.equal(first.note, undefined);
  assert.deepEqual((({ kind, what, why, version, by }) => ({ kind, what, why, version, by }))(kept()[0]), {
    kind: 'new',
    what: 'A dial you can turn',
    why: 'For the lamp',
    version: 1,
    by: 'ai',
  });
  // Written the way a commit is, it's the same.
  const r = await say('artifact_update', {
    artifact: id,
    from_version: 1,
    code: 'two',
    changes: 'Look:  it’s\ngreen now',
    asked: 'greener please',
  });
  assert.equal(r.version, 2);
  const x = kept()[1];
  assert.deepEqual([x.kind, x.what, x.asked, x.said], ['look', 'it’s green now', 'greener please', undefined]);
});

test('a note that isn’t right stops the call before anything is saved', async () => {
  const { say, id, made, kept } = await boot(),
    up = { artifact: id, from_version: 1, code: 'two' };
  for (const [bad, says] of [
    [{ changes: 'x' }, /kind is one of/],
    [{ changes: 'x', kind: 'feat' }, /kind is one of/],
    [{ changes: 'x', kind: 'back' }, /kind is one of/],
    [{ changes: 'x', kind: 'constructor' }, /kind is one of/],
    [{ kind: 'fix' }, /changes is needed/],
    [{ changes: 7, kind: 'fix' }, /has to be a text/],
    [{ changes: 'x', kind: 'fix', answers: 'wish-000000000000' }, /wish_take/],
  ]) {
    const r = await say('artifact_update', { ...up, ...bad });
    assert.equal(r.status, 400, JSON.stringify(bad));
    assert.match(r.message, says);
  }
  assert.equal(made.get(E, id).version, 1);
  assert.equal(kept().length, 1);
});

test('without a note the version is saved, and the note can come after it, once, from the agent that made it', async () => {
  const { say, id, made, kept } = await boot();
  const r = await say('artifact_update', { artifact: id, from_version: 1, code: 'two' });
  assert.equal(r.version, 2);
  assert.match(r.note, /no note yet/);
  const note = { artifact: id, kind: 'fix', changes: 'It turns again' };
  assert.equal((await say('artifact_update', note, { conn: B })).status, 400, 'not another agent’s');
  assert.equal((await say('artifact_update', note)).note, 'saved');
  assert.equal(made.get(E, id).version, 2, 'no new version');
  assert.equal(kept().at(-1).version, 2);
  assert.match((await say('artifact_update', note)).message, /has its note already/);
});

test('answers copies Fran’s own words and finishes the message, unless the code broke', async () => {
  const { say, id, kept, wish, wishes } = await boot(),
    w = wish(),
    up = {
      artifact: id,
      code: 'two',
      from_version: 1,
      kind: 'look',
      changes: 'It’s green',
      answers: w,
      asked: 'something else',
    };
  assert.equal((await say('artifact_update', up)).status, 400, 'not taken');
  wishes.tool(E, 'wish_take', { wish: w }, A);
  assert.equal((await say('artifact_update', up, { conn: B })).status, 400, 'another agent’s');
  let r = await say('artifact_update', up, { problem: 'x is not defined' });
  assert.match(r.message_answered, /stays open/);
  assert.equal(wishes.list(E).wishes.find((x) => x.id === w).state, 'taken');
  assert.deepEqual([kept().at(-1).said, kept().at(-1).asked], ['make it green', undefined]);
  r = await say('artifact_update', { ...up, code: 'three', from_version: 2, kind: 'fix', changes: 'It draws' });
  assert.match(r.message_answered, /is done/);
  assert.equal(wishes.list(E).wishes.find((x) => x.id === w)?.state, 'ready');
});

test('a message on another card can’t be named', async () => {
  const { say, id, wish, wishes, desk } = await boot(),
    other = await say('artifact_make', { about: 'A card to test with', name: 'Other', code: 'o', changes: 'Another' }),
    w = wish('hello', other.card);
  wishes.tool(E, 'wish_take', { wish: w }, A);
  const r = await say('artifact_update', {
    artifact: id,
    from_version: 1,
    code: 'two',
    kind: 'fix',
    changes: 'x',
    answers: w,
  });
  assert.match(r.message, /another card/);
  // Nor one on a card that has no code of its own.
  const plain = desk.list(E).find((b) => b.layout.panes.some((p) => p.id === other.card));
  desk.put(E, plain.id, {
    ...plain,
    layout: {
      ...plain.layout,
      panes: [...plain.layout.panes, { id: 'plain', app: 'enter', x: 0, y: 900, w: 400, h: 400 }],
    },
  });
  const w2 = wish('a note of mine', 'plain');
  assert.equal(wishes.tool(E, 'wish_take', { wish: w2 }, A).status, 200);
  assert.match(
    (
      await say('artifact_update', {
        artifact: id,
        from_version: 1,
        code: 'two',
        kind: 'fix',
        changes: 'x',
        answers: w2,
      })
    ).message,
    /another card/,
  );
});

test('an AI’s notes never push out what Fran wrote, kept or edited', async () => {
  const { say, id, story, kept, db, first, wish, wishes } = await boot();
  const own = wish('Keep it dark');
  assert.ok(!story.act(E, 'POST', { card: first.card, keep: own }).error);
  assert.ok(!story.act(E, 'PUT', { id: kept()[0].id, what: 'My own words' }).error);
  wishes.tool(E, 'wish_take', { wish: own }, A);
  // What was there before versions had notes: a change of an AI's that Fran used, without a kind.
  db.prepare(
    "INSERT INTO desk_story (id, email, thing, what, version, by, at) VALUES ('old', ?, ?, 'Used long ago', 1, 'ai', 1)",
  ).run(E, id);
  for (let n = 1; n <= 205; n++)
    await say('artifact_update', { artifact: id, from_version: n, code: `v${n}`, kind: 'tidy', changes: `Step ${n}` });
  const what = kept().map((x) => x.what);
  assert.equal(what.length, 200);
  assert.deepEqual(what.slice(0, 3), ['Used long ago', 'My own words', 'Keep it dark']);
  assert.equal(what.at(-1), 'Step 205');
  assert.ok(!what.includes('Step 1'));
});

test('a note alone isn’t written on a sensitive card that’s locked', async () => {
  const { story, wishes, made, id, say } = await boot();
  await say('artifact_update', { artifact: id, from_version: 1, code: 'two' });
  const notes = makeVersionNotes({ story, wishes, made, locked: () => ({ error: 'It’s a sensitive card.' }) });
  const { r } = await notes.around(E, 'artifact_update', { artifact: id, kind: 'fix', changes: 'x' }, A, () =>
    assert.fail('not run'),
  );
  assert.deepEqual([r.status, r.message], [400, 'It’s a sensitive card.']);
  assert.equal(story.has(E, id, 2), false);
});

test('a change that waits has its note wait too', async () => {
  const { say, id, story, kept, made } = await boot();
  const r = await say('artifact_update', {
    artifact: id,
    from_version: 1,
    code: 'two',
    kind: 'change',
    changes: 'It turns the other way',
    only_suggest: true,
  });
  assert.equal(r.suggested, true);
  assert.equal(kept().length, 1);
  const next = story.list(E)[id].next;
  assert.deepEqual([next.kind, next.what], ['change', 'It turns the other way']);
  const offer = made.waitsOn(E, id).id;
  story.used(E, id, [offer], 2);
  assert.deepEqual([kept().at(-1).kind, kept().at(-1).version], ['change', 2]);
});

test('going back without a word is noted by Hetu, and the versions say what changed in the sockets', async () => {
  const { say, id, kept, made, talks, story, first } = await boot();
  await say('artifact_update', {
    artifact: id,
    from_version: 1,
    inlets: [{ name: 'speed', label: 'Speed', type: 'number' }],
    kind: 'new',
    changes: 'A Speed socket',
  });
  const r = await say('artifact_update', { artifact: id, from_version: 2, restore_version: 1 });
  assert.equal(r.note, undefined);
  assert.deepEqual(
    [kept().at(-1).kind, kept().at(-1).what, kept().at(-1).by],
    ['back', 'Went back to version 1.', 'hetu'],
  );
  assert.deepEqual(
    made.versionsOf(E, id).map(({ n, added, gone, back }) => ({ n, added, gone, back })),
    [
      { n: 1, added: undefined, gone: undefined, back: undefined },
      { n: 2, added: ['Speed'], gone: undefined, back: undefined },
      { n: 3, added: undefined, gone: ['Speed'], back: 1 },
    ],
  );
  // An agent reads the kind, and whose words are whose.
  const read = story.forAgent(E, talks.at(E, first.card));
  assert.deepEqual(
    read.map((x) => [x.kind, x.an_ai_wrote || x.hetu_noted]),
    [
      ['new', 'A dial you can turn'],
      ['new', 'A Speed socket'],
      ['back', 'Went back to version 1.'],
    ],
  );
});

test('the line of a story: notes with their versions, and what has none', () => {
  const versions = [
      { n: 3, at: 30, by: 'claude' },
      { n: 4, at: 40, by: 'you' },
      { n: 5, at: 50, by: 'you', back: 3 },
    ],
    notes = [
      { what: 'Long gone', kind: 'new', version: 1, by: 'ai', at: 10 },
      { what: 'Keep it dark', version: 3, by: 'you', at: 35 },
      { what: 'It hums', kind: 'fix', version: 3, by: 'ai', at: 30 },
    ];
  const line = lineOf({ versions, notes });
  assert.deepEqual(
    line.map((x) => [x.n, titleOf(x).kind, titleOf(x).text, x.kept.length]),
    [
      [5, 'back', 'Went back to version 3', 0],
      [4, '', 'You changed its code', 0],
      [3, 'fix', 'It hums', 1],
      [1, 'new', 'Long gone', 0],
    ],
  );
  // A message of an AI's that Fran kept isn't the version's note, though it comes later.
  const [one] = lineOf({
    versions: [{ n: 1, at: 1, by: 'claude' }],
    notes: [
      { what: 'It hums', kind: 'new', version: 1, by: 'ai', at: 1 },
      { what: 'A talk', version: 1, by: 'ai', at: 2 },
    ],
  });
  assert.deepEqual([one.note.what, one.kept.map((x) => x.what)], ['It hums', ['A talk']]);
  assert.deepEqual(
    [span(4 * 60_000), span(3600_000), span(1000), span(3 * 86400_000)],
    ['4 minutes', '1 hour', '1 minute', '3 days'],
  );
});

test('the tools name the kinds that the server takes', () => {
  for (const name of ['artifact_make', 'artifact_update'])
    assert.deepEqual(BOARD_TOOLS.find((t) => t.name === name).inputSchema.properties.kind.enum, FOR_AGENTS);
});

test('Play goes from the oldest to the newest, and leaves out a version whose code broke', () => {
  const line = [
      { n: 4, version: {} },
      { n: 3, version: { broke: true } },
      { n: 2, version: {} },
      { n: 1, version: null },
    ],
    seen = [];
  for (let x = nextOf(line); x; x = nextOf(line, x)) seen.push(x.n);
  assert.deepEqual(seen, [1, 2, 4]);
});

test('people read what kind of change it was, never that it’s new', () => {
  assert.equal(wordOf({ kind: 'new', version: 4 }), 'Added');
  assert.equal(wordOf({ kind: 'new', version: 1 }), 'First version');
  assert.equal(wordOf({ kind: 'fix', version: 3, whole: 1 }), 'First version', 'saved from its first tries');
  assert.equal(wordOf({ kind: 'back', version: 5 }), '', 'its line says that it went back');
  assert.equal(wordOf(null), '');
  assert.ok(Object.values(KINDS).every((k) => k.word !== 'New'));
});
