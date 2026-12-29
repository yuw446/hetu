// Who vouches for whom (src/people/vouches.js): what each of the two sees, what isn't told, and who can't get at any of it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { A_DAY, MOST, QUIET, WAITS, makeVouches } from '../../src/people/vouches.js';
import { makeSharing } from '../../src/people/sharing.js';
import { readPolicy } from '../../src/people/core.js';
import { POLICY_ENV, bootAuth } from '../helpers.js';

const at = (n) => `${n}@example.com`,
  FRAN = at('fran');
function start() {
  const clock = { t: 1_000_000_000_000 },
    db = new DatabaseSync(':memory:'),
    v = makeVouches({ db, isOwner: (e) => e === FRAN, now: () => clock.t });
  return { v, clock, db };
}
const stands = (v, a, b) => (v.ask(at(a), at(b)), v.answer(at(b), at(a), true));

test('a vouch is asked, agreed to, one way, and ended by either', () => {
  const { v, clock } = start();
  assert.equal(v.ask(at('kite'), ' Wren@Example.com ').status, 200);
  assert.deepEqual(v.mine(at('kite')).from, [{ email: at('wren'), waits: true }]);
  assert.deepEqual(v.mine(at('wren')).asks, [{ email: at('kite') }]);
  assert.deepEqual(v.standing(), [], 'a question isn’t for the owner');
  assert.equal(v.answer(at('wren'), at('kite'), true).status, 200);
  assert.deepEqual(v.mine(at('kite')).from, [{ email: at('wren'), since: clock.t }]);
  assert.deepEqual(v.mine(at('wren')).for, [{ email: at('kite'), since: clock.t }]);
  assert.deepEqual(v.mine(at('wren')).from, []);
  assert.deepEqual(v.standing(), [{ from: at('kite'), to: at('wren') }]);
  clock.t += 10 * WAITS;
  assert.equal(v.standing().length, 1, 'one that stands doesn’t run out');
  v.endFor(at('wren'), at('kite'));
  assert.deepEqual(v.mine(at('kite')).from, []);
  stands(v, 'kite', 'wren');
  v.end(at('kite'), at('wren'));
  assert.deepEqual(v.standing(), []);
});
test('a no looks like no answer, and keeps the same person’s questions away for 90 days', () => {
  const { v, clock } = start(),
    seen = (n) => JSON.stringify(v.mine(at(n)));
  for (const n of ['kite', 'moss']) v.ask(at(n), at('wren'));
  assert.equal(v.answer(at('wren'), at('kite'), false).status, 200);
  assert.deepEqual(v.mine(at('wren')).asks, [{ email: at('moss') }]);
  assert.equal(seen('kite'), seen('moss'));
  assert.equal(v.answer(at('wren'), at('kite'), true).status, 404, 'a no isn’t turned round later');
  // Taken back and asked again, and once more when the question ran out: no word of it, and it doesn't arrive.
  v.end(at('kite'), at('wren'));
  assert.equal(v.ask(at('kite'), at('wren')).status, 200);
  assert.equal(v.mine(at('wren')).asks.length, 1);
  clock.t += WAITS;
  assert.equal(v.mine(at('kite')).from.length, 0);
  assert.equal(seen('kite'), seen('moss'));
  assert.equal(v.ask(at('kite'), at('wren')).status, 200);
  assert.deepEqual(v.mine(at('wren')).asks, []);
  clock.t += QUIET;
  v.ask(at('kite'), at('wren'));
  assert.deepEqual(v.mine(at('wren')).asks, [{ email: at('kite') }]);
});
test('whoever asks can’t learn who is here, or who the owner is', () => {
  const { v } = start(),
    answers = ['nobody', 'fran', 'wren'].map((n) => JSON.stringify(v.ask(at('kite'), at(n))));
  assert.equal(new Set(answers).size, 1);
  assert.ok(v.mine(at('kite')).from.every((x) => x.waits && Object.keys(x).length === 2));
  v.answer(FRAN, at('kite'), true);
  assert.deepEqual(v.standing(), [], 'none with an owner in it is shown');
});
test('what can’t be asked: more than five, twice, oneself, no address, too many a day', () => {
  const { v } = start(),
    kite = at('kite');
  for (const x of ['', 'wren', 'wrеn@example.com', null, {}]) assert.equal(v.ask(kite, x).status, 400);
  assert.equal(v.ask(kite, 'KITE@example.com').status, 400);
  for (let i = 0; i < MOST; i++) assert.equal(v.ask(kite, at(`p${i}`)).status, 200);
  assert.equal(v.ask(kite, at('p0')).status, 409);
  assert.equal(v.ask(kite, at('more')).status, 409);
  for (let i = MOST; i < A_DAY; i++) {
    v.end(kite, at(`p${i - MOST}`));
    assert.equal(v.ask(kite, at(`p${i}`)).status, 200);
  }
  v.end(kite, at('p9'));
  assert.equal(v.ask(kite, at('p10')).status, 429);
});
test('one can only answer and end what is one’s own', () => {
  const { v } = start();
  v.ask(at('kite'), at('wren'));
  assert.equal(v.answer(at('moss'), at('kite'), true).status, 404);
  assert.equal(v.answer(at('kite'), at('wren'), true).status, 404);
  v.endFor(at('wren'), at('kite'));
  assert.equal(v.mine(at('wren')).asks.length, 1, 'ending isn’t a silent no');
  v.answer(at('wren'), at('kite'), true);
  v.end(at('moss'), at('wren'));
  v.end(at('wren'), at('kite'));
  assert.equal(v.standing().length, 1);
});
test('a cut-off ends theirs, and a question for them doesn’t tell', () => {
  const db = new DatabaseSync(':memory:'),
    s = makeSharing({ db, policy: readPolicy({ ...POLICY_ENV, OWNER_EMAILS: FRAN }) }),
    v = s.vouches;
  stands(v, 'kite', 'wren');
  stands(v, 'wren', 'moss');
  stands(v, 'moss', 'kite');
  v.ask(at('wren'), at('fern'));
  v.ask(at('fern'), at('wren'));
  s.cutOff(at('wren'), null, 'by hand', FRAN);
  assert.deepEqual(
    v.standing().map((x) => [x.from, x.to]),
    [[at('moss'), at('kite')]],
  );
  assert.deepEqual(v.mine(at('fern')).asks, []);
  assert.deepEqual(v.mine(at('fern')).from, [{ email: at('wren'), waits: true }]);
  const kept = JSON.stringify(s.events(50));
  assert.doesNotMatch(kept, /vouch|fern|moss|kite/, 'the log has no word of who vouched');
});
test('someone who may no longer sign in isn’t shown', () => {
  const { v } = start(),
    here = (e) => e !== at('kite');
  stands(v, 'kite', 'wren');
  v.ask(at('kite'), at('moss'));
  assert.deepEqual(v.standing(here), []);
  assert.deepEqual(v.mine(at('moss'), here).asks, []);
  assert.equal(v.answer(at('moss'), at('kite'), true, here).status, 404);
});
test('over the web: one’s own, from Hetu’s page only, and nothing for the owner or a stranger', async (t) => {
  const env = { ...POLICY_ENV, SIGNIN_EMAILS: `${FRAN},${at('kite')},${at('wren')}`, OWNER_EMAILS: FRAN };
  const boot = async (dev) => {
    const s = await bootAuth(t, { env, dev }),
      r = await fetch(`${s.base}/login?rd=/`, { redirect: 'manual' }),
      cookie = r.headers
        .getSetCookie()
        .map((c) => c.split(';')[0])
        .join('; ');
    const go = (method, body, origin = s.base, path = 'vouches') =>
      fetch(`${s.base}/desk/api/${path}`, {
        method,
        headers: { cookie, origin, 'content-type': 'application/json' },
        body: body && JSON.stringify(body),
      });
    return { ...s, go };
  };
  const kite = await boot(at('kite')),
    fran = await boot(FRAN);
  const r = await kite.go('POST', { do: 'ask', email: at('wren') });
  assert.equal(r.status, 200);
  assert.deepEqual(await r.json(), { most: 5, asks: [], from: [{ email: at('wren'), waits: true }], for: [] });
  assert.equal((await kite.go('POST', { do: 'ask', email: at('moss') }, 'https://evil.example')).status, 403);
  assert.equal((await kite.go('POST', { do: 'constructor', email: at('moss') })).status, 400);
  assert.equal((await kite.go('PUT', {})).status, 405);
  assert.equal((await fetch(`${kite.base}/desk/api/vouches`)).status, 401);
  assert.equal((await kite.go('GET', null, undefined, 'invites')).status, 404);
  const state = async (s) => (await s.go('GET', null, undefined, 'state')).json();
  assert.deepEqual((await state(kite)).vouch, { asks: 0, by: '' });
  assert.equal((await fran.go('GET')).status, 404);
  assert.equal((await state(fran)).vouch, undefined);
  const tree = await (await fran.go('GET', null, undefined, 'invites')).json();
  assert.deepEqual(tree, { people: [], vouches: [] });
});
