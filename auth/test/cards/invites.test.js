import { test } from 'node:test';
import assert from 'node:assert/strict';
import { treeOf } from '../../src/cards/invites.js';
import { belowOf, drawingOf, kidsOf, lineOf, namesOf, stepFrom } from '../../desk/cards/invites-rules.js';
import { portsOf } from '../../desk/cords/patch.js';
import { KINDS } from '../../src/boards/boardfile.js';
import { POLICY_ENV, bootAuth } from '../helpers.js';

const at = (name) => `${name}@example.com`;
let id = 0;
const row = (email, by, app = 'invento', created_at = ++id, more = {}) => ({
  id: ++id,
  email: at(email),
  invited_by: at(by),
  app,
  created_at,
  can_invite: 0,
  ...more,
});
const tree = (rows) =>
  treeOf(rows, { isOwner: (e) => e === at('fran'), label: (a) => a[0].toUpperCase() + a.slice(1) });
const short = (people) => people.map((p) => [p.email.split('@')[0], p.by.split('@')[0]]);

test('everyone stands once, below whoever let them in first', () => {
  const people = tree([
    row('moss', 'kite', 'erb', 30),
    row('kite', 'fran', 'invento', 10, { can_invite: 1 }),
    row('moss', 'fern', 'invento', 20),
    row('fern', 'fran', 'erb', 15),
    row('fran', 'kite', 'erb', 5),
  ]);
  assert.deepEqual(short(people), [
    ['kite', ''],
    ['fern', ''],
    ['moss', 'fern'],
  ]);
  assert.deepEqual(people[2].apps, [
    { name: 'Invento', by: at('fern'), since: 20 },
    { name: 'Erb', by: at('kite'), since: 30 },
  ]);
  assert.deepEqual(
    people.map((p) => p.may),
    [true, false, false],
  );
});
test('an inviter who is gone, and two who invited each other, still lead back to the owner', () => {
  const people = tree([row('wren', 'gone'), row('ash', 'elm', 'invento', 1), row('elm', 'ash', 'erb', 2)]);
  assert.equal(people.length, 3);
  assert.equal(people.find((p) => p.email === at('wren')).lost, at('gone'));
  for (const p of people) assert.equal(lineOf(people, p.email)[0], '');
  const seen = new Set(['']);
  for (const p of people) {
    assert.ok(seen.has(p.by), 'inviters come first');
    seen.add(p.email);
  }
});
test('the drawing gives everyone a place of their own', () => {
  const rows = [];
  for (let i = 0; i < 60; i++) rows.push(row(`p${i}`, i < 4 ? 'fran' : `p${Math.floor(i / 4)}`));
  const people = tree(rows),
    d = drawingOf(people),
    spots = [...d.spots.values()];
  assert.equal(spots.length, 61);
  assert.equal(d.lines.length, 60);
  for (const [i, a] of spots.entries()) {
    assert.ok(a.x >= 0 && a.x <= d.width && a.y >= 0 && a.y <= d.height);
    for (const b of spots.slice(i + 1))
      assert.ok(Math.abs(a.y - b.y) >= 28 || Math.abs(a.x - b.x) >= 118, 'names don’t cover each other');
  }
  for (const l of d.lines) assert.doesNotMatch(l.d, /NaN|undefined/);
  assert.equal(drawingOf([]).spots.size, 1);
});
test('names, counts and the arrow keys', () => {
  const people = tree([row('kite', 'fran'), row('fern', 'fran'), row('moss', 'kite')]);
  people.push({ email: 'fern@other.example', by: at('moss'), apps: [] });
  assert.deepEqual([...namesOf(people).values()], ['You', 'kite', at('fern'), 'moss', 'fern@other.example']);
  assert.equal(belowOf(kidsOf(people), ''), 4);
  assert.equal(belowOf(kidsOf(people), at('kite')), 2);
  assert.deepEqual(
    ['ArrowUp', 'ArrowDown', 'ArrowRight', 'ArrowLeft', 'Home'].map((k) => stepFrom(people, at('kite'), k)),
    ['', at('moss'), at('fern'), at('kite'), ''],
  );
});
test('only the owner gets the tree, and it has no way out of the card', async (t) => {
  const env = { ...POLICY_ENV, OWNER_EMAILS: at('fran') };

  const s = await bootAuth(t, { env }),
    get = async (dev) => {
      const b = dev ? await bootAuth(t, { env, dev }) : s,
        r = await fetch(`${b.base}/login?rd=/`, { redirect: 'manual' }),
        cookie = r.headers
          .getSetCookie()
          .map((c) => c.split(';')[0])
          .join('; ');
      return fetch(`${b.base}/desk/api/invites`, { headers: { cookie } });
    };
  const r = await get();
  assert.equal(r.status, 200);
  assert.deepEqual(await r.json(), { people: [], vouches: [] });
  assert.equal((await get('friend@example.com')).status, 404);
  assert.notEqual((await fetch(`${s.base}/desk/api/invites`, { redirect: 'manual' })).status, 200);
  assert.deepEqual(portsOf({ app: 'invites' }), { in: [], out: [] });
  assert.equal(KINDS.invites, undefined);
});
