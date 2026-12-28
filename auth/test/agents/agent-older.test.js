// Claude Code in a Work chat reads an older version of the code of its card (agent-older.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { stepOf } from '../../src/agents/run-steps.js';
import { boot, CODE, E } from './agent-boot.js';

const NEW = CODE.replace('one', 'two');
async function began(t) {
  const b = await boot(t);
  await b.join();
  await b.offers();
  const up = b.site.made.tool(E, 'artifact_update', {
    artifact: b.art,
    code: NEW,
    from_version: 1,
    inlets: [{ name: 'other', type: 'text' }],
  });
  assert.equal(up.status, 200, up.message);
  await b.write('Bring back how version 1 did it');
  return { b, job: await b.next(0) };
}

test('it reads an older version of its card, and changes only the code of now', async (t) => {
  const { b, job } = await began(t),
    read = (a) => b.use(job, 'card_read', a),
    old = await read({ version: 1 });
  assert.equal(old.code, CODE);
  assert.equal(old.version, 1);
  assert.match(old.is, /older version. Version 2 is in use/);
  assert.equal(old.inlets[0].name, 'in');
  const change = { edits: [{ old: 'two', new: 'one' }], changes: 'One again', kind: 'change' };
  // Reading an older one isn't reading the card.
  assert.match((await b.use(job, 'card_suggest', change)).problem, /Read the card/);
  const now = await read({});
  assert.equal(now.code, NEW);
  assert.equal(now.versions_kept, '2, 1');
  await read({ version: 1 });
  assert.equal((await b.use(job, 'card_suggest', change)).suggested, true);
  assert.equal(b.site.made.get(E, b.art).code, NEW);
});
test('a version that isn’t kept, or another card’s, is a plain no', async (t) => {
  const { b, job } = await began(t);
  for (const version of [9, 0, -1, 1.5, '1', null, { n: 1 }])
    assert.match((await b.use(job, 'card_read', { version })).problem, /These are kept: 2, 1\./, String(version));
  const other = await b.use(job, 'card_read', { version: 1, card: b.two });
  assert.match(other.problem, /Only the card you’re working on/);
  assert.equal(other.code, undefined);
});
test('nothing that the card saved comes along, then or now', async (t) => {
  const { b, job } = await began(t),
    keep = (state) =>
      b.api(`/desk/api/made/cards/${b.one}`, 'PUT', { state: JSON.stringify(state), version: 2, by: 'you' });
  await keep({ words: 'secret-then' });
  await keep({ words: 'secret-now' });
  assert.match(JSON.stringify(b.site.made.card(E, b.one).state), /secret-now/);
  assert.doesNotMatch(JSON.stringify(await b.use(job, 'card_read', { version: 1 })), /secret/);
});
test('a card that’s closed to agents gives none', async (t) => {
  const { b, job } = await began(t);
  b.site.desk.privateCards = () => new Set([b.one]);
  const got = await b.use(job, 'card_read', { version: 1 });
  assert.equal(got.status, 401);
  assert.equal(got.code, undefined);
});
test('long code comes in parts', async (t) => {
  const { b, job } = await began(t),
    long = Array.from({ length: 3000 }, (_, i) => `<!-- line ${i + 1} ${'x'.repeat(20)} -->`).join('\n');
  for (const [code, from_version] of [
    [long, 2],
    [CODE, 3],
  ])
    assert.equal(b.site.made.tool(E, 'artifact_update', { artifact: b.art, code, from_version }).status, 200);
  const parts = [];
  for (let from_line = 1; from_line;) {
    const got = await b.use(job, 'card_read', { version: 3, from_line });
    parts.push(got.code);
    from_line = Number(/version: 3 and from_line: (\d+) gives the rest/.exec(got.next)?.[1] ?? 0);
  }
  assert.ok(parts.length > 1);
  assert.equal(parts.join('\n'), long);
});
test('the open chat says which version it looks at', () => {
  assert.deepEqual(stepOf('card_read', { version: 5 }, 'c'), { do: 'read', note: 'version 5' });
});
