// Undoing a whole piece of work, card by card (src/agents/undoing.js, src/custom/made-undo.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeUndoing } from '../../src/agents/undoing.js';
import { E, boot } from './agent-boot.js';

const n = (name, type = 'number') => ({ name, type });
/** Dial → Other, and an agent whose piece of work j-1 renamed Dial's outlet and changed Other. */
async function worked(t) {
  const b = await boot(t),
    two = b.site.desk
      .list(E)
      .flatMap((x) => x.layout.panes)
      .find((p) => p.id === b.two).made,
    went = [];
  const update = (artifact, from_version, more, job) => {
    const r = b.site.made.tool(E, 'artifact_update', { artifact, from_version, ...more });
    assert.equal(r.status, 200, JSON.stringify(r));
    if (job) b.site.jobs.saved(E, { made: artifact, job, conn: 'c-1', version: r.version });
  };
  update(b.art, 1, { outlets: [n('level')], code: 'level' }, 'j-1');
  update(two, 1, { code: 'new' }, 'j-1');
  const undoing = makeUndoing({ jobs: b.site.jobs, made: b.site.made, wentBack: (...a) => went.push(a) }),
    cords = () => b.site.desk.list(E).flatMap((x) => x.layout.cables);
  return { ...b, twoArt: two, update, undoing, cords, went };
}
const states = (j) => Object.fromEntries(j.cards.map((c) => [c.name, c.state]));

test('a job goes back on every card it changed, and the cord that came out is in again', async (t) => {
  const b = await worked(t);
  assert.equal(b.cords().length, 0);
  const [j] = b.undoing.list(E);
  assert.deepEqual(states(j), { Dial: 'can', Other: 'can' });
  const r = await b.undoing.undo(E, { job: j.job, cards: j.cards.map(({ made, version }) => ({ made, version })) });
  assert.ok(
    r.did.every((x) => x.ok),
    JSON.stringify(r),
  );
  assert.equal(b.site.made.get(E, b.twoArt).code, 'other');
  assert.deepEqual(
    b.site.made.get(E, b.art).ports.out.map((p) => p.name),
    ['out'],
  );
  assert.deepEqual(
    b.cords().map((c) => [c.from, c.out, c.to, c.in]),
    [[b.one, 'out', b.two, 'x']],
  );
  assert.equal(b.site.made.get(E, b.art).version, 3, 'the versions stay, and this is one more');
  assert.deepEqual(states(r.jobs[0]), { Dial: 'back', Other: 'back' });
  assert.equal(b.went.length, 2);
});

test('a card that something else changed since says so, and only goes back when it’s asked for', async (t) => {
  const b = await worked(t);
  b.update(b.twoArt, 2, { code: 'Fran’s own' });
  const [j] = b.undoing.list(E),
    dial = j.cards.find((c) => c.name === 'Dial');
  assert.deepEqual(states(j), { Dial: 'can', Other: 'since' });
  await b.undoing.undo(E, { job: j.job, cards: [{ made: dial.made, version: dial.version }] });
  assert.equal(b.site.made.get(E, b.twoArt).code, 'Fran’s own');
});

test('nothing is lost that came after the list was looked at, nor a card that isn’t the job’s', async (t) => {
  const b = await worked(t),
    [j] = b.undoing.list(E),
    other = j.cards.find((c) => c.name === 'Other');
  b.update(b.twoArt, 2, { code: 'newer' });
  const r = await b.undoing.undo(E, { job: j.job, cards: [{ made: other.made, version: other.version }] });
  assert.match(r.did[0].error, /changed again just now/);
  assert.equal(b.site.made.get(E, b.twoArt).code, 'newer');
  const alone = b.site.made.tool(E, 'artifact_make', { name: 'Alone', code: 'x' });
  assert.deepEqual((await b.undoing.undo(E, { job: j.job, cards: [{ made: alone.artifact, version: 1 }] })).did, []);
  assert.equal((await b.undoing.undo(E, { job: 'j-none', cards: [{ made: b.art, version: 2 }] })).status, 404);
});

test('a sensitive card doesn’t go back without its check, and the others do', async (t) => {
  const b = await worked(t),
    [j] = b.undoing.list(E);
  b.site.desk.locks.set(E, [b.one], true);
  const r = await b.undoing.undo(E, { job: j.job, cards: j.cards.map(({ made, version }) => ({ made, version })) });
  assert.deepEqual(Object.fromEntries(r.did.map((x) => [x.name, x.ok])), { Dial: false, Other: true });
});
