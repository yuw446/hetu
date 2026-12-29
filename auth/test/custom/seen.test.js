// Whether anyone can see a card, as its own code hears it (desk/custom/seen.js): hetu.seen and hetu.whenSeen.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeSeen } from '../../desk/custom/seen.js';
import { framePage } from '../../src/custom/made.js';

test('a card is seen until the desk says otherwise, and hears each time it comes back', () => {
  const s = makeSeen(assert.fail);
  let back = 0;
  s.when(() => back++);
  assert.equal(s.now(), true);
  s.turn(true);
  assert.equal(back, 0, 'it was in sight already');
  s.turn(false);
  s.turn(false);
  assert.equal(s.now(), false);
  assert.equal(back, 0);
  s.turn(true);
  assert.equal(s.now(), true);
  assert.equal(back, 1);
});

test('it counts as seen by the time it hears of it, and one mistake doesn’t keep the others from hearing', async () => {
  const said = [],
    s = makeSeen((e) => said.push(e.message)),
    heard = [];
  s.when(() => heard.push(s.now()));
  s.when(() => {
    throw new Error('at once');
  });
  s.when(async () => {
    throw new Error('later');
  });
  s.when(() => heard.push('last'));
  s.when('draw');
  s.turn(false);
  s.turn(true);
  await null;
  assert.deepEqual(heard, [true, 'last']);
  assert.deepEqual(said, ['hetu.whenSeen takes a function.', 'at once', 'later']);
});

test('for a picture taken out of sight it draws its face first, and then it’s out of sight again', async (t) => {
  Object.assign(globalThis, { document: { documentElement: 'page' }, innerWidth: 300, innerHeight: 200 });
  t.after(() => {
    for (const k of ['document', 'innerWidth', 'innerHeight']) delete globalThis[k];
  });
  const s = makeSeen(assert.fail),
    did = [];
  s.when(() => did.push('back'));
  s.turn(false);
  const taking = s.pictured({ n: 4, look: '(e, how) => `${e} ${how.w} ${how.most} ${how.n}`', most: 9 }, null, () =>
    did.push(`drawn, seen: ${s.now()}`),
  );
  assert.equal(await taking, 'page 300 9 undefined');
  assert.deepEqual(did, ['back', 'drawn, seen: true']);
  assert.equal(s.now(), false);
  assert.equal(await s.pictured({ look: '() => { throw 1; }' }, null, () => {}), '', 'one that fails is none');
  assert.equal(s.now(), false);
  s.turn(true);
  assert.equal(did.length, 4, 'back, drawn, back for the one that failed, and back in sight');
});

test('a picture can have a card in sight draw once more', async (t) => {
  Object.assign(globalThis, { document: { documentElement: 'page' }, innerWidth: 300, innerHeight: 200 });
  t.after(() => {
    for (const k of ['document', 'innerWidth', 'innerHeight']) delete globalThis[k];
  });
  const s = makeSeen(assert.fail);
  let drew = 0;
  s.when(() => drew++);
  await s.pictured({ look: '() => ""' }, null, () => {});
  assert.equal(drew, 0, 'not unless it’s asked');
  await s.pictured({ look: '(e, how) => how.again()' }, null, () => {});
  assert.equal(drew, 1);
});

test('every card’s page has it, one brought from elsewhere too', () => {
  for (const code of ['<main class="card-root"></main>', '<!doctype html><html><body>hi</body></html>']) {
    const page = framePage(code);
    assert.match(page, /function makeSeen\(/);
    assert.doesNotMatch(page, /const SEEN = null;/);
  }
});
