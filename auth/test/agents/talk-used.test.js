// Where a version came into use, among the messages of a Work chat (desk/agents/talk-used.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { among, newest, told, usedSays } from '../../desk/agents/talk-used.js';

const said = [{ at: 10 }, { at: 20 }, { at: 40 }],
  ai = (version, at) => ({ version, at, by: 'ai' });

test('every message stays, with a line where a version came into use', () => {
  const kept = [ai(2, 5), ai(3, 25), { by: 'you', at: 26, version: 3 }, { by: 'ai', at: 30 }, ai(4, 50)];
  assert.deepEqual(
    among(said, kept).map((x) => x.said?.at ?? `v${x.used.version}`),
    [10, 20, 'v3', 40, 'v4'],
    'what came before the talk, a kept message and what has no version aren’t lines',
  );
  assert.deepEqual(among([], kept), []);
  assert.equal(among(said, [ai(1, 15)]).length, 3, 'the first version is no change');
});

test('a line says which version is in use', () => {
  assert.equal(usedSays(ai(3, 1), 3), 'Version 3 is in use now');
  assert.equal(usedSays(ai(3, 1), 4), 'Version 3 was used');
  assert.equal(newest([ai(2, 1), { at: 2 }, ai(3, 3)], 2), 3, 'the Story is ahead of the page');
  assert.equal(newest([], 5), 5);
  assert.equal(usedSays({ by: 'hetu', what: 'Went back to version 2.', version: 4 }, 4), 'Went back to version 2');
});

test('“The card has changed since” isn’t said beside a line that says how', () => {
  assert.ok(told({ at: 10 }, [ai(3, 25)], 3));
  assert.ok(!told({ at: 10 }, [ai(3, 25)], 4), 'it changed again, elsewhere');
  assert.ok(!told({ at: 30 }, [ai(3, 25)], 3));
});

test('changes to the board stand after the answer that made them, and the later one after the earlier', () => {
  const said = [
      { at: 10, wish: 'a' },
      { at: 20, id: 1, conn: 'agent' },
      { at: 25, id: 2, conn: 'c-1' },
      { at: 30, wish: 'b', conn: 'agent' },
      { at: 40, id: 3, conn: 'agent' },
      { at: 50, wish: 'c' },
    ],
    does = (id, suggested, at) => ({ id, said: suggested, at }),
    way = (did) => among(said, [], did).map((x) => (x.did ? x.did.id : x.said.at));
  assert.deepEqual(way([does('x', 12, 22), does('y', 15, 28), does('z', 31, 32)]), [
    10,
    20,
    'x',
    'y',
    25,
    30,
    40,
    'z',
    50,
  ]);
  assert.deepEqual(way([does('x', 52, 53)]), [10, 20, 25, 30, 40, 50, 'x'], 'its answer isn’t there yet');
  assert.deepEqual(way([does('old', 2, 5)]), [10, 20, 25, 30, 40, 50], 'from before the talk');
  assert.deepEqual(among([], [], [does('x', 1, 2)]), []);
});
